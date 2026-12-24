import { INSTRUMENT_SYMBOLS } from './instrument-symbols';

// What the dashboard shows for one instrument. `null` means "unavailable".
export interface InstrumentMetrics {
  symbol: string;
  lastPriceCents: number | null;
  spreadCents: number | null;
  volume: number;
  vwapCents: number | null;
  imbalance: number | null;
}

// Layout of one update in a batch. It must match wasm/assembly/generator.ts.
export const FIELDS_PER_UPDATE = 7;
const INSTRUMENT = 0;
const TRADE_PRICE = 1;
const TRADE_QUANTITY = 2;
const BID = 3;
const ASK = 4;
const BID_QUANTITY = 5;
const ASK_QUANTITY = 6;

export function spread(bidCents: number | null, askCents: number | null): number | null {
  return bidCents === null || askCents === null ? null : askCents - bidCents;
}

// `notionalCents` is sum(tradePrice * tradeQuantity).
export function vwap(notionalCents: number, volume: number): number | null {
  return volume === 0 ? null : notionalCents / volume;
}

export function orderBookImbalance(bidQuantity: number, askQuantity: number): number | null {
  const total = bidQuantity + askQuantity;
  return total === 0 ? null : (bidQuantity - askQuantity) / total;
}

// Running state of one instrument. Only totals and the latest values, never the history.
interface InstrumentTotals {
  lastPriceCents: number | null;
  bidCents: number | null;
  askCents: number | null;
  bidQuantity: number;
  askQuantity: number;
  volume: number;
  // WHY: a plain number is exact up to 2^53. At the maximum rate and price that takes hours,
  // and after that the error is far below one cent, so BigInt is not needed here.
  notionalCents: number;
}

// Folds every generated update into per-instrument totals. Metrics are derived on demand,
// so the screen can ask for a snapshot as rarely as it wants without losing any trade.
export class MetricsAggregator {
  private readonly totals: InstrumentTotals[];
  private updates = 0;

  constructor(instrumentCount: number) {
    this.totals = Array.from({ length: instrumentCount }, () => ({
      lastPriceCents: null,
      bidCents: null,
      askCents: null,
      bidQuantity: 0,
      askQuantity: 0,
      volume: 0,
      notionalCents: 0,
    }));
  }

  get updateCount(): number {
    return this.updates;
  }

  addBatch(batch: ArrayLike<number>): void {
    for (let offset = 0; offset < batch.length; offset += FIELDS_PER_UPDATE) {
      const totals = this.totals[batch[offset + INSTRUMENT]];
      const tradePrice = batch[offset + TRADE_PRICE];
      const tradeQuantity = batch[offset + TRADE_QUANTITY];

      totals.lastPriceCents = tradePrice;
      totals.volume += tradeQuantity;
      totals.notionalCents += tradePrice * tradeQuantity;
      totals.bidCents = batch[offset + BID];
      totals.askCents = batch[offset + ASK];
      totals.bidQuantity = batch[offset + BID_QUANTITY];
      totals.askQuantity = batch[offset + ASK_QUANTITY];
      this.updates++;
    }
  }

  snapshot(): InstrumentMetrics[] {
    return this.totals.map((totals, index) => ({
      symbol: INSTRUMENT_SYMBOLS[index],
      lastPriceCents: totals.lastPriceCents,
      spreadCents: spread(totals.bidCents, totals.askCents),
      volume: totals.volume,
      vwapCents: vwap(totals.notionalCents, totals.volume),
      imbalance: orderBookImbalance(totals.bidQuantity, totals.askQuantity),
    }));
  }
}

// Rows for a run that has no data yet: unavailable values and zero volume.
export function emptyMetrics(instrumentCount: number): InstrumentMetrics[] {
  return new MetricsAggregator(instrumentCount).snapshot();
}

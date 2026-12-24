import { INSTRUMENT_SYMBOLS } from './instrument-symbols';
import { MarketUpdate, readUpdates } from './market-update';

// What the dashboard shows for one instrument. `null` means "unavailable".
export interface InstrumentMetrics {
  symbol: string;
  lastPriceCents: number | null;
  spreadCents: number | null;
  volume: number;
  vwapCents: number | null;
  imbalance: number | null;
}

export function spread(bidCents: number, askCents: number): number {
  return askCents - bidCents;
}

// `notionalCents` is sum(tradePrice * tradeQuantity).
export function vwap(notionalCents: number, volume: number): number | null {
  return volume === 0 ? null : notionalCents / volume;
}

export function orderBookImbalance(bidQuantity: number, askQuantity: number): number | null {
  const total = bidQuantity + askQuantity;
  return total === 0 ? null : (bidQuantity - askQuantity) / total;
}

// Running state of one instrument. Only totals and the latest update, never the history.
interface InstrumentTotals {
  latest: MarketUpdate | null;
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
      latest: null,
      volume: 0,
      notionalCents: 0,
    }));
  }

  get updateCount(): number {
    return this.updates;
  }

  addBatch(batch: ArrayLike<number>): void {
    for (const update of readUpdates(batch)) {
      const totals = this.totals[update.instrument];
      totals.latest = update;
      totals.volume += update.tradeQuantity;
      totals.notionalCents += update.priceCents * update.tradeQuantity;
      this.updates++;
    }
  }

  snapshot(): InstrumentMetrics[] {
    return this.totals.map(({ latest, volume, notionalCents }, index) => ({
      symbol: INSTRUMENT_SYMBOLS[index],
      lastPriceCents: latest && latest.priceCents,
      spreadCents: latest && spread(latest.bidCents, latest.askCents),
      volume,
      vwapCents: vwap(notionalCents, volume),
      imbalance: latest && orderBookImbalance(latest.bidQuantity, latest.askQuantity),
    }));
  }
}

// Rows for a run that has no data yet: unavailable values and zero volume.
export function emptyMetrics(instrumentCount: number): InstrumentMetrics[] {
  return new MetricsAggregator(instrumentCount).snapshot();
}

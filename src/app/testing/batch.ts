import { MarketUpdate } from '../producer/market-update';

// Builds a batch in the same flat layout that the Wasm generator writes.
export function batchOf(...updates: Partial<MarketUpdate>[]): number[] {
  return updates.flatMap((update) => {
    const u: MarketUpdate = {
      instrument: 0,
      priceCents: 10_000,
      tradeQuantity: 1,
      bidCents: 9_999,
      askCents: 10_001,
      bidQuantity: 100,
      askQuantity: 100,
      ...update,
    };
    return [
      u.instrument,
      u.priceCents,
      u.tradeQuantity,
      u.bidCents,
      u.askCents,
      u.bidQuantity,
      u.askQuantity,
    ];
  });
}

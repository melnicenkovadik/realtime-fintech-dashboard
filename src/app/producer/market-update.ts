// One generated market update: a trade and the quote at that moment.
export interface MarketUpdate {
  instrument: number;
  priceCents: number;
  tradeQuantity: number;
  bidCents: number;
  askCents: number;
  bidQuantity: number;
  askQuantity: number;
}

// The Wasm generator writes a batch as plain integers, seven per update, in the order below.
// This is the only place in TypeScript that knows the order. It must match `generate` in
// wasm/assembly/generator.ts.
export const FIELDS_PER_UPDATE = 7;

export function readUpdate(batch: ArrayLike<number>, offset: number): MarketUpdate {
  return {
    instrument: batch[offset],
    priceCents: batch[offset + 1],
    tradeQuantity: batch[offset + 2],
    bidCents: batch[offset + 3],
    askCents: batch[offset + 4],
    bidQuantity: batch[offset + 5],
    askQuantity: batch[offset + 6],
  };
}

export function readUpdates(batch: ArrayLike<number>): MarketUpdate[] {
  return Array.from({ length: batch.length / FIELDS_PER_UPDATE }, (_, index) =>
    readUpdate(batch, index * FIELDS_PER_UPDATE),
  );
}

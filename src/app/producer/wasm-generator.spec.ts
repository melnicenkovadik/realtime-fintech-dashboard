// These tests run the compiled Wasm module, the same file that the app ships.
import wasmFile from '../../../wasm/build/generator.wasm' with { loader: 'binary' };
import { INSTRUMENT_SYMBOLS } from './instrument-symbols';
import { FIELDS_PER_UPDATE, MetricsAggregator } from './metrics';
import { MarketGenerator } from './producer-run';
import { SETTING_LIMITS } from './settings';
import { createGenerator } from './wasm-generator';

// WHY: with the `binary` loader the import is the file content, but TypeScript only knows the
// `*.wasm` declaration used by the app (a URL string).
const wasmModule = new WebAssembly.Module(wasmFile as unknown as Uint8Array<ArrayBuffer>);

interface Update {
  instrument: number;
  priceCents: number;
  tradeQuantity: number;
  bidCents: number;
  askCents: number;
  bidQuantity: number;
  askQuantity: number;
}

function readUpdates(generator: MarketGenerator, size: number): Update[] {
  const batch = generator.nextBatch(size);
  const updates: Update[] = [];
  for (let offset = 0; offset < batch.length; offset += FIELDS_PER_UPDATE) {
    updates.push({
      instrument: batch[offset],
      priceCents: batch[offset + 1],
      tradeQuantity: batch[offset + 2],
      bidCents: batch[offset + 3],
      askCents: batch[offset + 4],
      bidQuantity: batch[offset + 5],
      askQuantity: batch[offset + 6],
    });
  }
  return updates;
}

describe('Wasm generator', () => {
  it('has the same limits and batch layout as the TypeScript side', () => {
    const exports = new WebAssembly.Instance(wasmModule, { env: { abort: () => undefined } })
      .exports;
    const constant = (name: string): number => (exports[name] as WebAssembly.Global<'i32'>).value;

    expect(constant('MAX_INSTRUMENTS')).toBe(SETTING_LIMITS.instrumentCount.max);
    expect(constant('MAX_BATCH_SIZE')).toBe(SETTING_LIMITS.updatesPerBatch.max);
    expect(constant('FIELDS_PER_UPDATE')).toBe(FIELDS_PER_UPDATE);
    // Every instrument needs its own symbol: the table uses it as the row key.
    expect(new Set(INSTRUMENT_SYMBOLS).size).toBe(SETTING_LIMITS.instrumentCount.max);
  });

  it('returns batches of the requested size', () => {
    const generator = createGenerator(wasmModule, 5, 1);
    for (const size of [1, 7, 100, 1000]) {
      expect(generator.nextBatch(size).length).toBe(size * FIELDS_PER_UPDATE);
    }
  });

  it('never returns more than 1000 updates and returns none for zero or less', () => {
    const generator = createGenerator(wasmModule, 5, 1);
    expect(generator.nextBatch(5000).length).toBe(1000 * FIELDS_PER_UPDATE);
    expect(generator.nextBatch(0).length).toBe(0);
    expect(generator.nextBatch(-3).length).toBe(0);
  });

  // Rules from the task: bid below ask, positive prices, trade at the bid or the ask,
  // positive trade quantity, book quantities not negative.
  function isValid(update: Update, instrumentCount: number): boolean {
    return (
      Object.values(update).every(Number.isInteger) &&
      update.instrument >= 0 &&
      update.instrument < instrumentCount &&
      update.bidCents > 0 &&
      update.bidCents < update.askCents &&
      (update.priceCents === update.bidCents || update.priceCents === update.askCents) &&
      update.tradeQuantity > 0 &&
      update.bidQuantity >= 0 &&
      update.askQuantity >= 0
    );
  }

  it.each([
    [1, 1],
    [1, 1000],
    [5, 100],
    [50, 1],
    [50, 1000],
  ])(
    'generates valid values for %i instruments and batches of %i',
    (instrumentCount, batchSize) => {
      const generator = createGenerator(wasmModule, instrumentCount, 2026);
      const invalid: Update[] = [];
      const seen = new Set<number>();

      for (let batch = 0; batch < 200; batch++) {
        for (const update of readUpdates(generator, batchSize)) {
          seen.add(update.instrument);
          if (!isValid(update, instrumentCount)) invalid.push(update);
        }
      }

      expect(invalid).toEqual([]);
      if (batchSize === 1000) expect(seen.size).toBe(instrumentCount);
    },
  );

  it('trades at the bid and at the ask', () => {
    const updates = readUpdates(createGenerator(wasmModule, 5, 3), 1000);
    expect(updates.some((update) => update.priceCents === update.bidCents)).toBe(true);
    expect(updates.some((update) => update.priceCents === update.askCents)).toBe(true);
  });

  it('keeps the instrument count inside 1 to 50', () => {
    const tooMany = readUpdates(createGenerator(wasmModule, 51, 7), 1000);
    expect(Math.max(...tooMany.map((update) => update.instrument))).toBeLessThan(50);

    const tooFew = readUpdates(createGenerator(wasmModule, 0, 7), 1000);
    expect(new Set(tooFew.map((update) => update.instrument))).toEqual(new Set([0]));
  });

  it('uses only the requested number of instruments', () => {
    const generator = createGenerator(wasmModule, 3, 7);
    const used = new Set(readUpdates(generator, 1000).map((update) => update.instrument));
    expect([...used].sort()).toEqual([0, 1, 2]);
  });

  it('moves each price in small steps from its previous value', () => {
    const generator = createGenerator(wasmModule, 4, 99);
    const lastMid = new Map<number, number>();
    let moved = 0;
    let largestRelativeStep = 0;

    for (let batch = 0; batch < 50; batch++) {
      for (const update of readUpdates(generator, 1000)) {
        const mid = (update.bidCents + update.askCents) / 2;
        const previous = lastMid.get(update.instrument);
        if (previous !== undefined) {
          if (mid !== previous) moved++;
          largestRelativeStep = Math.max(largestRelativeStep, Math.abs(mid - previous) / previous);
        }
        lastMid.set(update.instrument, mid);
      }
    }

    expect(moved).toBeGreaterThan(40_000); // the price does change
    expect(largestRelativeStep).toBeLessThan(0.005); // but never jumps: under 0.5 % per update
  });

  it('keeps the state between calls: two batches of 500 equal one batch of 1000', () => {
    const inTwoCalls = createGenerator(wasmModule, 5, 42);
    const twoBatches = [
      ...Array.from(inTwoCalls.nextBatch(500)),
      ...Array.from(inTwoCalls.nextBatch(500)),
    ];
    const oneBatch = Array.from(createGenerator(wasmModule, 5, 42).nextBatch(1000));
    expect(twoBatches).toEqual(oneBatch);
  });

  it('stays near the start price on a long fast run', () => {
    // 5 million updates for one instrument is more than 4 minutes at the maximum rate.
    const generator = createGenerator(wasmModule, 1, 5);
    const startBid = readUpdates(generator, 1)[0].bidCents;
    let lowestBid = startBid;
    let highestBid = startBid;

    for (let batch = 0; batch < 5000; batch++) {
      const values = generator.nextBatch(1000);
      for (let offset = 3; offset < values.length; offset += FIELDS_PER_UPDATE) {
        lowestBid = Math.min(lowestBid, values[offset]);
        highestBid = Math.max(highestBid, values[offset]);
      }
    }

    expect(lowestBid).toBeGreaterThan(startBid * 0.8);
    expect(highestBid).toBeLessThan(startBid * 1.2);
  });

  it('gives the same sequence for the same seed and a different one for another seed', () => {
    const first = Array.from(createGenerator(wasmModule, 5, 42).nextBatch(100));
    const same = Array.from(createGenerator(wasmModule, 5, 42).nextBatch(100));
    const other = Array.from(createGenerator(wasmModule, 5, 43).nextBatch(100));

    expect(same).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('still produces varied data for a zero seed', () => {
    const updates = readUpdates(createGenerator(wasmModule, 5, 0), 100);
    expect(new Set(updates.map((update) => update.tradeQuantity)).size).toBeGreaterThan(10);
  });

  it('keeps separate state for separate generators', () => {
    const a = createGenerator(wasmModule, 5, 42);
    const b = createGenerator(wasmModule, 5, 42);
    const firstOfA = Array.from(a.nextBatch(10));
    a.nextBatch(1000); // moves only the state of `a`
    expect(Array.from(b.nextBatch(10))).toEqual(firstOfA);
  });

  it('feeds the aggregator: total volume equals the sum of trade quantities', () => {
    const generator = createGenerator(wasmModule, 5, 11);
    const aggregator = new MetricsAggregator(5);
    let expectedVolume = 0;

    for (let batch = 0; batch < 10; batch++) {
      const values = generator.nextBatch(1000);
      for (let offset = 0; offset < values.length; offset += FIELDS_PER_UPDATE) {
        expectedVolume += values[offset + 2];
      }
      aggregator.addBatch(values);
    }

    const rows = aggregator.snapshot();
    expect(aggregator.updateCount).toBe(10_000);
    expect(rows.reduce((sum, row) => sum + row.volume, 0)).toBe(expectedVolume);
    for (const row of rows) {
      expect(row.vwapCents).toBeGreaterThan(0);
      expect(row.spreadCents).toBeGreaterThan(0);
    }
  });
});

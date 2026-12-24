import {
  FIELDS_PER_UPDATE,
  MetricsAggregator,
  emptyMetrics,
  orderBookImbalance,
  spread,
  vwap,
} from './metrics';

interface Update {
  instrument: number;
  priceCents: number;
  tradeQuantity: number;
  bidCents: number;
  askCents: number;
  bidQuantity: number;
  askQuantity: number;
}

// Builds a batch in the same flat layout that the Wasm generator writes.
function batchOf(...updates: Partial<Update>[]): number[] {
  return updates.flatMap((update) => {
    const u: Update = {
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

describe('metric formulas', () => {
  it('gives the spread as ask minus bid', () => {
    expect(spread(10_196, 10_200)).toBe(4);
  });

  it('gives no spread before the first quote', () => {
    expect(spread(null, null)).toBeNull();
  });

  it('weights the average price by quantity', () => {
    expect(vwap(100 * 10 + 102 * 30, 40)).toBe(101.5);
  });

  it('gives no VWAP when the volume is zero', () => {
    expect(vwap(0, 0)).toBeNull();
  });

  it('gives the imbalance between -1 and +1', () => {
    expect(orderBookImbalance(600, 400)).toBeCloseTo(0.2);
    expect(orderBookImbalance(0, 500)).toBe(-1);
    expect(orderBookImbalance(500, 0)).toBe(1);
    expect(orderBookImbalance(300, 300)).toBe(0);
  });

  it('gives no imbalance when both quantities are zero', () => {
    expect(orderBookImbalance(0, 0)).toBeNull();
  });
});

describe('MetricsAggregator', () => {
  it('shows unavailable values and zero volume before any data', () => {
    expect(emptyMetrics(2)).toEqual([
      {
        symbol: 'ALFA',
        lastPriceCents: null,
        spreadCents: null,
        volume: 0,
        vwapCents: null,
        imbalance: null,
      },
      {
        symbol: 'BETA',
        lastPriceCents: null,
        spreadCents: null,
        volume: 0,
        vwapCents: null,
        imbalance: null,
      },
    ]);
  });

  it('matches the worked example from the task', () => {
    const aggregator = new MetricsAggregator(1);
    aggregator.addBatch(
      batchOf(
        { priceCents: 10_000, tradeQuantity: 10 },
        {
          priceCents: 10_200,
          tradeQuantity: 30,
          bidCents: 10_196,
          askCents: 10_200,
          bidQuantity: 600,
          askQuantity: 400,
        },
      ),
    );

    const [row] = aggregator.snapshot();
    expect(row.lastPriceCents).toBe(10_200); // $102
    expect(row.volume).toBe(40);
    expect(row.vwapCents).toBe(10_150); // $101.50
    expect(row.spreadCents).toBe(4); // $0.04
    expect(row.imbalance).toBeCloseTo(0.2);
  });

  it('keeps instruments separate', () => {
    const aggregator = new MetricsAggregator(3);
    aggregator.addBatch(
      batchOf(
        { instrument: 0, priceCents: 5_000, tradeQuantity: 7 },
        { instrument: 2, priceCents: 90_000, tradeQuantity: 2, bidQuantity: 0, askQuantity: 50 },
        { instrument: 0, priceCents: 5_010, tradeQuantity: 3 },
      ),
    );

    const [first, untouched, third] = aggregator.snapshot();
    expect(first).toMatchObject({ lastPriceCents: 5_010, volume: 10, vwapCents: 5_003 });
    expect(untouched).toMatchObject({
      lastPriceCents: null,
      volume: 0,
      vwapCents: null,
      imbalance: null,
    });
    expect(third).toMatchObject({
      lastPriceCents: 90_000,
      volume: 2,
      vwapCents: 90_000,
      imbalance: -1,
    });
  });

  it('counts every trade once when many batches arrive between two snapshots', () => {
    const aggregator = new MetricsAggregator(1);
    for (let i = 0; i < 20; i++) {
      aggregator.addBatch(
        batchOf({ priceCents: 10_000, tradeQuantity: 5 }, { priceCents: 10_100, tradeQuantity: 5 }),
      );
    }

    // Asking for a snapshot twice must not change the totals either.
    aggregator.snapshot();
    const [row] = aggregator.snapshot();
    expect(aggregator.updateCount).toBe(40);
    expect(row.volume).toBe(200);
    expect(row.vwapCents).toBe(10_050);
  });

  it('does not add bid and ask quantities to the volume', () => {
    const aggregator = new MetricsAggregator(1);
    aggregator.addBatch(batchOf({ tradeQuantity: 4, bidQuantity: 900, askQuantity: 800 }));
    expect(aggregator.snapshot()[0].volume).toBe(4);
  });

  it('uses the latest quote for spread and imbalance, not a total', () => {
    const aggregator = new MetricsAggregator(1);
    aggregator.addBatch(
      batchOf(
        { bidCents: 100, askCents: 110, bidQuantity: 10, askQuantity: 90 },
        { bidCents: 200, askCents: 203, bidQuantity: 75, askQuantity: 25 },
      ),
    );

    const [row] = aggregator.snapshot();
    expect(row.spreadCents).toBe(3);
    expect(row.imbalance).toBe(0.5);
  });

  it('shows no imbalance when the latest book is empty, and keeps the other values', () => {
    const aggregator = new MetricsAggregator(1);
    aggregator.addBatch(batchOf({ tradeQuantity: 8, bidQuantity: 0, askQuantity: 0 }));

    const [row] = aggregator.snapshot();
    expect(row.imbalance).toBeNull();
    expect(row.volume).toBe(8);
    expect(row.vwapCents).toBe(10_000);
  });

  it('keeps totals exact far beyond the 32-bit range', () => {
    const aggregator = new MetricsAggregator(1);
    const batch = batchOf(
      ...Array.from({ length: 1000 }, () => ({ priceCents: 50_000, tradeQuantity: 100 })),
    );
    for (let i = 0; i < 1000; i++) aggregator.addBatch(batch);

    const [row] = aggregator.snapshot();
    expect(row.volume).toBe(100_000_000);
    expect(row.vwapCents).toBe(50_000); // the price sum here is 5e12, an i32 holds about 2.1e9
  });

  it('reads updates in groups of seven values', () => {
    expect(batchOf({}).length).toBe(FIELDS_PER_UPDATE);
  });
});

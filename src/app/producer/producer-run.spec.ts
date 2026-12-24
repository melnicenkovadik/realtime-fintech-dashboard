import { batchOf } from '../testing/batch';
import { MarketGenerator, ProducerRun, RunSnapshot, SNAPSHOT_INTERVAL_MS } from './producer-run';
import { ProducerSettings } from './settings';

// A generator with known output: every update is one trade of 2 units at $100 on instrument 0.
class FakeGenerator implements MarketGenerator {
  readonly requestedSizes: number[] = [];

  nextBatch(size: number): number[] {
    this.requestedSizes.push(size);
    return batchOf(...Array.from({ length: size }, () => ({ tradeQuantity: 2 })));
  }
}

describe('ProducerRun', () => {
  let generator: FakeGenerator;
  let snapshots: RunSnapshot[];
  let errors: unknown[];

  function createRun(settings: Partial<ProducerSettings> = {}): ProducerRun {
    return new ProducerRun(
      generator,
      { instrumentCount: 1, updatesPerBatch: 10, batchIntervalMs: 500, ...settings },
      (snapshot) => snapshots.push(snapshot),
      (error) => errors.push(error),
    );
  }

  const lastSnapshot = (): RunSnapshot => snapshots[snapshots.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    generator = new FakeGenerator();
    snapshots = [];
    errors = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('generates nothing until it is started', () => {
    createRun();
    vi.advanceTimersByTime(5_000);
    expect(generator.requestedSizes).toEqual([]);
  });

  it('asks for one batch of the requested size every interval', () => {
    createRun({ updatesPerBatch: 25, batchIntervalMs: 200 }).start();

    vi.advanceTimersByTime(199);
    expect(generator.requestedSizes).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(generator.requestedSizes).toEqual([25]);
    vi.advanceTimersByTime(800);
    expect(generator.requestedSizes).toEqual([25, 25, 25, 25, 25]);
  });

  it('does not start a second timer when start is called twice', () => {
    const run = createRun();
    run.start();
    run.start();
    vi.advanceTimersByTime(1_000);
    expect(generator.requestedSizes.length).toBe(2);
  });

  it('generates nothing while paused and does not catch up after resume', () => {
    const run = createRun();
    run.start();
    vi.advanceTimersByTime(1_000);
    expect(generator.requestedSizes.length).toBe(2);

    run.pause();
    vi.advanceTimersByTime(60_000);
    expect(generator.requestedSizes.length).toBe(2);

    run.start();
    expect(generator.requestedSizes.length).toBe(2);
    vi.advanceTimersByTime(500);
    expect(generator.requestedSizes.length).toBe(3);
  });

  it('keeps the totals across pause and resume', () => {
    const run = createRun();
    run.start();
    vi.advanceTimersByTime(1_000); // 2 batches of 10 trades, 2 units each
    run.pause();
    expect(lastSnapshot().rows[0].volume).toBe(40);

    run.start();
    vi.advanceTimersByTime(500);
    expect(lastSnapshot().rows[0].volume).toBe(60);
    expect(lastSnapshot().updateCount).toBe(30);
  });

  it('publishes less often than it generates, without losing a trade', () => {
    const run = createRun({ batchIntervalMs: 50 });
    run.start();
    vi.advanceTimersByTime(1_050); // 21 batches

    expect(generator.requestedSizes.length).toBe(21);
    expect(snapshots.length).toBe(10); // every second batch
    expect(lastSnapshot().updateCount).toBe(200);

    run.pause();
    expect(lastSnapshot().updateCount).toBe(210);
    expect(lastSnapshot().rows[0].volume).toBe(420);
    expect(lastSnapshot().rows[0].vwapCents).toBe(10_000);
  });

  it('publishes every batch when batches are slower than the snapshot interval', () => {
    createRun({ batchIntervalMs: SNAPSHOT_INTERVAL_MS }).start();
    vi.advanceTimersByTime(SNAPSHOT_INTERVAL_MS * 5);
    expect(snapshots.length).toBe(5);
  });

  it('publishes the final totals when it is paused between two snapshots', () => {
    const run = createRun({ batchIntervalMs: 50 });
    run.start();
    vi.advanceTimersByTime(150); // batch 2 is published, batch 3 is not yet
    expect(lastSnapshot().updateCount).toBe(20);

    run.pause();
    expect(lastSnapshot().updateCount).toBe(30);
  });

  it('stops and reports the reason when the generator fails', () => {
    createRun().start();
    vi.advanceTimersByTime(500);
    const failure = new Error('The Wasm generator stopped at line 1, column 1.');
    const nextBatch = vi.spyOn(generator, 'nextBatch').mockImplementation(() => {
      throw failure;
    });

    vi.advanceTimersByTime(5_000);
    expect(errors).toEqual([failure]);
    expect(nextBatch).toHaveBeenCalledTimes(1); // the timer is stopped
    expect(snapshots.length).toBe(1);
  });

  it('does not publish again on pause when nothing new was generated', () => {
    const run = createRun();
    run.start();
    vi.advanceTimersByTime(500);
    expect(snapshots.length).toBe(1);

    run.pause();
    run.pause();
    expect(snapshots.length).toBe(1);
  });
});

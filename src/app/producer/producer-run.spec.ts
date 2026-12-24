import { MarketGenerator, ProducerRun, RunSnapshot, SNAPSHOT_INTERVAL_MS } from './producer-run';
import { ProducerSettings } from './settings';

// A generator with known output: every update is one trade of 2 units at $100 on instrument 0.
class FakeGenerator implements MarketGenerator {
  readonly requestedSizes: number[] = [];

  nextBatch(size: number): number[] {
    this.requestedSizes.push(size);
    return Array.from({ length: size }, () => [0, 10_000, 2, 9_999, 10_001, 10, 10]).flat();
  }
}

describe('ProducerRun', () => {
  let generator: FakeGenerator;
  let snapshots: RunSnapshot[];

  function createRun(settings: Partial<ProducerSettings> = {}): ProducerRun {
    return new ProducerRun(
      generator,
      { instrumentCount: 1, updatesPerBatch: 10, batchIntervalMs: 500, ...settings },
      (snapshot) => snapshots.push(snapshot),
    );
  }

  const lastSnapshot = (): RunSnapshot => snapshots[snapshots.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    generator = new FakeGenerator();
    snapshots = [];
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
    vi.advanceTimersByTime(1_000); // 20 batches in one second

    expect(generator.requestedSizes.length).toBe(20);
    expect(snapshots.length).toBeLessThanOrEqual(1_000 / SNAPSHOT_INTERVAL_MS);
    expect(snapshots.length).toBeLessThan(20);

    run.pause();
    expect(lastSnapshot().updateCount).toBe(200);
    expect(lastSnapshot().rows[0].volume).toBe(400);
    expect(lastSnapshot().rows[0].vwapCents).toBe(10_000);
  });

  it('publishes the final totals when it is paused between two snapshots', () => {
    const run = createRun({ batchIntervalMs: 50 });
    run.start();
    vi.advanceTimersByTime(100); // batch 1 is published, batch 2 is not yet
    expect(lastSnapshot().updateCount).toBe(10);

    run.pause();
    expect(lastSnapshot().updateCount).toBe(20);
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

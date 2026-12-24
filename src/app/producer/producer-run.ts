import { InstrumentMetrics, MetricsAggregator } from './metrics';
import { ProducerSettings } from './settings';

// Returns the next batch of updates. The array may be reused by the next call.
export interface MarketGenerator {
  nextBatch(size: number): ArrayLike<number>;
}

export interface RunSnapshot {
  rows: InstrumentMetrics[];
  updateCount: number;
}

// The screen gets a snapshot about this often, however fast the batches come.
export const SNAPSHOT_INTERVAL_MS = 100;

// One run of the producer: a timer that asks the generator for a batch every interval,
// adds it to the totals and publishes a snapshot every few batches. Runs inside the worker.
export class ProducerRun {
  private readonly aggregator: MetricsAggregator;
  private readonly batchesPerSnapshot: number;
  private batchesSinceSnapshot = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly generator: MarketGenerator,
    private readonly settings: ProducerSettings,
    private readonly publish: (snapshot: RunSnapshot) => void,
    private readonly fail: (error: unknown) => void,
  ) {
    this.aggregator = new MetricsAggregator(settings.instrumentCount);
    // For example every 2nd batch at 50 ms, every batch at 100 ms and slower.
    this.batchesPerSnapshot = Math.ceil(SNAPSHOT_INTERVAL_MS / settings.batchIntervalMs);
  }

  // Starts or resumes generation. The next batch comes one full interval later,
  // so nothing is generated for the time spent paused.
  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.produceBatch(), this.settings.batchIntervalMs);
  }

  pause(): void {
    if (this.timer === null) return;
    this.stopTimer();
    // The last batches may be newer than the last snapshot. Show the final totals.
    if (this.batchesSinceSnapshot > 0) this.publishSnapshot();
  }

  private stopTimer(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private produceBatch(): void {
    try {
      this.aggregator.addBatch(this.generator.nextBatch(this.settings.updatesPerBatch));
    } catch (error) {
      // A broken generator cannot continue: the run ends here and the page shows the reason.
      this.stopTimer();
      this.fail(error);
      return;
    }
    this.batchesSinceSnapshot++;
    if (this.batchesSinceSnapshot >= this.batchesPerSnapshot) this.publishSnapshot();
  }

  private publishSnapshot(): void {
    this.batchesSinceSnapshot = 0;
    this.publish({ rows: this.aggregator.snapshot(), updateCount: this.aggregator.updateCount });
  }
}

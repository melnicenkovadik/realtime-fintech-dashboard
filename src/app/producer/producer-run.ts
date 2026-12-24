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

// The screen gets a snapshot at most this often, however fast the batches come.
export const SNAPSHOT_INTERVAL_MS = 100;

// One run of the producer: a timer that asks the generator for a batch every interval,
// adds it to the totals and sometimes publishes a snapshot. Runs inside the worker.
export class ProducerRun {
  private readonly aggregator: MetricsAggregator;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSnapshotAt = Number.NEGATIVE_INFINITY;
  private hasUnpublishedData = false;

  constructor(
    private readonly generator: MarketGenerator,
    private readonly settings: ProducerSettings,
    private readonly publish: (snapshot: RunSnapshot) => void,
  ) {
    this.aggregator = new MetricsAggregator(settings.instrumentCount);
  }

  // Starts or resumes generation. The next batch comes one full interval later,
  // so nothing is generated for the time spent paused.
  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.produceBatch(), this.settings.batchIntervalMs);
  }

  pause(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    // The last batches may be newer than the last snapshot. Show the final totals.
    if (this.hasUnpublishedData) this.publishSnapshot();
  }

  private produceBatch(): void {
    this.aggregator.addBatch(this.generator.nextBatch(this.settings.updatesPerBatch));
    this.hasUnpublishedData = true;
    if (performance.now() - this.lastSnapshotAt >= SNAPSHOT_INTERVAL_MS) this.publishSnapshot();
  }

  private publishSnapshot(): void {
    this.lastSnapshotAt = performance.now();
    this.hasUnpublishedData = false;
    this.publish({ rows: this.aggregator.snapshot(), updateCount: this.aggregator.updateCount });
  }
}

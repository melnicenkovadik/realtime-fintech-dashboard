import { DestroyRef, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { WorkerCommand, WorkerEvent } from './messages';
import { InstrumentMetrics, emptyMetrics } from './metrics';
import { DEFAULT_SETTINGS, ProducerSettings, isValidSettings } from './settings';

export type ProducerStatus = 'starting' | 'running' | 'paused' | 'error';

export const STATUS_LABELS: Record<ProducerStatus, string> = {
  starting: 'Starting',
  running: 'Running',
  paused: 'Paused',
  error: 'Error',
};

// The part of the Worker API that the service uses. Tests replace it with a fake.
export interface ProducerWorker {
  onmessage: ((event: MessageEvent<WorkerEvent>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(command: WorkerCommand): void;
  terminate(): void;
}

export const WORKER_FACTORY = new InjectionToken<() => ProducerWorker>('WORKER_FACTORY', {
  providedIn: 'root',
  factory: () => () =>
    new Worker(new URL('./producer.worker', import.meta.url), { type: 'module' }),
});

// Owns the producer. It is a root service, so there is one for the whole app and
// page navigation does not touch it. Every run gets its own worker.
@Injectable({ providedIn: 'root' })
export class ProducerService {
  private readonly createWorker = inject(WORKER_FACTORY);
  private worker: ProducerWorker | null = null;

  private readonly _settings = signal<ProducerSettings>(DEFAULT_SETTINGS);
  private readonly _status = signal<ProducerStatus>('starting');
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _rows = signal<InstrumentMetrics[]>([]);
  private readonly _updateCount = signal(0);
  private readonly _runNumber = signal(0);

  readonly settings = this._settings.asReadonly();
  readonly status = this._status.asReadonly();
  readonly errorMessage = this._errorMessage.asReadonly();
  readonly rows = this._rows.asReadonly();
  readonly updateCount = this._updateCount.asReadonly();
  readonly runNumber = this._runNumber.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopWorker());
    this.apply(DEFAULT_SETTINGS);
  }

  // Starts a new run. The old worker is terminated and all values and totals are cleared.
  apply(settings: ProducerSettings): void {
    if (!isValidSettings(settings)) throw new Error('Producer settings are out of range.');

    this.stopWorker();
    this._settings.set({ ...settings });
    this._rows.set(emptyMetrics(settings.instrumentCount));
    this._updateCount.set(0);
    this._errorMessage.set(null);
    this._status.set('starting');
    this._runNumber.update((n) => n + 1);

    let worker: ProducerWorker;
    try {
      worker = this.createWorker();
    } catch {
      this.fail('This browser could not start a Web Worker.');
      return;
    }
    this.worker = worker;
    // WHY: a message from an old worker can still arrive after the worker was replaced.
    // Every handler checks that its worker is still the current one and ignores the rest.
    worker.onmessage = (event) => {
      if (this.worker === worker) this.handle(event.data);
    };
    worker.onerror = (event) => {
      if (this.worker === worker)
        this.fail(event.message || 'The producer worker could not start or stopped.');
    };
    this.send({ type: 'start', settings });
  }

  pause(): void {
    if (this._status() !== 'running') return;
    this._status.set('paused');
    this.send({ type: 'pause' });
  }

  resume(): void {
    if (this._status() !== 'paused') return;
    this._status.set('running');
    this.send({ type: 'resume' });
  }

  private handle(event: WorkerEvent): void {
    switch (event.type) {
      case 'ready':
        this._status.set('running');
        break;
      case 'snapshot':
        this._rows.set(event.rows);
        this._updateCount.set(event.updateCount);
        break;
      case 'error':
        this.fail(event.message);
        break;
    }
  }

  private fail(message: string): void {
    this.stopWorker();
    this._status.set('error');
    this._errorMessage.set(message);
  }

  private send(command: WorkerCommand): void {
    this.worker?.postMessage(command);
  }

  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

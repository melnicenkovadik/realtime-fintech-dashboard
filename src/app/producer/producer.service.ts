import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { WorkerCommand, WorkerEvent } from './messages';
import { InstrumentMetrics, emptyMetrics } from './metrics';
import { DEFAULT_SETTINGS, ProducerSettings, isValidSettings } from './settings';

export type ProducerStatus = 'starting' | 'running' | 'paused' | 'error';

// The browser gives no reason when the worker file itself cannot load. The usual cause is a new
// version on the server while this tab still has the old one.
const WORKER_LOST_MESSAGE = 'The producer worker could not load. Try again or reload the page.';

interface RunState {
  runNumber: number;
  settings: ProducerSettings;
  status: ProducerStatus;
  errorMessage: string | null;
  rows: InstrumentMetrics[];
  updateCount: number;
}

function newRun(runNumber: number, settings: ProducerSettings): RunState {
  return {
    runNumber,
    settings: { ...settings },
    status: 'starting',
    errorMessage: null,
    rows: emptyMetrics(settings.instrumentCount),
    updateCount: 0,
  };
}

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

  // WHY: one signal for the whole run, so the page never sees half of an old run and half of a new one.
  private readonly state = signal<RunState>(newRun(1, DEFAULT_SETTINGS));

  readonly runNumber = computed(() => this.state().runNumber);
  readonly settings = computed(() => this.state().settings);
  readonly status = computed(() => this.state().status);
  readonly errorMessage = computed(() => this.state().errorMessage);
  readonly rows = computed(() => this.state().rows);
  readonly updateCount = computed(() => this.state().updateCount);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopWorker());
    this.startWorker();
  }

  // Starts a new run. The old worker is terminated and all values and totals are cleared.
  apply(settings: ProducerSettings): void {
    if (!isValidSettings(settings)) throw new Error('Producer settings are out of range.');

    this.stopWorker();
    this.state.set(newRun(this.runNumber() + 1, settings));
    this.startWorker();
  }

  // Starts the current run again from zero, for example after an error.
  restart(): void {
    this.apply(this.settings());
  }

  pause(): void {
    if (this.status() !== 'running') return;
    this.update({ status: 'paused' });
    this.send({ type: 'pause' });
  }

  resume(): void {
    if (this.status() !== 'paused') return;
    this.update({ status: 'running' });
    this.send({ type: 'resume' });
  }

  private startWorker(): void {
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
      if (this.worker === worker) this.fail(event.message || WORKER_LOST_MESSAGE);
    };
    this.send({ type: 'start', settings: this.settings() });
  }

  private handle(event: WorkerEvent): void {
    switch (event.type) {
      case 'ready':
        this.update({ status: 'running' });
        break;
      case 'snapshot':
        this.update({ rows: event.rows, updateCount: event.updateCount });
        break;
      case 'error':
        this.fail(event.message);
        break;
    }
  }

  private fail(message: string): void {
    this.stopWorker();
    this.update({ status: 'error', errorMessage: message });
  }

  private update(change: Partial<RunState>): void {
    this.state.update((state) => ({ ...state, ...change }));
  }

  private send(command: WorkerCommand): void {
    this.worker?.postMessage(command);
  }

  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

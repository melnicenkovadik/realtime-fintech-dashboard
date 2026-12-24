import { RunSnapshot } from './producer-run';
import { ProducerSettings } from './settings';

// Messages from the page to the worker. One worker serves exactly one run.
export type WorkerCommand =
  | { type: 'start'; settings: ProducerSettings }
  | { type: 'pause' }
  | { type: 'resume' };

// Messages from the worker to the page.
export type WorkerEvent =
  | { type: 'ready' }
  | ({ type: 'snapshot' } & RunSnapshot)
  | { type: 'error'; message: string };

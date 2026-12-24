import { Provider } from '@angular/core';
import { WorkerCommand, WorkerEvent } from '../producer/messages';
import { ProducerWorker, WORKER_FACTORY } from '../producer/producer.service';

// Stands in for the real Web Worker in tests: records commands and lets a test send events.
export class FakeWorker implements ProducerWorker {
  onmessage: ProducerWorker['onmessage'] = null;
  onerror: ProducerWorker['onerror'] = null;
  readonly commands: WorkerCommand[] = [];
  terminated = false;

  postMessage(command: WorkerCommand): void {
    this.commands.push(command);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(event: WorkerEvent): void {
    this.onmessage?.(new MessageEvent<WorkerEvent>('message', { data: event }));
  }

  crash(message: string): void {
    this.onerror?.(new ErrorEvent('error', { message }));
  }
}

// Every worker the app creates during a test ends up in `workers`, oldest first.
export function provideFakeWorkers(workers: FakeWorker[]): Provider {
  return {
    provide: WORKER_FACTORY,
    useValue: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  };
}

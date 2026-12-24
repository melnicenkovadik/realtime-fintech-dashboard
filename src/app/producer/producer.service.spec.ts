import { TestBed } from '@angular/core/testing';
import { FakeWorker, provideFakeWorkers } from '../testing/fake-worker';
import { InstrumentMetrics, emptyMetrics } from './metrics';
import { ProducerService, WORKER_FACTORY } from './producer.service';
import { DEFAULT_SETTINGS, ProducerSettings } from './settings';

const NEW_SETTINGS: ProducerSettings = {
  instrumentCount: 2,
  updatesPerBatch: 10,
  batchIntervalMs: 50,
};

function rowsWithVolume(instrumentCount: number, volume: number): InstrumentMetrics[] {
  return emptyMetrics(instrumentCount).map((row) => ({ ...row, lastPriceCents: 10_000, volume }));
}

describe('ProducerService', () => {
  let workers: FakeWorker[];
  let service: ProducerService;

  const currentWorker = (): FakeWorker => workers[workers.length - 1];

  beforeEach(() => {
    workers = [];
    TestBed.configureTestingModule({ providers: [provideFakeWorkers(workers)] });
    service = TestBed.inject(ProducerService);
  });

  describe('start', () => {
    it('starts one producer with the default settings', () => {
      expect(workers.length).toBe(1);
      expect(currentWorker().commands).toEqual([{ type: 'start', settings: DEFAULT_SETTINGS }]);
      expect(service.settings()).toEqual(DEFAULT_SETTINGS);
      expect(service.status()).toBe('starting');
      expect(service.runNumber()).toBe(1);
    });

    it('shows unavailable values and zero volume before any data', () => {
      expect(service.rows()).toEqual(emptyMetrics(5));
      expect(service.updateCount()).toBe(0);
    });

    it('is running once the worker reports that the generator is ready', () => {
      currentWorker().emit({ type: 'ready' });
      expect(service.status()).toBe('running');
    });

    it('shows the snapshots of the current run', () => {
      currentWorker().emit({ type: 'ready' });
      currentWorker().emit({ type: 'snapshot', rows: rowsWithVolume(5, 70), updateCount: 100 });
      expect(service.rows()[0].volume).toBe(70);
      expect(service.updateCount()).toBe(100);
    });
  });

  describe('apply', () => {
    beforeEach(() => {
      currentWorker().emit({ type: 'ready' });
      currentWorker().emit({ type: 'snapshot', rows: rowsWithVolume(5, 70), updateCount: 100 });
    });

    it('replaces the worker: the old one is terminated and exactly one new one is started', () => {
      const oldWorker = currentWorker();
      service.apply(NEW_SETTINGS);

      expect(oldWorker.terminated).toBe(true);
      expect(workers.length).toBe(2);
      expect(currentWorker().terminated).toBe(false);
      expect(currentWorker().commands).toEqual([{ type: 'start', settings: NEW_SETTINGS }]);
    });

    it('clears the values and totals of the previous run at once', () => {
      service.apply(NEW_SETTINGS);

      expect(service.settings()).toEqual(NEW_SETTINGS);
      expect(service.rows()).toEqual(emptyMetrics(2));
      expect(service.updateCount()).toBe(0);
      expect(service.status()).toBe('starting');
      expect(service.runNumber()).toBe(2);
    });

    it('ignores results that still arrive from the previous run', () => {
      const oldWorker = currentWorker();
      service.apply(NEW_SETTINGS);
      currentWorker().emit({ type: 'ready' });

      oldWorker.emit({ type: 'snapshot', rows: rowsWithVolume(5, 999), updateCount: 5_000 });
      oldWorker.emit({ type: 'error', message: 'late error of the old run' });
      oldWorker.crash('late crash of the old run');

      expect(service.rows()).toEqual(emptyMetrics(2));
      expect(service.updateCount()).toBe(0);
      expect(service.status()).toBe('running');
      expect(service.errorMessage()).toBeNull();
    });

    it('ignores a late "ready" of the previous run', () => {
      const oldWorker = currentWorker();
      service.apply(NEW_SETTINGS);
      oldWorker.emit({ type: 'ready' });
      expect(service.status()).toBe('starting');
    });

    it('starts only the newest settings when Apply is pressed twice before the worker is ready', () => {
      service.apply(NEW_SETTINGS);
      const skipped = currentWorker();
      service.apply({ ...NEW_SETTINGS, instrumentCount: 9 });

      expect(workers.length).toBe(3);
      expect(skipped.terminated).toBe(true);
      skipped.emit({ type: 'ready' });
      expect(service.status()).toBe('starting');
      expect(service.settings().instrumentCount).toBe(9);
      expect(currentWorker().commands).toEqual([
        { type: 'start', settings: { ...NEW_SETTINGS, instrumentCount: 9 } },
      ]);
    });

    it('starts generation again when the previous run was paused', () => {
      service.pause();
      service.apply(NEW_SETTINGS);
      expect(service.status()).toBe('starting');

      currentWorker().emit({ type: 'ready' });
      expect(service.status()).toBe('running');
      expect(currentWorker().commands).toEqual([{ type: 'start', settings: NEW_SETTINGS }]);
    });

    it('starts a fresh run even when the settings are the same', () => {
      service.apply(DEFAULT_SETTINGS);
      expect(workers.length).toBe(2);
      expect(service.rows()).toEqual(emptyMetrics(5));
    });

    it('rejects settings that are out of range and keeps the current run', () => {
      const worker = currentWorker();
      expect(() => service.apply({ ...NEW_SETTINGS, instrumentCount: 51 })).toThrow();
      expect(() => service.apply({ ...NEW_SETTINGS, updatesPerBatch: 2.5 })).toThrow();

      expect(workers.length).toBe(1);
      expect(worker.terminated).toBe(false);
      expect(service.settings()).toEqual(DEFAULT_SETTINGS);
      expect(service.rows()[0].volume).toBe(70);
    });

    it('does not keep a reference to the object it was given', () => {
      const settings = { ...NEW_SETTINGS };
      service.apply(settings);
      settings.instrumentCount = 40;
      expect(service.settings().instrumentCount).toBe(2);
    });
  });

  describe('pause and resume', () => {
    beforeEach(() => {
      currentWorker().emit({ type: 'ready' });
    });

    it('tells the worker to pause and to resume, without creating a new worker', () => {
      service.pause();
      expect(service.status()).toBe('paused');
      service.resume();
      expect(service.status()).toBe('running');

      expect(workers.length).toBe(1);
      expect(currentWorker().commands.map((command) => command.type)).toEqual([
        'start',
        'pause',
        'resume',
      ]);
    });

    it('keeps values and totals when paused and resumed', () => {
      currentWorker().emit({ type: 'snapshot', rows: rowsWithVolume(5, 70), updateCount: 100 });
      service.pause();
      service.resume();
      expect(service.rows()[0].volume).toBe(70);
      expect(service.updateCount()).toBe(100);
      expect(service.runNumber()).toBe(1);
    });

    it('accepts the final snapshot that the worker sends when it pauses', () => {
      service.pause();
      currentWorker().emit({ type: 'snapshot', rows: rowsWithVolume(5, 80), updateCount: 120 });
      expect(service.rows()[0].volume).toBe(80);
      expect(service.status()).toBe('paused');
    });

    it('sends each command once when the button is pressed twice', () => {
      service.pause();
      service.pause();
      service.resume();
      service.resume();
      expect(currentWorker().commands.map((command) => command.type)).toEqual([
        'start',
        'pause',
        'resume',
      ]);
    });

    it('cannot be paused before the generator is ready', () => {
      service.apply(NEW_SETTINGS);
      service.pause();
      expect(service.status()).toBe('starting');
      expect(currentWorker().commands.length).toBe(1);
    });
  });

  describe('errors and cleanup', () => {
    it('shows the error reported by the worker and terminates it', () => {
      currentWorker().emit({
        type: 'error',
        message: 'Could not download the Wasm generator (HTTP 404).',
      });

      expect(service.status()).toBe('error');
      expect(service.errorMessage()).toBe('Could not download the Wasm generator (HTTP 404).');
      expect(currentWorker().terminated).toBe(true);
    });

    it('shows an error when the worker crashes', () => {
      currentWorker().emit({ type: 'ready' });
      currentWorker().crash('Uncaught RuntimeError: unreachable');

      expect(service.status()).toBe('error');
      expect(service.errorMessage()).toBe('Uncaught RuntimeError: unreachable');
      expect(currentWorker().terminated).toBe(true);
    });

    it('shows a message when the worker script itself cannot load', () => {
      currentWorker().crash('');
      expect(service.status()).toBe('error');
      expect(service.errorMessage()).toBe(
        'The producer worker could not load. Try again or reload the page.',
      );
    });

    it('can restart after an error, with the settings of the failed run', () => {
      service.apply(NEW_SETTINGS);
      currentWorker().emit({ type: 'error', message: 'failed' });
      service.restart();
      expect(currentWorker().commands).toEqual([{ type: 'start', settings: NEW_SETTINGS }]);
      currentWorker().emit({ type: 'ready' });

      expect(workers.length).toBe(3);
      expect(service.status()).toBe('running');
      expect(service.errorMessage()).toBeNull();
    });

    it('cannot be paused or resumed in the error state', () => {
      currentWorker().emit({ type: 'error', message: 'failed' });
      service.pause();
      service.resume();
      expect(service.status()).toBe('error');
    });

    it('terminates the worker when the app is destroyed', () => {
      const worker = currentWorker();
      TestBed.resetTestingModule();
      expect(worker.terminated).toBe(true);
    });
  });
});

describe('ProducerService when a Web Worker cannot be created', () => {
  it('shows an error instead of throwing', () => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: WORKER_FACTORY,
          useValue: () => {
            throw new Error('Worker is not defined');
          },
        },
      ],
    });
    const service = TestBed.inject(ProducerService);

    expect(service.status()).toBe('error');
    expect(service.errorMessage()).toBe('This browser could not start a Web Worker.');
  });
});

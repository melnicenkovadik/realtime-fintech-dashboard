// Tests the worker file itself: it is loaded into the test page, where `addEventListener`,
// `postMessage` and `fetch` are the globals it uses. The Wasm file is the real compiled one.
import wasmFile from '../../../wasm/build/generator.wasm' with { loader: 'binary' };
import { WorkerCommand, WorkerEvent } from './messages';
import { ProducerSettings } from './settings';

const SETTINGS: ProducerSettings = {
  instrumentCount: 3,
  updatesPerBatch: 20,
  batchIntervalMs: 200,
};

describe('producer worker', () => {
  let sent: WorkerEvent[];

  const types = (): string[] => sent.map((event) => event.type);
  const send = (command: WorkerCommand): boolean =>
    dispatchEvent(new MessageEvent('message', { data: command }));
  // Lets the pending download and compile steps finish. No timer is involved.
  const settle = (): Promise<void> => vi.waitFor(() => expect(sent.length).toBeGreaterThan(0));

  function stubDownload(response: Response | Error): void {
    vi.stubGlobal('fetch', () =>
      response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
    );
  }

  beforeAll(async () => {
    await import('./producer.worker');
  });

  beforeEach(() => {
    sent = [];
    vi.stubGlobal('postMessage', (event: WorkerEvent) => sent.push(event));
    // WHY: with the `binary` loader the import is the file content, not the URL string.
    stubDownload(new Response(wasmFile as unknown as Uint8Array<ArrayBuffer>));
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    send({ type: 'pause' });
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('loads the Wasm generator, reports "ready" and then sends snapshots', async () => {
    send({ type: 'start', settings: SETTINGS });
    await settle();
    expect(types()).toEqual(['ready']);

    vi.advanceTimersByTime(200);
    expect(types()).toEqual(['ready', 'snapshot']);
    const snapshot = sent[1];
    if (snapshot.type !== 'snapshot') throw new Error('expected a snapshot');
    expect(snapshot.updateCount).toBe(20);
    expect(snapshot.rows.length).toBe(3);
    expect(snapshot.rows.reduce((sum, row) => sum + row.volume, 0)).toBeGreaterThan(0);
  });

  it('stops on "pause" and continues on "resume"', async () => {
    send({ type: 'start', settings: SETTINGS });
    await settle();
    vi.advanceTimersByTime(400);
    expect(sent.length).toBe(3); // ready and two snapshots

    send({ type: 'pause' });
    vi.advanceTimersByTime(5_000);
    expect(sent.length).toBe(3);

    send({ type: 'resume' });
    vi.advanceTimersByTime(200);
    expect(sent.length).toBe(4);
    const last = sent[3];
    expect(last.type === 'snapshot' && last.updateCount).toBe(60);
  });

  it('stops the first run when a second one is started', async () => {
    send({ type: 'start', settings: SETTINGS });
    await settle();
    sent = [];
    stubDownload(new Response(wasmFile as unknown as Uint8Array<ArrayBuffer>));
    send({ type: 'start', settings: SETTINGS });
    await settle();

    vi.advanceTimersByTime(200);
    expect(types()).toEqual(['ready', 'snapshot']); // one snapshot, so one timer
  });

  it('limits the download time, so a stalled request ends with an error', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const signals: unknown[] = [];
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return Promise.reject(new Error('signal timed out'));
    });
    send({ type: 'start', settings: SETTINGS });
    await settle();
    expect(timeout).toHaveBeenCalledWith(15_000);
    expect(signals).toEqual([timeout.mock.results[0].value]);
    expect(types()).toEqual(['error']);
    timeout.mockRestore();
  });

  it('reports a missing Wasm file with the HTTP status', async () => {
    stubDownload(new Response('not found', { status: 404 }));
    send({ type: 'start', settings: SETTINGS });
    await settle();
    expect(sent).toEqual([
      { type: 'error', message: 'Could not download the Wasm generator (HTTP 404).' },
    ]);
  });

  it('reports a network failure', async () => {
    stubDownload(new TypeError('Failed to fetch'));
    send({ type: 'start', settings: SETTINGS });
    await settle();
    expect(sent).toEqual([
      { type: 'error', message: 'Could not download the Wasm generator (Failed to fetch).' },
    ]);
  });

  it('reports a file that is not valid Wasm', async () => {
    stubDownload(new Response('<!doctype html><title>Not found</title>'));
    send({ type: 'start', settings: SETTINGS });
    await settle();
    expect(sent).toEqual([
      { type: 'error', message: 'The Wasm generator file is damaged and could not be compiled.' },
    ]);
  });
});

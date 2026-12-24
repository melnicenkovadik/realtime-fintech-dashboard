/// <reference lib="webworker" />
import wasmUrl from '../../../wasm/build/generator.wasm';
import { WorkerCommand, WorkerEvent } from './messages';
import { ProducerRun } from './producer-run';
import { ProducerSettings } from './settings';
import { createGenerator } from './wasm-generator';

let run: ProducerRun | null = null;

addEventListener('message', ({ data }: MessageEvent<WorkerCommand>) => {
  if (data.type === 'start') void start(data.settings);
  if (data.type === 'pause') run?.pause();
  if (data.type === 'resume') run?.start();
});

async function start(settings: ProducerSettings): Promise<void> {
  try {
    const module = await loadGeneratorModule();
    // The seed is the only random value that comes from JavaScript.
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const generator = createGenerator(module, settings.instrumentCount, seed);
    run?.pause(); // one worker never keeps two timers
    run = new ProducerRun(
      generator,
      settings,
      (snapshot) => send({ type: 'snapshot', ...snapshot }),
      sendError,
    );
    run.start();
    send({ type: 'ready' });
  } catch (error) {
    sendError(error);
  }
}

async function loadGeneratorModule(): Promise<WebAssembly.Module> {
  let bytes: ArrayBuffer;
  try {
    // The time limit stops a stalled request from leaving the app in "Starting" forever.
    const response = await fetch(wasmUrl, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    bytes = await response.arrayBuffer();
  } catch (error) {
    throw new Error(`Could not download the Wasm generator (${messageOf(error)}).`, {
      cause: error,
    });
  }
  try {
    return await WebAssembly.compile(bytes);
  } catch (error) {
    throw new Error(`Could not compile the Wasm generator (${messageOf(error)}).`, {
      cause: error,
    });
  }
}

function send(event: WorkerEvent): void {
  postMessage(event);
}

function sendError(error: unknown): void {
  send({ type: 'error', message: messageOf(error) });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

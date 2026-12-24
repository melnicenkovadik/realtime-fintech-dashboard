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
    run = new ProducerRun(generator, settings, (snapshot) =>
      send({ type: 'snapshot', ...snapshot }),
    );
    run.start();
    send({ type: 'ready' });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}

async function loadGeneratorModule(): Promise<WebAssembly.Module> {
  let response: Response;
  try {
    response = await fetch(wasmUrl);
  } catch {
    throw new Error('Could not download the Wasm generator. Check the network connection.');
  }
  if (!response.ok) {
    throw new Error(`Could not download the Wasm generator (HTTP ${response.status}).`);
  }
  try {
    return await WebAssembly.compile(await response.arrayBuffer());
  } catch {
    throw new Error('The Wasm generator file is damaged and could not be compiled.');
  }
}

function send(event: WorkerEvent): void {
  postMessage(event);
}

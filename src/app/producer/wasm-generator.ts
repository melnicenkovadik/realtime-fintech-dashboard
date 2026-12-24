import { FIELDS_PER_UPDATE } from './metrics';
import { MarketGenerator } from './producer-run';

// Functions and memory exported by wasm/assembly/generator.ts.
interface GeneratorExports {
  memory: WebAssembly.Memory;
  init(instrumentCount: number, seed: number): void;
  generate(count: number): number;
  batchPointer(): number;
}

// AssemblyScript calls this import when an assertion fails, for example an index out of range.
function abort(_message: number, _fileName: number, line: number, column: number): never {
  throw new Error(`The Wasm generator stopped at line ${line}, column ${column}.`);
}

// Creates a generator with its own Wasm instance, so every run has separate state.
export function createGenerator(
  module: WebAssembly.Module,
  instrumentCount: number,
  seed: number,
): MarketGenerator {
  const instance = new WebAssembly.Instance(module, { env: { abort } });
  // WHY: WebAssembly exports have no TypeScript types. The shape is defined by the Wasm source.
  const wasm = instance.exports as unknown as GeneratorExports;
  wasm.init(instrumentCount, seed);

  return {
    // The result is a view into the Wasm memory. It is valid until the next call.
    nextBatch(size: number): Int32Array {
      const written = wasm.generate(size);
      return new Int32Array(wasm.memory.buffer, wasm.batchPointer(), written * FIELDS_PER_UPDATE);
    },
  };
}

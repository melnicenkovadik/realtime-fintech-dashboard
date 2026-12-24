// Market update generator. This file is AssemblyScript and compiles to WebAssembly.
// All randomness and price logic live here. The host only passes a seed and reads the batch.

export const MAX_INSTRUMENTS: i32 = 50;
export const MAX_BATCH_SIZE: i32 = 1000;

// One update is seven i32 values in this order:
// instrument index, trade price, trade quantity, bid, ask, bid quantity, ask quantity.
export const FIELDS_PER_UPDATE: i32 = 7;

const MIN_MID_CENTS: i32 = 100; // $1.00, keeps the bid positive
const MAX_HALF_SPREAD_CENTS: i32 = 3;
const MAX_TRADE_QUANTITY: i32 = 100;
const MAX_BOOK_QUANTITY: i32 = 1000;

// State kept between calls: the start and the current mid price of every instrument,
// and the random generator state.
const startCents = new StaticArray<i32>(MAX_INSTRUMENTS);
const midCents = new StaticArray<i32>(MAX_INSTRUMENTS);
let instrumentCount: i32 = 0;
let randomState: u32 = 1;

// The batch is written into this fixed buffer and the host reads it from the Wasm memory.
// Nothing is allocated after start, so memory use is constant.
const batch = new StaticArray<i32>(MAX_BATCH_SIZE * FIELDS_PER_UPDATE);

// xorshift32: a small pseudo random generator. The same seed gives the same sequence.
function nextRandom(): u32 {
  let x = randomState;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  randomState = x;
  return x;
}

// Random integer from 0 to limit - 1.
function randomBelow(limit: i32): i32 {
  return <i32>(nextRandom() % <u32>limit);
}

function clamp(value: i32, low: i32, high: i32): i32 {
  return max(low, min(high, value));
}

// Starts a new run: resets the random generator and gives every instrument a start price.
export function init(count: i32, seed: u32): void {
  instrumentCount = clamp(count, 1, MAX_INSTRUMENTS);
  // xorshift32 never leaves state 0, so a zero seed is replaced.
  randomState = seed != 0 ? seed : 0x9e3779b9;
  for (let i = 0; i < instrumentCount; i++) {
    startCents[i] = 5_000 + randomBelow(45_001); // $50.00 to $500.00
    midCents[i] = startCents[i];
  }
}

// Writes `count` updates into the batch buffer and returns how many were written.
export function generate(count: i32): i32 {
  if (instrumentCount == 0) return 0; // init was not called
  const size = clamp(count, 0, MAX_BATCH_SIZE);

  for (let i = 0; i < size; i++) {
    const instrument = randomBelow(instrumentCount);

    // Random walk: the new price is the old one plus a small step (up to 0.1 %, at least 1 cent).
    const previous = midCents[instrument];
    const maxStep = max(1, previous / 1000);
    const step = randomBelow(2 * maxStep + 1) - maxStep;
    // A weak pull back to the start price. Without it a long fast run drifts far away
    // and ends at the price floor.
    const pull = (startCents[instrument] - previous) / 256;
    const mid = max(MIN_MID_CENTS, previous + step + pull);
    midCents[instrument] = mid;

    const bid = mid - 1 - randomBelow(MAX_HALF_SPREAD_CENTS);
    const ask = mid + 1 + randomBelow(MAX_HALF_SPREAD_CENTS);
    const tradePrice = randomBelow(2) == 0 ? bid : ask;

    const offset = i * FIELDS_PER_UPDATE;
    batch[offset] = instrument;
    batch[offset + 1] = tradePrice;
    batch[offset + 2] = 1 + randomBelow(MAX_TRADE_QUANTITY);
    batch[offset + 3] = bid;
    batch[offset + 4] = ask;
    batch[offset + 5] = randomBelow(MAX_BOOK_QUANTITY + 1);
    batch[offset + 6] = randomBelow(MAX_BOOK_QUANTITY + 1);
  }
  return size;
}

// Address of the batch buffer inside the Wasm memory.
export function batchPointer(): usize {
  return changetype<usize>(batch);
}

# Realtime market dashboard

Test task "Realtime Fintech Dashboard". An Angular app with two pages: a live market table and
the settings of the data producer. The data comes from a small WebAssembly library that I wrote in
AssemblyScript. It runs inside a Web Worker.

**Live:** https://realtime-fintech-dashboard.vercel.app (settings page: [`/settings`](https://realtime-fintech-dashboard.vercel.app/settings))

Stack: Angular 22 (zoneless, signals, signal forms), TypeScript strict, AssemblyScript 0.28,
Vitest. No other runtime libraries.

## Run

Node 24 is needed (there is an `.nvmrc`).

```bash
nvm use
npm ci
npm start        # builds the Wasm file, then serves http://localhost:4200
```

```bash
npm test                  # builds the Wasm file, then runs all unit tests once
npm run lint              # ESLint (TypeScript, templates, accessibility) and Prettier
npm run build             # production build into dist/market-dashboard/browser
npm run build:wasm        # only wasm/assembly/generator.ts -> wasm/build/generator.wasm
```

The compiled `.wasm` file is not in the repository. `npm start`, `npm test` and `npm run build`
build it first (about one second).

## How it works

```mermaid
flowchart LR
  subgraph page["Page (main thread)"]
    form["Settings form"] -- "Apply" --> service["ProducerService<br/>signals"]
    service --> table["Dashboard table"]
  end
  subgraph worker["Web Worker (one per run)"]
    run["ProducerRun<br/>timer"] -- "generate(n)" --> wasm["Wasm generator<br/>random walk"]
    wasm -- "batch in Wasm memory" --> totals["MetricsAggregator<br/>totals per instrument"]
  end
  service -- "start, pause, resume" --> run
  totals -- "snapshot, at most every 100 ms" --> service
```

1. `ProducerService` is a root service. It starts a run with the defaults when the app starts.
   A run is one Web Worker.
2. The worker downloads and compiles `generator.wasm`, then a timer asks it for a batch every
   interval.
3. The Wasm generator keeps a price for every instrument, moves it by a small random step and
   writes the batch into a fixed buffer in its memory: seven integers per update.
4. The worker reads that buffer and adds **every** update to the totals of its instrument
   (`MetricsAggregator`). No history is kept.
5. About every 100 ms the worker sends a snapshot of ready metrics to the page. The page puts it
   into a signal and the table shows it.

Where things are:

```
wasm/assembly/generator.ts     the Wasm library (AssemblyScript)
src/app/producer/
  settings.ts                  setting names, defaults, ranges, validation
  market-update.ts             one market update and its layout in the Wasm buffer
  instrument-symbols.ts        the 50 display names (ALFA, BETA, ...)
  metrics.ts                   the five formulas and the totals per instrument
  producer-run.ts              one run: timer, pause and resume, snapshot rate
  wasm-generator.ts            creates a Wasm instance and reads batches from its memory
  producer.worker.ts           the worker: loads the Wasm file, wires the parts together
  producer.service.ts          page side: owns the worker, keeps state in signals
  messages.ts                  message types between the page and the worker
src/app/dashboard/             table page and number formatting
src/app/settings/              form page
src/app/status-badge/          status label, used in the header and on the dashboard
src/app/testing/               test helpers: a fake Web Worker and a batch builder
```

## Decisions and trade-offs

- **AssemblyScript for Wasm.** It reads like TypeScript, the toolchain is one npm package and the
  build takes a second, so CI stays fast. The module has no allocation after start (fixed
  arrays), so its memory use is constant. The compiled file is about 1.5 KB.
- **What runs in Wasm.** The random generator (xorshift32), the price walk, bid, ask, quantities
  and the choice of the trade price. TypeScript gives it only one thing: a random seed from
  `crypto.getRandomValues`. That makes the tests repeatable (fixed seed) and every real run
  different.
- **Prices.** A price moves by a random step of up to 0.1 % with a weak pull back to its start
  price. Without the pull one instrument at the maximum rate drifts to the price floor in some
  minutes. The bid is 1 to 3 cents under the mid price and the ask 1 to 3 cents over it, so the bid is always below the ask. The
  last traded price is the bid or the ask, so it can jump by the spread between two updates.
- **Metrics are calculated in the worker, in TypeScript.** The page thread only draws. The
  formulas are plain functions in one file, easy to test and to change.
- **The screen refreshes less often than the data arrives.** Totals are updated for every update
  in the worker. A snapshot goes to the page every few batches, about every 100 ms
  (`SNAPSHOT_INTERVAL_MS`). At the maximum settings the generator makes 20,000 updates per second
  and the page gets at most 10 small messages per second. When the run is paused the worker sends one last snapshot, so the paused
  numbers are the final ones.
- **One worker per run.** Apply terminates the old worker and creates a new one. Nothing from the
  old run can stay alive: no timer, no totals, no generator state. The cost is one request for
  the 1.5 KB Wasm file per Apply. A message from the old worker that is already on its
  way is ignored, because every handler checks that its worker is still the current one.
- **An open tab after a new deployment.** The worker file has a hash in its name, so a tab with the
  old version can fail to load it on the next Apply. The page then asks the user to try
  again or reload.
- **Wrong calls stop the Wasm module.** The generator checks the instrument count and the batch
  size with `assert`. The form and the service check them first, so an error here means a bug, and
  the page shows it instead of hiding it.
- **One signal for the run state.** Apply replaces the whole state in one step, so the page never
  shows values of two runs together.
- **`setInterval` in the worker.** One batch takes a small part of a millisecond, so the timer keeps
  its rate: at 50 / 1000 / 50 ms I measured 20,000 updates per second in Chrome. A chain of
  `setTimeout` calls with drift correction would add code and no accuracy here.
- **One small object per update.** The aggregator reads each update as a `MarketUpdate` with named
  fields. This costs about 1 ms of CPU per second at the maximum rate, and the code is easier to read.
- **Pause and resume** stop and start the timer in the same worker. After Resume the next batch
  comes one full interval later, so nothing is generated for the paused time.
- **The first batch comes one interval after the start.** This follows "time between batches" and
  the "no data yet" state is visible for a moment.
- **Sums are plain numbers.** They are exact up to 2^53. With the maximum settings and one
  instrument that takes many hours, and after that the error is far below one cent. I did not
  use BigInt for this.
- **Normal URLs (`/settings`).** The host sends every address that is not a file to `index.html`
  (the rewrite in `vercel.json`), so a direct link and a reload of any page work.
- **Signal forms.** The form state is signals like the rest of the app. The rules are one plain
  function (`settingError`) that the form, the service and the tests share.
- **Apply always starts a new run,** also with unchanged values. It is the way to restart and
  clear the totals.

## Tests

`npm test` runs 113 tests with Vitest. No test waits for real time: timers are fake.

- `producer/metrics.spec.ts`: formulas, the worked example, zero denominators, separate
  instruments, every trade counted once, totals above the 32-bit range.
- `producer/settings.spec.ts`: ranges, whole numbers, empty and wrong input.
- `producer/producer-run.spec.ts`: batch size and interval, pause and resume, no catch-up after
  resume, snapshot rate limit without losing trades.
- `producer/producer.worker.spec.ts`: the worker file itself with the real Wasm module: ready,
  snapshots, pause and resume, download and compile errors.
- `producer/producer.service.spec.ts`: start with defaults, reset on Apply, results of an old run
  are rejected, pause and resume, errors, cleanup.
- `producer/wasm-generator.spec.ts`: runs the **compiled Wasm module**: batch sizes, valid values
  for 1 to 50 instruments, small price steps, same seed gives the same data, 5 million updates stay
  near the start price, limits equal to the TypeScript side.
- `settings/settings-page.spec.ts`, `dashboard/dashboard-page.spec.ts`, `app.spec.ts`: the form
  does nothing until Apply, error messages, `n/a` values, Pause button, navigation keeps one
  producer.

## Deployment

Vercel is connected to this repository. Every push to `main` starts a build on Vercel with the
command from `vercel.json`: `npm test && npm run build`. The tests run first (this also builds the
Wasm file), so a failing test stops the deployment and the previous version stays live. There is
no manual step. Lint is a local check and does not block a deployment.

## Limits

- The market model is simple on purpose: a random walk, no order matching.
- Browsers may slow down timers in background tabs, so a hidden tab can generate batches less often
  than requested. The totals stay correct.
- Settings are not saved. A reload starts with the defaults, as the task allows.
- No end-to-end tests, as the task allows. I checked the pages by hand at phone and desktop width.

## Example: add a fourth setting

1. Add its name to `SETTING_NAMES` in `producer/settings.ts`.
2. The compiler then asks for its range, its default and its form text (`settings-page.ts`). The
   form field and the validation appear without other changes.
3. Use the value in `ProducerRun`, or pass it to `init` in the Wasm module.

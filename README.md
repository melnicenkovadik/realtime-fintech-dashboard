# Realtime market dashboard

Test task "Realtime Fintech Dashboard". An Angular app with two pages: a live market table and
the settings of the data producer. The data comes from a small WebAssembly library that I wrote in
AssemblyScript. It runs inside a Web Worker.

**Live:** https://melnicenkovadik.github.io/realtime-fintech-dashboard/
(settings page: [`/#/settings`](https://melnicenkovadik.github.io/realtime-fintech-dashboard/#/settings))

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
  settings.ts                  settings type, defaults, ranges, validation
  instrument-symbols.ts        the 50 display names (ALFA, BETA, ...)
  metrics.ts                   the five formulas and the totals per instrument
  producer-run.ts              one run: timer, pause and resume, snapshot rate
  wasm-generator.ts            creates a Wasm instance and reads batches from its memory
  producer.worker.ts           the worker: loads the Wasm file, wires the parts together
  producer.service.ts          page side: owns the worker, keeps state in signals
  messages.ts                  message types between the page and the worker
src/app/dashboard/             table page and number formatting
src/app/settings/              form page
src/app/testing/fake-worker.ts stand-in for the Web Worker in tests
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
  minutes. The bid is 1 to 3 cents
  under the mid price and the ask 1 to 3 cents over it, so the bid is always below the ask. The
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
- **Pause and resume** stop and start the timer in the same worker. After Resume the next batch
  comes one full interval later, so nothing is generated for the paused time.
- **The first batch comes one interval after the start.** This follows "time between batches" and
  the "no data yet" state is visible for a moment.
- **Sums are plain numbers.** They are exact up to 2^53. With the maximum settings and one
  instrument that takes many hours, and after that the error is far below one cent. I did not
  use BigInt for this.
- **Hash URLs (`/#/settings`).** GitHub Pages has no fallback to `index.html`. With hash URLs a
  direct link and a reload always work and answer with HTTP 200. An address without the hash
  (`/settings`) is sent to the right page by `public/404.html`.
- **Signal forms.** The form state is signals like the rest of the app. The rules are one plain
  function (`settingError`) that the form, the service and the tests share.
- **Apply always starts a new run,** also with unchanged values. It is the way to restart and
  clear the totals.

## Task checklist

| Task | Where |
|---|---|
| Two pages: dashboard and settings | `src/app/app.routes.ts` |
| One row per instrument, five metrics | `dashboard/dashboard-page.html`, `producer/metrics.ts` |
| Last price, spread, volume, VWAP, imbalance formulas | `producer/metrics.ts` (`spread`, `vwap`, `orderBookImbalance`, `MetricsAggregator.addBatch`) |
| Cumulative volume and VWAP, every trade counted once | `MetricsAggregator.addBatch`, test "counts every trade once..." |
| Bid and ask quantities are not volume | test "does not add bid and ask quantities to the volume" |
| Unavailable values and zero volume before data | `emptyMetrics` in `producer/metrics.ts`, `ProducerService.apply` |
| Unavailable when a denominator is zero | `vwap`, `orderBookImbalance` return `null`, shown as `n/a` |
| Prices as currency, imbalance from -1 to +1 | `dashboard/format.ts` |
| Pause/Resume and producer status | `dashboard/dashboard-page.html`, `ProducerService.pause` and `resume`, `ProducerRun.pause` and `start` |
| No data for the paused time, totals kept | `producer/producer-run.ts`, tests "generates nothing while paused..." and "keeps the totals..." |
| Worked example ($102, 40, $101.50, $0.04, 0.20) | test "matches the worked example from the task" in `metrics.spec.ts`, shown on the page in `dashboard-page.spec.ts` |
| Validated form, three settings, defaults, ranges, integers | `producer/settings.ts`, `settings/settings-page.ts` |
| Editing does not affect the producer | the form edits a copy (`draft`), test "does not touch the producer while the form is edited" |
| Apply starts a new run and clears values, also from pause | `ProducerService.apply` |
| App starts with the defaults | `ProducerService` constructor, injected in `app.ts` |
| Navigation keeps the run and its state, no extra producers | root service, test "keeps one producer, its state and its totals..." |
| Old results never overwrite the new run | worker identity check in `ProducerService.apply`, test "ignores results that still arrive..." |
| Wasm generates market updates with state between calls | `wasm/assembly/generator.ts` |
| Batches of the requested size | `generate(count)`, test "returns batches of the requested size" |
| Prices evolve, positive, bid below ask, trade at bid or ask, valid quantities | `generate`, tests "generates valid values...", "moves each price in small steps..." |
| Randomness and price logic run in Wasm | `nextRandom`, `generate` in `wasm/assembly/generator.ts` |
| Wasm is loaded and executed in a Web Worker | `producer/producer.worker.ts`, `producer/wasm-generator.ts` |
| Integer cents, rounding only for display | generator and totals use integers, `dashboard/format.ts` rounds |
| No event history | `MetricsAggregator` keeps only totals and latest values |
| Usable at high rates | snapshot every few batches in `producer/producer-run.ts`, checked by hand with 50 / 1000 / 50 ms |
| Initialization errors are shown | `loadGeneratorModule` in the worker, `ProducerService.fail`, error block with "Try again" on every page (`app.html`) |
| Resources are cleaned up | `ProducerService.stopWorker` on Apply, on error and on destroy |
| Unit tests for all four groups | `src/app/**/*.spec.ts`, see below |
| Repository, README, history | this repository |
| Automatic deployment on every push | `.github/workflows/deploy.yml` |

## Tests

`npm test` runs 106 tests with Vitest. No test waits for real time: timers are fake.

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

GitHub Pages with GitHub Actions (`.github/workflows/deploy.yml`). Every push to `main` installs
the packages, runs the tests, builds the Wasm file and the app, and publishes the
result. A failing test stops the deployment.

## Limits

- The market model is simple on purpose: a random walk, no order matching.
- Browsers may slow down timers in background tabs, so a hidden tab can generate batches less often
  than requested. The totals stay correct.
- Settings are not saved. A reload starts with the defaults, as the task allows.
- No end-to-end tests. I checked the pages by hand at phone and desktop width.

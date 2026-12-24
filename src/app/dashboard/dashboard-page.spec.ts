import { ComponentFixture, TestBed } from '@angular/core/testing';
import { emptyMetrics } from '../producer/metrics';
import { FakeWorker, provideFakeWorkers } from '../testing/fake-worker';
import { DashboardPage } from './dashboard-page';

describe('DashboardPage', () => {
  let workers: FakeWorker[];
  let fixture: ComponentFixture<DashboardPage>;
  let page: HTMLElement;

  const cells = (rowIndex: number): string[] =>
    Array.from(page.querySelectorAll('tbody tr')[rowIndex].children, (cell) =>
      cell.textContent!.trim(),
    );
  const toggle = (): HTMLButtonElement =>
    page.querySelector<HTMLButtonElement>('[data-testid=pause-toggle]')!;
  const status = (): string => page.querySelector('[data-testid=status]')!.textContent!.trim();

  beforeEach(async () => {
    workers = [];
    TestBed.configureTestingModule({ providers: [provideFakeWorkers(workers)] });
    fixture = TestBed.createComponent(DashboardPage);
    page = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('shows one row per instrument with unavailable values and zero volume before data', () => {
    expect(page.querySelectorAll('tbody tr').length).toBe(5);
    expect(cells(0)).toEqual(['ALFA', 'n/a', 'n/a', '0', 'n/a', 'n/a']);
    expect(cells(1)[0]).toBe('BETA');
    expect(status()).toBe('Starting');
    expect(toggle().disabled).toBe(true);
  });

  it('shows the worked example from the task with currency and imbalance format', async () => {
    const rows = emptyMetrics(5);
    rows[0] = {
      symbol: 'ALFA',
      lastPriceCents: 10_200,
      spreadCents: 4,
      volume: 40,
      vwapCents: 10_150,
      imbalance: 0.2,
    };
    workers[0].emit({ type: 'ready' });
    workers[0].emit({ type: 'snapshot', rows, updateCount: 2 });
    await fixture.whenStable();

    expect(cells(0)).toEqual(['ALFA', '$102.00', '$0.04', '40', '$101.50', '+0.20']);
    expect(cells(1)).toEqual(['BETA', 'n/a', 'n/a', '0', 'n/a', 'n/a']);
    expect(page.querySelector('[data-testid=update-count]')!.textContent!.trim()).toBe('2');
  });

  it('pauses and resumes with one button', async () => {
    workers[0].emit({ type: 'ready' });
    await fixture.whenStable();
    expect(status()).toBe('Running');
    expect(toggle().textContent!.trim()).toBe('Pause');

    toggle().click();
    await fixture.whenStable();
    expect(status()).toBe('Paused');
    expect(toggle().textContent!.trim()).toBe('Resume');

    toggle().click();
    await fixture.whenStable();
    expect(status()).toBe('Running');
    expect(workers[0].commands.map((command) => command.type)).toEqual([
      'start',
      'pause',
      'resume',
    ]);
  });

  it('shows the error and starts a new run on "Try again"', async () => {
    workers[0].emit({
      type: 'error',
      message: 'Could not download the Wasm generator (HTTP 404).',
    });
    await fixture.whenStable();

    const alert = page.querySelector('[role=alert]')!;
    expect(alert.textContent).toContain('Could not download the Wasm generator (HTTP 404).');
    expect(status()).toBe('Error');
    expect(toggle().disabled).toBe(true);

    alert.querySelector('button')!.click();
    await fixture.whenStable();
    expect(workers.length).toBe(2);
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(status()).toBe('Starting');
  });
});

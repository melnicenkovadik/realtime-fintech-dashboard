import { ComponentFixture, TestBed } from '@angular/core/testing';
import { emptyMetrics } from '../producer/metrics';
import { ProducerService } from '../producer/producer.service';
import { FakeWorker, provideFakeWorkers } from '../testing/fake-worker';
import { DashboardPage } from './dashboard-page';

describe('DashboardPage', () => {
  let workers: FakeWorker[];
  let fixture: ComponentFixture<DashboardPage>;
  let page: HTMLElement;

  const cells = (rowIndex: number): string[] =>
    Array.from(page.querySelectorAll('tbody tr')[rowIndex].children, (cell) =>
      cell.textContent.trim(),
    );
  const toggle = (): HTMLButtonElement =>
    page.querySelector<HTMLButtonElement>('[data-testid=pause-toggle]')!;
  const status = (): string => page.querySelector('[data-testid=status]')!.textContent.trim();

  beforeEach(async () => {
    workers = [];
    TestBed.configureTestingModule({ providers: [provideFakeWorkers(workers)] });
    fixture = TestBed.createComponent(DashboardPage);
    page = fixture.nativeElement as HTMLElement;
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
    expect(page.querySelector('[data-testid=update-count]')!.textContent.trim()).toBe('2');
  });

  it('shows the settings of the run and its nominal rate', async () => {
    TestBed.inject(ProducerService).apply({
      instrumentCount: 7,
      updatesPerBatch: 1000,
      batchIntervalMs: 50,
    });
    await fixture.whenStable();
    const facts = Array.from(page.querySelectorAll('.facts dd'), (fact) =>
      fact.textContent.replace(/\s+/g, ' ').trim(),
    );
    expect(facts).toEqual(['#2', '7', '1,000 updates every 50 ms', '20,000 updates/s', '0']);
  });

  it('pauses and resumes with one button', async () => {
    workers[0].emit({ type: 'ready' });
    await fixture.whenStable();
    expect(status()).toBe('Running');
    expect(toggle().textContent.trim()).toBe('Pause');

    toggle().click();
    await fixture.whenStable();
    expect(status()).toBe('Paused');
    expect(toggle().textContent.trim()).toBe('Resume');

    toggle().click();
    await fixture.whenStable();
    expect(status()).toBe('Running');
    expect(workers[0].commands.map((command) => command.type)).toEqual([
      'start',
      'pause',
      'resume',
    ]);
  });

  it('shows the error status and disables Pause when the producer failed', async () => {
    workers[0].emit({ type: 'error', message: 'failed' });
    await fixture.whenStable();
    expect(status()).toBe('Error');
    expect(toggle().disabled).toBe(true);
  });
});

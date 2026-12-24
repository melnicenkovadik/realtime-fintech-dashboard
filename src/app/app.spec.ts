import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from './app';
import { routes } from './app.routes';
import { emptyMetrics } from './producer/metrics';
import { ProducerService } from './producer/producer.service';
import { FakeWorker, provideFakeWorkers } from './testing/fake-worker';

describe('navigation', () => {
  let workers: FakeWorker[];

  beforeEach(() => {
    workers = [];
    TestBed.configureTestingModule({
      providers: [provideFakeWorkers(workers), provideRouter(routes)],
    });
  });

  it('starts the producer with the app, also when the settings page opens first', async () => {
    TestBed.createComponent(App);
    await RouterTestingHarness.create('/settings');
    expect(workers.length).toBe(1);
  });

  it('keeps one producer, its state and its totals when moving between pages', async () => {
    const harness = await RouterTestingHarness.create('/');
    const producer = TestBed.inject(ProducerService);
    const rows = emptyMetrics(5).map((row) => ({ ...row, volume: 70 }));
    workers[0].emit({ type: 'ready' });
    workers[0].emit({ type: 'snapshot', rows, updateCount: 100 });
    producer.pause();

    await harness.navigateByUrl('/settings');
    await harness.navigateByUrl('/');
    await harness.navigateByUrl('/settings');
    await harness.navigateByUrl('/');

    expect(workers.length).toBe(1);
    expect(workers[0].terminated).toBe(false);
    expect(workers[0].commands.map((command) => command.type)).toEqual(['start', 'pause']);
    expect(producer.status()).toBe('paused');
    expect(producer.runNumber()).toBe(1);
    expect(producer.rows()[0].volume).toBe(70);
    expect(harness.routeNativeElement?.textContent).toContain('Paused');
  });

  it('opens the dashboard for an unknown address', async () => {
    const harness = await RouterTestingHarness.create('/nothing-here');
    expect(harness.routeNativeElement?.querySelector('table')).not.toBeNull();
  });

  it('shows a producer error on every page and starts a new run on "Try again"', async () => {
    const fixture = TestBed.createComponent(App);
    const shell = fixture.nativeElement as HTMLElement;
    await TestBed.inject(Router).navigateByUrl('/settings');
    workers[0].emit({
      type: 'error',
      message: 'Could not download the Wasm generator (HTTP 404).',
    });
    await fixture.whenStable();

    const alert = shell.querySelector('.error')!;
    expect(shell.querySelector('app-settings-page')).not.toBeNull();
    expect(alert.textContent).toContain('Could not download the Wasm generator (HTTP 404).');
    expect(shell.querySelector('.app-header .badge')!.textContent).toContain('Error');

    alert.querySelector('button')!.click();
    await fixture.whenStable();
    expect(workers.length).toBe(2);
    expect(shell.querySelector('.error')).toBeNull();
    expect(shell.querySelector('.app-header .badge')!.textContent).toContain('Starting');
  });
});

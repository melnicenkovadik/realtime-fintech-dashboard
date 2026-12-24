import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProducerService } from '../producer/producer.service';
import { DEFAULT_SETTINGS } from '../producer/settings';
import { FakeWorker, provideFakeWorkers } from '../testing/fake-worker';
import { SettingsPage } from './settings-page';

describe('SettingsPage', () => {
  let workers: FakeWorker[];
  let fixture: ComponentFixture<SettingsPage>;
  let page: HTMLElement;
  let producer: ProducerService;

  const input = (id: string): HTMLInputElement => page.querySelector<HTMLInputElement>(`#${id}`)!;
  const errorOf = (id: string): string => page.querySelector(`#${id}-error`)!.textContent.trim();
  const applyButton = (): HTMLButtonElement =>
    page.querySelector<HTMLButtonElement>('button[type=submit]')!;

  async function type(id: string, value: string): Promise<void> {
    input(id).value = value;
    input(id).dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
  }

  beforeEach(async () => {
    workers = [];
    TestBed.configureTestingModule({ providers: [provideFakeWorkers(workers), provideRouter([])] });
    producer = TestBed.inject(ProducerService);
    fixture = TestBed.createComponent(SettingsPage);
    page = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  });

  it('starts with the active settings', () => {
    expect(input('instrument-count').value).toBe('5');
    expect(input('updates-per-batch').value).toBe('100');
    expect(input('batch-interval').value).toBe('500');
    expect(applyButton().disabled).toBe(false);
  });

  it('does not touch the producer while the form is edited', async () => {
    await type('instrument-count', '20');
    await type('updates-per-batch', '1000');
    await type('batch-interval', '50');

    expect(workers.length).toBe(1);
    expect(workers[0].commands.length).toBe(1);
    expect(producer.settings()).toEqual(DEFAULT_SETTINGS);
    expect(producer.runNumber()).toBe(1);
  });

  it('starts a new run with the edited values on Apply', async () => {
    await type('instrument-count', '20');
    await type('batch-interval', '50');
    await submit();

    const expected = { instrumentCount: 20, updatesPerBatch: 100, batchIntervalMs: 50 };
    expect(producer.settings()).toEqual(expected);
    expect(workers.length).toBe(2);
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].commands).toEqual([{ type: 'start', settings: expected }]);
    expect(page.textContent).toContain('Run #2 started.');
  });

  it.each([
    ['instrument-count', '0', 'Use a value from 1 to 50.'],
    ['instrument-count', '51', 'Use a value from 1 to 50.'],
    ['updates-per-batch', '1001', 'Use a value from 1 to 1000.'],
    ['batch-interval', '49', 'Use a value from 50 to 2000.'],
    ['batch-interval', '2001', 'Use a value from 50 to 2000.'],
    ['updates-per-batch', '10.5', 'Use a whole number.'],
    ['instrument-count', '', 'Enter a number.'],
  ])('shows an error and blocks Apply for %s = "%s"', async (id, value, message) => {
    await type(id, value);

    expect(errorOf(id)).toBe(message);
    expect(applyButton().disabled).toBe(true);

    await submit();
    expect(workers.length).toBe(1);
    expect(producer.settings()).toEqual(DEFAULT_SETTINGS);
  });

  it('allows Apply again after the value is fixed', async () => {
    await type('instrument-count', '99');
    expect(applyButton().disabled).toBe(true);

    await type('instrument-count', '50');
    expect(errorOf('instrument-count')).toBe('');
    expect(applyButton().disabled).toBe(false);
  });

  it('does not say that a run started when that run failed', async () => {
    await submit();
    expect(page.textContent).toContain('Run #2 started.');

    workers[1].emit({
      type: 'error',
      message: 'Could not download the Wasm generator (HTTP 404).',
    });
    await fixture.whenStable();
    expect(page.textContent).not.toContain('started.');
  });

  it('hides the message when another run replaced the one started here', async () => {
    await submit();
    producer.restart();
    await fixture.whenStable();
    expect(producer.runNumber()).toBe(3);
    expect(page.textContent).not.toContain('started.');
  });

  it('explains input that the browser cannot read as a number, such as "1e"', async () => {
    // jsdom does not report bad number input by itself, so the test sets the flag a browser sets.
    Object.defineProperty(input('instrument-count'), 'validity', { value: { badInput: true } });
    await type('instrument-count', '');

    expect(errorOf('instrument-count')).toBe('Enter a number.');
    expect(applyButton().disabled).toBe(true);

    await submit();
    expect(workers.length).toBe(1);
  });

  it('links each error to its field for screen readers', async () => {
    await type('batch-interval', '5');
    expect(errorOf('batch-interval')).toBe('Use a value from 50 to 2000.');
    expect(input('batch-interval').getAttribute('aria-describedby')).toBe(
      'batch-interval-hint batch-interval-error',
    );
    expect(input('batch-interval').getAttribute('aria-invalid')).toBe('true');
  });
});

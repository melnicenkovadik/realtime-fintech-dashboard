import { Component, computed, inject, signal } from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { ProducerService } from '../producer/producer.service';
import {
  SETTING_LIMITS,
  SETTING_NAMES,
  SettingLimit,
  SettingName,
  isValidSettings,
  settingError,
} from '../producer/settings';

// What the form holds while the user types. An empty number input gives null.
type SettingsDraft = Record<SettingName, number | null>;

// The text of each form field, in the order of SETTING_NAMES.
const FIELD_TEXTS: Record<SettingName, { id: string; label: string; note?: string }> = {
  instrumentCount: { id: 'instrument-count', label: 'Instrument count' },
  updatesPerBatch: {
    id: 'updates-per-batch',
    label: 'Updates per batch',
    note: 'This is the total for all instruments.',
  },
  batchIntervalMs: { id: 'batch-interval', label: 'Batch interval, ms' },
};

function checkAgainst(limit: SettingLimit) {
  return ({ value }: { value: () => number | null }) => {
    const message = settingError(value(), limit);
    return message === null ? null : { kind: 'setting', message };
  };
}

@Component({
  selector: 'app-settings-page',
  imports: [FormField, RouterLink],
  templateUrl: './settings-page.html',
  styleUrl: './settings-page.css',
})
export class SettingsPage {
  private readonly producer = inject(ProducerService);

  protected readonly fields = SETTING_NAMES.map((name) => ({ name, ...FIELD_TEXTS[name] }));
  protected readonly limits = SETTING_LIMITS;
  protected readonly activeSettings = this.producer.settings;

  // The draft is a copy of the active settings. The producer sees it only on Apply.
  protected readonly draft = signal<SettingsDraft>({ ...this.producer.settings() });
  protected readonly settingsForm = form(this.draft, (path) => {
    for (const name of SETTING_NAMES) validate(path[name], checkAgainst(SETTING_LIMITS[name]));
  });

  // The run started from this page. The message goes away when that run fails or is replaced.
  private readonly appliedRun = signal<number | null>(null);
  protected readonly startedRun = computed(() => {
    const isCurrent = this.appliedRun() === this.producer.runNumber();
    return isCurrent && this.producer.status() !== 'error' ? this.appliedRun() : null;
  });

  protected apply(event: Event): void {
    event.preventDefault();
    const draft = this.draft();
    // The form also knows about text that the browser cannot read as a number, such as "1e".
    if (this.settingsForm().invalid() || !isValidSettings(draft)) return;
    this.producer.apply(draft);
    this.appliedRun.set(this.producer.runNumber());
  }
}

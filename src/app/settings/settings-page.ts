import { Component, computed, inject, signal } from '@angular/core';
import { FormField, form, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { ProducerService } from '../producer/producer.service';
import {
  ProducerSettings,
  SETTING_LIMITS,
  SettingLimit,
  isValidSettings,
  settingError,
} from '../producer/settings';

// What the form holds while the user types. An empty number input gives null.
type SettingsDraft = { [K in keyof ProducerSettings]: number | null };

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

  protected readonly limits = SETTING_LIMITS;
  protected readonly activeSettings = this.producer.settings;

  // The draft is a copy of the active settings. The producer sees it only on Apply.
  protected readonly draft = signal<SettingsDraft>({ ...this.producer.settings() });
  protected readonly settingsForm = form(this.draft, (path) => {
    validate(path.instrumentCount, checkAgainst(SETTING_LIMITS.instrumentCount));
    validate(path.updatesPerBatch, checkAgainst(SETTING_LIMITS.updatesPerBatch));
    validate(path.batchIntervalMs, checkAgainst(SETTING_LIMITS.batchIntervalMs));
  });

  // Number of the run started from this page, hidden again if that run fails.
  private readonly appliedRunNumber = signal<number | null>(null);
  protected readonly appliedRun = computed(() =>
    this.producer.status() === 'error' ? null : this.appliedRunNumber(),
  );

  protected apply(event: Event): void {
    event.preventDefault();
    const draft = this.draft();
    if (!isValidSettings(draft)) return;
    this.producer.apply(draft);
    this.appliedRunNumber.set(this.producer.runNumber());
  }
}

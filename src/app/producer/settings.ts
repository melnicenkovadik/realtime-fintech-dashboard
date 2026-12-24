// A new setting starts here. The compiler then asks for its limit, default and form field.
export const SETTING_NAMES = ['instrumentCount', 'updatesPerBatch', 'batchIntervalMs'] as const;

export type SettingName = (typeof SETTING_NAMES)[number];
export type ProducerSettings = Record<SettingName, number>;

export interface SettingLimit {
  min: number;
  max: number;
}

export const SETTING_LIMITS: Record<SettingName, SettingLimit> = {
  instrumentCount: { min: 1, max: 50 },
  updatesPerBatch: { min: 1, max: 1000 },
  batchIntervalMs: { min: 50, max: 2000 },
};

export const DEFAULT_SETTINGS: ProducerSettings = {
  instrumentCount: 5,
  updatesPerBatch: 100,
  batchIntervalMs: 500,
};

// Returns the message to show under a field, or null when the value is fine.
// The value is `unknown` because it comes from user input.
export function settingError(value: unknown, limit: SettingLimit): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter a number.';
  if (!Number.isInteger(value)) return 'Use a whole number.';
  if (value < limit.min || value > limit.max) {
    return `Use a value from ${limit.min} to ${limit.max}.`;
  }
  return null;
}

export function isValidSettings(
  settings: Record<SettingName, unknown>,
): settings is ProducerSettings {
  return SETTING_NAMES.every((name) => settingError(settings[name], SETTING_LIMITS[name]) === null);
}

// Nominal rate across all instruments, for example 100 updates every 500 ms is 200 per second.
export function updatesPerSecond(settings: ProducerSettings): number {
  return (settings.updatesPerBatch * 1000) / settings.batchIntervalMs;
}

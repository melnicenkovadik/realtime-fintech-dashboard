import {
  DEFAULT_SETTINGS,
  SETTING_LIMITS,
  isValidSettings,
  settingError,
  updatesPerSecond,
} from './settings';

describe('settings validation', () => {
  const limit = SETTING_LIMITS.batchIntervalMs; // 50 to 2000

  it('accepts whole numbers inside the range, including both ends', () => {
    expect(settingError(50, limit)).toBeNull();
    expect(settingError(500, limit)).toBeNull();
    expect(settingError(2000, limit)).toBeNull();
  });

  it('rejects values outside the range', () => {
    expect(settingError(49, limit)).toBe('Use a value from 50 to 2000.');
    expect(settingError(2001, limit)).toBe('Use a value from 50 to 2000.');
    expect(settingError(0, SETTING_LIMITS.instrumentCount)).toBe('Use a value from 1 to 50.');
    expect(settingError(-5, SETTING_LIMITS.updatesPerBatch)).toBe('Use a value from 1 to 1000.');
  });

  it('rejects numbers that are not whole', () => {
    expect(settingError(100.5, limit)).toBe('Use a whole number.');
  });

  it('rejects empty and non numeric input', () => {
    for (const value of [null, undefined, '', '100', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(settingError(value, limit)).toBe('Enter a number.');
    }
  });

  it('accepts the defaults from the task', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      instrumentCount: 5,
      updatesPerBatch: 100,
      batchIntervalMs: 500,
    });
    expect(isValidSettings(DEFAULT_SETTINGS)).toBe(true);
  });

  it('rejects a set when any one value is wrong', () => {
    expect(isValidSettings({ ...DEFAULT_SETTINGS, instrumentCount: 51 })).toBe(false);
    expect(isValidSettings({ ...DEFAULT_SETTINGS, updatesPerBatch: 1.5 })).toBe(false);
    expect(isValidSettings({ ...DEFAULT_SETTINGS, batchIntervalMs: null })).toBe(false);
  });

  it('gives the nominal rate across all instruments', () => {
    expect(updatesPerSecond(DEFAULT_SETTINGS)).toBe(200);
    expect(
      updatesPerSecond({ instrumentCount: 50, updatesPerBatch: 1000, batchIntervalMs: 50 }),
    ).toBe(20_000);
  });
});

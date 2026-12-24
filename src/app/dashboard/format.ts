// Display formatting only. Calculations keep full precision, rounding happens here.
export const UNAVAILABLE = 'n/a';

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const quantity = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const signedRatio = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
});

export function formatPrice(cents: number | null): string {
  return cents === null ? UNAVAILABLE : currency.format(cents / 100);
}

export function formatQuantity(value: number): string {
  return quantity.format(value);
}

// A value from -1 to +1 with two decimals, for example +0.20.
export function formatImbalance(value: number | null): string {
  return value === null ? UNAVAILABLE : signedRatio.format(value);
}

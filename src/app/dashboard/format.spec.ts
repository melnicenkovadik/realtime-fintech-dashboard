import { formatImbalance, formatPrice, formatQuantity } from './format';

describe('display formatting', () => {
  it('shows cents as currency', () => {
    expect(formatPrice(10_200)).toBe('$102.00');
    expect(formatPrice(4)).toBe('$0.04');
    expect(formatPrice(123_456_789)).toBe('$1,234,567.89');
  });

  it('rounds a calculated price only here', () => {
    expect(formatPrice(10_150)).toBe('$101.50');
    expect(formatPrice(10_150.4)).toBe('$101.50');
    expect(formatPrice(10_150.6)).toBe('$101.51');
  });

  it('shows the imbalance with a sign and two decimals', () => {
    expect(formatImbalance(0.2)).toBe('+0.20');
    expect(formatImbalance(-0.345)).toBe('-0.35');
    expect(formatImbalance(1)).toBe('+1.00');
    expect(formatImbalance(-1)).toBe('-1.00');
    expect(formatImbalance(0)).toBe('0.00');
  });

  it('shows a tiny imbalance as 0.00 without a sign', () => {
    expect(formatImbalance(0.001)).toBe('0.00');
    expect(formatImbalance(-0.001)).toBe('0.00');
  });

  it('shows n/a for unavailable values', () => {
    expect(formatPrice(null)).toBe('n/a');
    expect(formatImbalance(null)).toBe('n/a');
  });

  it('groups thousands in quantities', () => {
    expect(formatQuantity(0)).toBe('0');
    expect(formatQuantity(1_234_567)).toBe('1,234,567');
  });
});

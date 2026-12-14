import { formatCents, parseAmountToCents } from '../src/amount';

describe('parseAmountToCents', () => {
  it.each([
    ['12.50', 1250],
    ['12.5', 1250],
    ['12', 1200],
    ['0.01', 1],
    ['0.29', 29], // 0.29 * 100 is 28.999... in floating point
    [' 7.00 ', 700],
    ['99999.99', 9_999_999],
  ])('%j -> %i cents', (text, cents) => {
    expect(parseAmountToCents(text)).toBe(cents);
  });

  it.each(['', ' ', '0', '0.00', '-5', '12.345', 'abc', '1,000', '12,50', '.5', '5.', '1e3', '100000'])(
    '%j is rejected',
    (text) => {
      expect(parseAmountToCents(text)).toBeNull();
    },
  );
});

describe('formatCents', () => {
  it.each([
    [1250, '$12.50'],
    [1, '$0.01'],
    [9_999_999, '$99999.99'],
  ])('%i -> %s', (cents, text) => {
    expect(formatCents(cents)).toBe(text);
  });
});

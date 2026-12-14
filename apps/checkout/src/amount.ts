const MAX_CENTS = 9_999_999; // $99,999.99

// "12.50" -> 1250. Returns null for anything that is not a positive amount with at most two
// decimals. Works on the text so there are no floating point surprises (0.29 * 100 is not 29).
export function parseAmountToCents(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [whole, fraction = ''] = trimmed.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (cents <= 0 || cents > MAX_CENTS) {
    return null;
  }
  return cents;
}

// 1250 -> "$12.50"
export function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

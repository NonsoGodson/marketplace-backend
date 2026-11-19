/**
 * Converts a major-unit amount (naira) to the integer minor unit providers
 * expect (kobo). Every currency Paystack settles in (NGN, GHS, ZAR, KES, USD)
 * has 2 decimal places, so a flat ×100 is correct today. If a zero-decimal
 * currency is ever added, this is the one place that needs to learn about it.
 */
export function toMinorUnits(amount: number | string | { toString(): string }, _currency?: string): number {
  return Math.round(Number(amount.toString()) * 100);
}

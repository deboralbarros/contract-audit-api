/**
 * Quantities and percentages are decimals in the source. Comparing them as floats breaks on sums
 * (0.1 + 0.2 !== 0.3), so rules compare scaled integers: quantities in thousandths, percentages in hundredths.
 */
export const toMilli = (quantity: number): number => Math.round(quantity * 1000);
export const toHundredths = (pct: number): number => Math.round(pct * 100);

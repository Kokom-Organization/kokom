/** Convert decimal input without floating-point rounding or silently dropping fractions. */
export function decimalUnits(value: string, allowZero = false): number {
  const text = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text))
    throw new Error('Enter an amount with at most two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  const units = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(units) || units < (allowZero ? 0 : 1))
    throw new Error('Enter a valid positive amount.');
  return units;
}
export function money(cents: number) {
  return (cents / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

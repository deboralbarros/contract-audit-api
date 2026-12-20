/** Money is always an integer number of cents. */
export type Cents = number;

export class InvalidMoneyError extends Error {
  constructor(public readonly raw: unknown) {
    super(`invalid money value: ${String(raw)}`);
  }
}

/** Converts a decimal amount (e.g. 1234.56 or "1234.56") to integer cents without float drift. */
export function toCents(value: number | string): Cents {
  const s = typeof value === 'number' ? value.toFixed(2) : value.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new InvalidMoneyError(value);
  const neg = s.startsWith('-');
  const [i, f = ''] = s.replace('-', '').split('.');
  const cents = Number(i) * 100 + Number((f + '00').slice(0, 2));
  if (!Number.isSafeInteger(cents)) throw new InvalidMoneyError(value);
  return neg ? -cents : cents;
}

/** unit price (cents) * quantity (up to 3 decimals), rounded half up to the cent. */
export function multiplyCents(unitCents: Cents, quantity: number): Cents {
  const milli = Math.round(quantity * 1000);
  const raw = unitCents * milli;
  const q = Math.floor(Math.abs(raw) / 1000);
  const r = Math.abs(raw) % 1000;
  const rounded = q + (r >= 500 ? 1 : 0);
  return raw < 0 ? -rounded : rounded;
}

export function formatBrl(cents: Cents): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const int = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}R$ ${int},${String(abs % 100).padStart(2, '0')}`;
}

/** ISO calendar date, "YYYY-MM-DD", no timezone. */
export type IsoDate = string;

export class InvalidDateError extends Error {
  constructor(public readonly raw: string) {
    super(`invalid date: ${raw}`);
  }
}

const BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysIn(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

function build(y: number, m: number, d: number): IsoDate | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Strict DD/MM/YYYY parser. Returns null when invalid (e.g. 31/02/2025); never guesses. */
export function parseBrDate(raw: string | null | undefined): IsoDate | null {
  if (raw == null) return null;
  const m = BR.exec(raw.trim());
  if (!m) return null;
  return build(Number(m[3]), Number(m[2]), Number(m[1]));
}

/** Like parseBrDate but throws, for callers that must not continue on bad data. */
export function parseBrDateOrThrow(raw: string): IsoDate {
  const v = parseBrDate(raw);
  if (v === null) throw new InvalidDateError(raw);
  return v;
}

export function isValidIsoDate(raw: string): boolean {
  const m = ISO.exec(raw);
  return !!m && build(Number(m[1]), Number(m[2]), Number(m[3])) === raw;
}

/** ISO dates compare correctly as strings. */
export function compareIso(a: IsoDate, b: IsoDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Inclusive range check; a null bound means open-ended. */
export function isWithin(date: IsoDate, from: IsoDate | null, to: IsoDate | null): boolean {
  return (from === null || date >= from) && (to === null || date <= to);
}

/** Previous calendar day, used to close a price version the day before the next starts. */
export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number);
  const ms = Date.UTC(y, m - 1, d) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

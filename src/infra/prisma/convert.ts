import { IsoDate } from '../../core/dates/br-date';

/** DATE columns come back as UTC-midnight Date objects: format without any timezone shift. */
export const toIso = (d: Date | null | undefined): IsoDate | null => (d ? d.toISOString().slice(0, 10) : null);
export const fromIso = (s: IsoDate | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00.000Z`) : null);

/** BIGINT cents <-> number. Safe up to Number.MAX_SAFE_INTEGER cents, far beyond any contract value. */
export const toBig = (n: number | null | undefined): bigint | null => (n === null || n === undefined ? null : BigInt(n));
export const toNum = (b: bigint | null | undefined): number | null => (b === null || b === undefined ? null : Number(b));

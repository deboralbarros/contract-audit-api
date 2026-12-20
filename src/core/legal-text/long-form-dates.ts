import { IsoDate, parseBrDate } from '../dates/br-date';

const MONTHS: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** "1º de março de 2025", "10 de junho de 2025" (the day may carry º/°/o). Invalid calendar dates return null. */
const LONG = /(\d{1,2})\s*[ºo°]?\s+de\s+([A-Za-zÀ-ÿ]+)\s+de\s+(\d{4})/g;
const NUMERIC = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g;

/**
 * Every date written in a text, as ISO, in order of appearance: numeric DD/MM/YYYY and long-form
 * ("1º de março de 2025"). Used to check that a date an AI proposes is really written in its quote.
 */
export function datesWritten(text: string): IsoDate[] {
  const found: { at: number; iso: IsoDate }[] = [];
  for (const m of text.matchAll(NUMERIC)) {
    const iso = parseBrDate(m[0]);
    if (iso) found.push({ at: m.index ?? 0, iso });
  }
  for (const m of text.matchAll(LONG)) {
    const month = MONTHS[fold(m[2])];
    if (!month) continue;
    const iso = parseBrDate(`${m[1].padStart(2, '0')}/${String(month).padStart(2, '0')}/${m[3]}`);
    if (iso) found.push({ at: m.index ?? 0, iso });
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.iso);
}

import { addDays, IsoDate } from '../dates/br-date';
import { Cents } from '../money/money';
import { ReviewItem } from '../types';

export interface PriceRow {
  seq: number;
  itemCode: string;
  unitPriceCents: Cents;
  validFrom: IsoDate | null;
  /** As stored in the source; frequently NULL after a new readjustment. */
  validTo: IsoDate | null;
  addendumOrigin: number | null;
}

export interface PriceVersion extends PriceRow {
  validFrom: IsoDate;
  /** validTo resolved from the next version's start when the source left it NULL. */
  resolvedTo: IsoDate | null;
}

export interface PriceBook {
  versions: PriceVersion[];
  reviews: ReviewItem[];
}

/**
 * Resolves open-ended price versions. A version with NULL end lasts until the day before the next
 * version of the same item starts, which makes retroactive readjustments apply by competence date.
 */
export function buildPriceBook(contractCode: string, rows: PriceRow[]): PriceBook {
  const reviews: ReviewItem[] = [];
  const dated: (PriceRow & { validFrom: IsoDate })[] = [];
  for (const r of rows) {
    if (r.validFrom === null) {
      reviews.push({ code: 'LPU_WITHOUT_START', source: `tb_itens_lpu_origem:${contractCode}:${r.seq}`, excerpt: r.itemCode });
    } else dated.push({ ...r, validFrom: r.validFrom });
  }

  const byItem = new Map<string, (PriceRow & { validFrom: IsoDate })[]>();
  for (const r of dated) byItem.set(r.itemCode, [...(byItem.get(r.itemCode) ?? []), r]);

  const versions: PriceVersion[] = [];
  for (const [item, list] of byItem) {
    list.sort((a, b) => (a.validFrom < b.validFrom ? -1 : a.validFrom > b.validFrom ? 1 : a.seq - b.seq));
    list.forEach((cur, i) => {
      const next = list[i + 1];
      let resolvedTo = cur.validTo;
      if (next) {
        const closeBeforeNext = addDays(next.validFrom, -1);
        if (resolvedTo === null) resolvedTo = closeBeforeNext;
        else if (resolvedTo > closeBeforeNext) {
          // Explicit end overlaps the next version: the later version wins, and a human looks at it.
          reviews.push({ code: 'OVERLAPPING_LPU', source: `tb_itens_lpu_origem:${contractCode}:${cur.seq}`, excerpt: `${item}: ${cur.validFrom}..${resolvedTo} x ${next.validFrom}` });
          resolvedTo = closeBeforeNext;
        }
      }
      versions.push({ ...cur, resolvedTo });
    });
  }
  return { versions, reviews };
}

/** Price in force for the item on the service execution date, or null when the LPU has no coverage. */
export function priceAt(book: PriceBook, itemCode: string, executionDate: IsoDate): PriceVersion | null {
  const hits = book.versions.filter(
    (v) => v.itemCode === itemCode && v.validFrom <= executionDate && (v.resolvedTo === null || v.resolvedTo >= executionDate),
  );
  if (hits.length === 0) return null;
  return hits.sort((a, b) => (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : b.seq - a.seq))[0];
}

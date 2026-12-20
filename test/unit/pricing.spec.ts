import { buildPriceBook, priceAt, PriceRow } from '../../src/core/pricing/price-versions';

const r = (seq: number, item: string, cents: number, from: string | null, to: string | null = null): PriceRow => ({
  seq, itemCode: item, unitPriceCents: cents, validFrom: from, validTo: to, addendumOrigin: null,
});

describe('price versions', () => {
  it('retroactive readjustment: NULL end closes the day before the next version', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01'), r(2, 'A', 1200, '2025-03-01')]);
    expect(book.versions.find((v) => v.seq === 1)!.resolvedTo).toBe('2025-02-28');
    // service executed in March is priced by the readjusted version, regardless of invoice date
    expect(priceAt(book, 'A', '2025-03-15')!.unitPriceCents).toBe(1200);
    expect(priceAt(book, 'A', '2025-02-28')!.unitPriceCents).toBe(1000);
    expect(priceAt(book, 'A', '2025-03-01')!.unitPriceCents).toBe(1200);
  });
  it('last version stays open-ended', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01'), r(2, 'A', 1200, '2025-03-01')]);
    expect(priceAt(book, 'A', '2030-01-01')!.unitPriceCents).toBe(1200);
  });
  it('is independent of row order and of seq order', () => {
    const book = buildPriceBook('CT', [r(9, 'A', 1200, '2025-03-01'), r(2, 'A', 1000, '2025-01-01')]);
    expect(priceAt(book, 'A', '2025-02-01')!.unitPriceCents).toBe(1000);
  });
  it('does not mix items', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01'), r(2, 'B', 500, '2025-02-01')]);
    expect(priceAt(book, 'A', '2025-06-01')!.unitPriceCents).toBe(1000);
    expect(priceAt(book, 'B', '2025-01-15')).toBeNull();
  });
  it('returns null before the first version or for an unknown item', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01')]);
    expect(priceAt(book, 'A', '2024-12-31')).toBeNull();
    expect(priceAt(book, 'Z', '2025-06-01')).toBeNull();
  });
  it('respects an explicit end and leaves a gap', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01', '2025-01-31')]);
    expect(priceAt(book, 'A', '2025-02-01')).toBeNull();
  });
  it('explicit end overlapping the next version: later wins and goes to review', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01', '2025-06-30'), r(2, 'A', 1200, '2025-03-01')]);
    expect(book.reviews.map((x) => x.code)).toEqual(['OVERLAPPING_LPU']);
    expect(priceAt(book, 'A', '2025-04-01')!.unitPriceCents).toBe(1200);
  });
  it('row without start date is excluded and reviewed', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, null)]);
    expect(book.versions).toEqual([]);
    expect(book.reviews[0].code).toBe('LPU_WITHOUT_START');
  });
  it('same start date: higher seq wins', () => {
    const book = buildPriceBook('CT', [r(1, 'A', 1000, '2025-01-01'), r(2, 'A', 1100, '2025-01-01')]);
    expect(priceAt(book, 'A', '2025-01-10')!.unitPriceCents).toBe(1100);
  });
});

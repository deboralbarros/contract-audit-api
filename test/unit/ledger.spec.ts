import { buildLedger, checkOpeningBalance, findOverReversals, Movement, signedAmount } from '../../src/core/balance/ledger';

const m = (id: number, doc: string, type: 'INVOICE' | 'REVERSAL', date: string, cents: number): Movement => ({
  id, docNumber: doc, type, issueDate: date, absAmountCents: cents,
});

describe('signedAmount', () => {
  it('REVERSAL is stored positive and becomes negative', () => {
    expect(signedAmount('REVERSAL', 5000)).toBe(-5000);
    expect(signedAmount('INVOICE', 5000)).toBe(5000);
    expect(signedAmount('REVERSAL', -5000)).toBe(-5000);
  });
});

describe('ledger', () => {
  const ceiling = () => 100000;
  it('reversal gives balance back', () => {
    const l = buildLedger([m(1, 'D1', 'INVOICE', '2025-01-10', 60000), m(2, 'D1', 'REVERSAL', '2025-01-20', 20000)], ceiling);
    expect(l.map((e) => e.balanceCents)).toEqual([40000, 60000]);
  });
  it('flags overrun at the movement that crosses the ceiling', () => {
    const l = buildLedger([m(1, 'D1', 'INVOICE', '2025-01-10', 70000), m(2, 'D2', 'INVOICE', '2025-01-11', 40000)], ceiling);
    expect(l.map((e) => e.overrun)).toEqual([false, true]);
    expect(l[1].balanceCents).toBe(-10000);
  });
  it('balance exactly zero is not an overrun', () => {
    const l = buildLedger([m(1, 'D1', 'INVOICE', '2025-01-10', 100000)], ceiling);
    expect(l[0]).toMatchObject({ balanceCents: 0, overrun: false });
  });
  it('is independent of input order and same-day ties put INVOICE first', () => {
    const a = buildLedger([m(2, 'D1', 'REVERSAL', '2025-01-10', 100), m(1, 'D1', 'INVOICE', '2025-01-10', 500)], ceiling);
    expect(a.map((e) => e.movementId)).toEqual([1, 2]);
  });
  it('an addendum raises the ceiling only from its effect date', () => {
    const c = (d: string) => (d >= '2025-02-01' ? 200000 : 100000);
    const l = buildLedger([m(1, 'D1', 'INVOICE', '2025-01-10', 90000), m(2, 'D2', 'INVOICE', '2025-01-20', 20000), m(3, 'D3', 'INVOICE', '2025-02-05', 10000)], c);
    expect(l.map((e) => e.overrun)).toEqual([false, true, false]);
  });
  it('several entries under the same nr_doc_miro are separate movements', () => {
    const l = buildLedger([m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D1', 'INVOICE', '2025-01-10', 2000)], ceiling);
    expect(l[1].cumulativeConsumedCents).toBe(3000);
  });
});

describe('findOverReversals', () => {
  it('partial reversal is fine', () => {
    expect(findOverReversals([m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D1', 'REVERSAL', '2025-01-12', 400)])).toEqual([]);
  });
  it('reversing exactly the invoiced amount is fine', () => {
    expect(findOverReversals([m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D1', 'REVERSAL', '2025-01-12', 1000)])).toEqual([]);
  });
  it('reversal larger than the invoice is flagged', () => {
    const r = findOverReversals([m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D1', 'REVERSAL', '2025-01-12', 1500)]);
    expect(r).toEqual([{ docNumber: 'D1', movementId: 2, invoicedCents: 1000, reversedCents: 1500 }]);
  });
  it('sums several invoice entries and several reversals on the same document', () => {
    const base = [m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D1', 'INVOICE', '2025-01-10', 500), m(3, 'D1', 'REVERSAL', '2025-01-12', 800)];
    expect(findOverReversals(base)).toEqual([]);
    expect(findOverReversals([...base, m(4, 'D1', 'REVERSAL', '2025-01-13', 800)])).toHaveLength(1);
  });
  it('reversal without any invoice is flagged', () => {
    expect(findOverReversals([m(1, 'D9', 'REVERSAL', '2025-01-12', 100)])).toHaveLength(1);
  });
  it('documents are independent', () => {
    expect(findOverReversals([m(1, 'D1', 'INVOICE', '2025-01-10', 1000), m(2, 'D2', 'REVERSAL', '2025-01-12', 100)])).toHaveLength(1);
  });
});

describe('opening balance', () => {
  it('may equal the initial ceiling or the ceiling plus all addenda; anything else diverges', () => {
    expect(checkOpeningBalance(100000, [100000, 150000]).diverges).toBe(false);
    expect(checkOpeningBalance(150000, [100000, 150000]).diverges).toBe(false);
    expect(checkOpeningBalance(120000, [100000, 150000]).diverges).toBe(true);
    expect(checkOpeningBalance(null, [100000]).diverges).toBe(false);
  });
});

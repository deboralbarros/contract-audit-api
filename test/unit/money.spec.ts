import { formatBrl, multiplyCents, toCents } from '../../src/core/money/money';

describe('money in integer cents', () => {
  it('converts without float drift', () => {
    expect(toCents('1234.56')).toBe(123456);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents('10')).toBe(1000);
    expect(toCents('-5.5')).toBe(-550);
  });
  it('rejects garbage', () => {
    expect(() => toCents('1,5')).toThrow();
    expect(() => toCents('abc')).toThrow();
  });
  it('multiplies with half-up rounding', () => {
    expect(multiplyCents(1050, 3)).toBe(3150);
    expect(multiplyCents(333, 0.5)).toBe(167);
    expect(multiplyCents(100, 1.005)).toBe(101);
  });
  it('formats BRL', () => {
    expect(formatBrl(123456789)).toBe('R$ 1.234.567,89');
    expect(formatBrl(-50)).toBe('-R$ 0,50');
  });
});

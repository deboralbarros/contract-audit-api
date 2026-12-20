import { addDays, isValidIsoDate, isWithin, parseBrDate } from '../../src/core/dates/br-date';

describe('parseBrDate (strict DD/MM/YYYY)', () => {
  it('parses valid dates', () => {
    expect(parseBrDate('01/03/2025')).toBe('2025-03-01');
    expect(parseBrDate(' 29/02/2024 ')).toBe('2024-02-29');
    expect(parseBrDate('29/02/2000')).toBe('2000-02-29'); // divisible by 400 is leap
  });
  it.each(['31/02/2025', '29/02/2023', '00/01/2025', '15/13/2025', '1/1/2025', '2025-01-01', '31/04/2025', '29/02/1900', '', 'abc'])(
    'rejects %p',
    (raw) => expect(parseBrDate(raw)).toBeNull(),
  );
  it('returns null for null/undefined', () => {
    expect(parseBrDate(null)).toBeNull();
    expect(parseBrDate(undefined)).toBeNull();
  });
});

describe('iso helpers', () => {
  it('validates ISO', () => {
    expect(isValidIsoDate('2025-02-28')).toBe(true);
    expect(isValidIsoDate('2025-02-30')).toBe(false);
  });
  it('isWithin is inclusive and supports open bounds', () => {
    expect(isWithin('2025-01-10', '2025-01-10', '2025-01-10')).toBe(true);
    expect(isWithin('2025-01-09', '2025-01-10', null)).toBe(false);
    expect(isWithin('2030-01-01', '2025-01-10', null)).toBe(true);
  });
  it('addDays crosses month and year', () => {
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
  });
});

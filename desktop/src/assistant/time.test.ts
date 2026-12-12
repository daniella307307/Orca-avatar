// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { localIso, parseInstant, spokenTime } from './time';

describe('times the model reads and writes', () => {
  it('writes local time with its offset, which reads back as the same instant', () => {
    for (const ms of [Date.UTC(2026, 11, 11, 9, 0, 0), Date.UTC(2026, 5, 30, 23, 59, 59), Date.UTC(2027, 0, 1, 0, 0, 0)]) {
      const text = localIso(ms);
      expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
      expect(parseInstant(text)).toBe(ms);
    }
  });

  it('accepts RFC 3339 with Z or an offset, and nothing that leaves the zone open', () => {
    expect(parseInstant('2026-12-11T15:30:00Z')).toBe(Date.UTC(2026, 11, 11, 15, 30));
    expect(parseInstant('2026-12-11T15:30:00+02:00')).toBe(Date.UTC(2026, 11, 11, 13, 30));
    expect(parseInstant('2026-12-11T15:30+02:00')).toBe(Date.UTC(2026, 11, 11, 13, 30));
    expect(parseInstant('2026-12-11T15:30:00')).toBeNull();
    expect(parseInstant('2026-12-11')).toBeNull();
    expect(parseInstant('2026-13-45T99:00:00Z')).toBeNull();
    expect(parseInstant('3pm tomorrow')).toBeNull();
  });

  it('says the time in words for the context note', () => {
    expect(spokenTime(Date.UTC(2026, 11, 11, 12, 0))).toMatch(/^\w+day, \d{1,2} \w+ 2026, \d{2}:\d{2}$/);
  });
});

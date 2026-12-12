// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { LATE_AFTER_MS, MAX_TIMER_MS, nextDelay, parseNewReminder, reminderTitle, type ReminderRow } from './model';

const row = (dueAt: number): ReminderRow => ({ id: 'a', text: 't', dueAt, createdAt: 0, firedAt: null, state: 'pending' });

describe('nextDelay', () => {
  it('points at the soonest reminder, is never negative, and fits in a setTimeout', () => {
    expect(nextDelay([], 1000)).toBeNull();
    expect(nextDelay([row(5000), row(3000)], 1000)).toBe(2000);
    expect(nextDelay([row(500)], 1000)).toBe(0);
    // Larger values make setTimeout fire at once, so a far reminder re-arms instead.
    expect(nextDelay([row(1000 + 300 * 24 * 3600_000)], 1000)).toBe(MAX_TIMER_MS);
  });
});

describe('reminderTitle', () => {
  const formatDue = (dueAt: number) => `<${dueAt}>`;
  it('says Reminder on time, and Late reminder with its due time when late', () => {
    expect(reminderTitle({ reminder: row(10), late: false }, formatDue)).toBe('Reminder');
    expect(reminderTitle({ reminder: row(10), late: true }, formatDue)).toBe('Late reminder, due <10>');
    expect(LATE_AFTER_MS).toBe(60_000);
  });
});

describe('reminder text', () => {
  const text = (raw: string) => {
    const parsed = parseNewReminder({ text: raw, dueAt: 1000 }, 1000, 0);
    return parsed.ok ? parsed.value.text : parsed.error;
  };

  it('keeps emoji whole: ZWJ sequences, variation selectors and tag flags', () => {
    expect(text('\u{1F469}\u200D\u{1F4BB} standup')).toBe('\u{1F469}\u200D\u{1F4BB} standup');
    expect(text('\u2764\uFE0F mum')).toBe('\u2764\uFE0F mum');
    const scotland = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}';
    expect(text(`${scotland} match`)).toBe(`${scotland} match`);
  });

  it('puts it on one line and drops bidi overrides and isolates', () => {
    expect(text('  water\n\tthe\r\nplants\u2028now  ')).toBe('water the plants now');
    expect(text('pay \u202Eev\u202Cil and \u2066th\u2069is')).toBe('pay evil and this');
    expect(text('\u202E\n')).toBe('empty');
  });
});

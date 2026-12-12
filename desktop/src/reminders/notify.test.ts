// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Notifications shown on the desktop, as Electron would send them to the notification service. */
const shown: { title: string; body: string }[] = [];

vi.mock('electron', () => ({
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
  Notification: class {
    static isSupported = () => true;
    constructor(private readonly options: { title: string; body: string }) {}
    on() {
      return this;
    }
    show() {
      shown.push({ title: this.options.title, body: this.options.body });
    }
  },
}));

const { createReminderNotices } = await import('./notify');

const fired = { reminder: { id: 'a', text: 'Water the plants', dueAt: 0, createdAt: 0, firedAt: 0, state: 'fired' as const }, late: false };

afterEach(() => {
  shown.length = 0;
  vi.restoreAllMocks();
});

describe('a reminder whose time came', () => {
  it('still shows its notification when the inbox entry cannot be written', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const notify = createReminderNotices({
      iconPath: '/icon.png',
      announce: () => {
        throw new Error('database is locked');
      },
      snooze: () => undefined,
      done: () => undefined,
      open: () => undefined,
    });
    expect(() => notify(fired)).not.toThrow();
    expect(shown).toEqual([{ title: 'Reminder', body: 'Water the plants' }]);
    expect(error).toHaveBeenCalled();
  });

  it('shows the notification and records the inbox entry', () => {
    const announced: string[][] = [];
    const notify = createReminderNotices({
      iconPath: '/icon.png',
      announce: (title, body) => void announced.push([title, body]),
      snooze: () => undefined,
      done: () => undefined,
      open: () => undefined,
    });
    notify(fired);
    expect(shown).toEqual([{ title: 'Reminder', body: 'Water the plants' }]);
    expect(announced).toEqual([['Reminder', 'Water the plants']]);
  });
});

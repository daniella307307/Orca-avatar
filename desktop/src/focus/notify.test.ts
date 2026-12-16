// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FocusLine } from '../../../src/focus/model';

interface Shown {
  readonly title: string;
  readonly body: string;
  readonly actions: string[];
  press(index: number): void;
  click(): void;
}
const shown: Shown[] = [];

vi.mock('electron', () => ({
  nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
  Notification: class {
    static isSupported = () => true;
    private readonly listeners: Record<string, (...args: never[]) => void> = {};
    constructor(private readonly options: { title: string; body: string; actions: { text: string }[] }) {}
    on(event: string, listener: (...args: never[]) => void) {
      this.listeners[event] = listener;
      return this;
    }
    show() {
      const self = this;
      shown.push({
        title: this.options.title,
        body: this.options.body,
        actions: this.options.actions.map((a) => a.text),
        press: (index) => (self.listeners['action'] as (d: unknown, i: number) => void)({ actionIndex: index }, index),
        click: () => (self.listeners['click'] as () => void)(),
      });
    }
  },
}));

const { createFocusNotices } = await import('./notify');

const endLine: FocusLine = { id: 4, kind: 'end', text: 'Your time is up. Want to keep going, or take a break?', session: 1 };
const checkIn: FocusLine = { id: 5, kind: 'check-in', text: 'Just checking in.', session: 1 };

afterEach(() => {
  shown.length = 0;
});

function setup(companionShown: boolean) {
  const respond = vi.fn();
  const showCompanion = vi.fn();
  return { respond, showCompanion, notify: createFocusNotices({ iconPath: '/icon.png', companionShown: () => companionShown, respond, showCompanion }) };
}

describe('her line as a notification', () => {
  it('shows nothing while her companion is on screen, where the line already is', () => {
    setup(true).notify(checkIn);
    expect(shown).toEqual([]);
  });

  it('carries a check-in\'s three buttons, and each answers that line as it would on screen', () => {
    const { notify, respond } = setup(false);
    notify(checkIn);
    expect(shown).toMatchObject([{ title: 'Checking in', body: 'Just checking in.', actions: ['Take a break', 'Keep going', 'No more today'] }]);
    shown[0]!.press(0);
    shown[0]!.press(2);
    expect(respond.mock.calls).toEqual([
      [5, 'take-a-break', 'notice'],
      [5, 'no-more-today', 'notice'],
    ]);
  });

  it('carries the planned end\'s two buttons', () => {
    setup(false).notify(endLine);
    expect(shown[0]).toMatchObject({ title: 'Focus time is up', actions: ['Keep going', 'Take a break'] });
  });

  it('shows the companion when it is clicked', () => {
    const { notify, showCompanion } = setup(false);
    notify(endLine);
    shown[0]!.click();
    expect(showCompanion).toHaveBeenCalledOnce();
  });
});

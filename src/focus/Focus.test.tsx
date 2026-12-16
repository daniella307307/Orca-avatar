import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FocusLink, OrcaBridge } from '../platform/contract';
import { createReplica } from '../platform/replica';
import { CHECK_INS_KEY, DEFAULT_CHECK_INS, FOCUS_KEY, FOCUS_LINE_KEY, serializeCheckIns, type FocusLine as Line } from './model';

const MIN = 60_000;
const NOW = new Date(2026, 11, 14, 9, 10).getTime();

async function mount(entries: Record<string, string>, show: 'control' | 'line' | 'page') {
  const storage = createReplica({ revision: 0, entries }, () => undefined);
  const link = { start: vi.fn(async () => undefined), end: vi.fn(async () => undefined), respond: vi.fn(async () => undefined), setCheckIns: vi.fn(async () => undefined), snooze: vi.fn(async () => undefined) } satisfies FocusLink;
  vi.resetModules();
  vi.doMock('../platform/index', () => ({ platform: { kind: 'desktop', desktop: { storage } as unknown as OrcaBridge } }));
  const { FocusControl } = await import('./FocusControl');
  const { FocusLine } = await import('./FocusLine');
  const { default: FocusPage } = await import('./FocusPage');
  const settings = vi.fn();
  render(show === 'control' ? <FocusControl link={link} openSettings={settings} /> : show === 'line' ? <FocusLine link={link} tone="glass" /> : <FocusPage link={link} />);
  return { storage, link, settings };
}

const running = (minutes: number | null, startedAt = NOW) => ({ [FOCUS_KEY]: JSON.stringify({ state: 'on', startedAt, endsAt: minutes === null ? null : startedAt + minutes * MIN }) });

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../platform/index');
});

describe('the focus chip', () => {
  const opener = () => screen.getByRole('button', { name: 'Focus…' });
  const choices = () => screen.queryByRole('group', { name: 'Start focus' });

  it('starts a session from the four choices behind Focus…', async () => {
    const { link } = await mount({}, 'control');
    expect(choices()).toBeNull();
    fireEvent.click(opener());
    expect(opener().getAttribute('aria-expanded')).toBe('true');
    expect(within(choices()!).getAllByRole('button').map((b) => b.textContent)).toEqual(['25 minutes', '50 minutes', '90 minutes', 'Until I stop']);
    fireEvent.click(screen.getByRole('button', { name: '50 minutes' }));
    expect(link.start).toHaveBeenLastCalledWith(50);
    fireEvent.click(opener());
    fireEvent.click(screen.getByRole('button', { name: 'Until I stop' }));
    expect(link.start).toHaveBeenLastCalledWith(null);
  });

  it('starts nothing on the arrow keys, closed or open', async () => {
    const { link } = await mount({}, 'control');
    for (const key of ['ArrowDown', 'ArrowUp']) fireEvent.keyDown(opener(), { key });
    fireEvent.click(opener());
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) fireEvent.keyDown(screen.getByRole('button', { name: '25 minutes' }), { key });
    expect(link.start).not.toHaveBeenCalled();
  });

  it('closes the choices on Escape and gives the keyboard back to Focus…', async () => {
    await mount({}, 'control');
    fireEvent.click(opener());
    const first = screen.getByRole('button', { name: '25 minutes' });
    first.focus();
    const passedOn = fireEvent.keyDown(first, { key: 'Escape' });
    expect(passedOn, 'answered here, so her voice does not cancel too').toBe(false);
    expect(choices()).toBeNull();
    expect(document.activeElement).toBe(opener());
    expect(opener().getAttribute('aria-expanded')).toBe('false');
  });

  it('moves the keyboard to End focus once the chosen session runs, and back to Focus… once it ends', async () => {
    const { link, storage } = await mount({}, 'control');
    fireEvent.click(opener());
    screen.getByRole('button', { name: '25 minutes' }).focus();
    fireEvent.click(screen.getByRole('button', { name: '25 minutes' }));
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_KEY, value: running(25)[FOCUS_KEY]! }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'End focus' }));
    fireEvent.click(screen.getByRole('button', { name: 'End focus' }));
    expect(link.end).toHaveBeenCalledOnce();
    act(() => storage.applyRemote({ revision: 2, key: FOCUS_KEY, value: JSON.stringify({ state: 'off' }) }));
    expect(document.activeElement).toBe(opener());
  });

  it('shows the time left, then the time over, and ends the session', async () => {
    const { link } = await mount(running(25), 'control');
    expect(screen.getByText('Focus: 25 min left')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(40 * MIN));
    expect(screen.getByText('Focus: 15 min over')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End focus' }));
    expect(link.end).toHaveBeenCalledOnce();
  });

  it('is read out only when the time is up, not at every minute of the countdown', async () => {
    await mount(running(25), 'control');
    const heard = screen.getByRole('status');
    expect(heard.textContent).toBe('');
    act(() => void vi.advanceTimersByTime(10 * MIN));
    expect(screen.getByText('Focus: 15 min left')).toBeTruthy();
    expect(heard.textContent).toBe('');
    act(() => void vi.advanceTimersByTime(15 * MIN));
    expect(screen.getByRole('status')).toBe(heard);
    expect(heard.textContent).toBe('Focus time is up');
    act(() => void vi.advanceTimersByTime(10 * MIN));
    expect(screen.getByText('Focus: 10 min over')).toBeTruthy();
    expect(heard.textContent).toBe('Focus time is up');
  });

  it('follows main: a session ended elsewhere takes the clock away', async () => {
    const { storage } = await mount(running(25), 'control');
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_KEY, value: JSON.stringify({ state: 'off' }) }));
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('button', { name: 'Focus…' })).toBeTruthy();
  });

  it('follows main: a session started and ended elsewhere leaves Focus… closed', async () => {
    const { storage } = await mount({}, 'control');
    fireEvent.click(opener());
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_KEY, value: running(25)[FOCUS_KEY]! }));
    act(() => storage.applyRemote({ revision: 2, key: FOCUS_KEY, value: JSON.stringify({ state: 'off' }) }));
    expect(choices()).toBeNull();
    expect(opener().getAttribute('aria-expanded')).toBe('false');
  });

  it('leaves Escape to her voice while a session started elsewhere runs, though the choices were open', async () => {
    const { storage } = await mount({}, 'control');
    fireEvent.click(opener());
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_KEY, value: running(25)[FOCUS_KEY]! }));
    const passedOn = fireEvent.keyDown(screen.getByRole('button', { name: 'End focus' }), { key: 'Escape' });
    expect(passedOn, 'nothing of the chip is open, so her voice may cancel').toBe(true);
  });

  it('opens the settings', async () => {
    const { settings } = await mount({}, 'control');
    fireEvent.click(screen.getByRole('button', { name: 'Focus and check-in settings' }));
    expect(settings).toHaveBeenCalledOnce();
  });
});

describe('her line', () => {
  const end: Line = { id: 7, kind: 'end', text: 'Your time is up. Want to keep going, or take a break?', session: NOW };
  const checkIn: Line = { id: 8, kind: 'check-in', text: 'Just checking in.', session: NOW };
  const withLine = (line: Line) => ({ ...running(25), [FOCUS_LINE_KEY]: JSON.stringify(line) });

  it('is in the page before its words arrive, so a screen reader reads them out', async () => {
    const { storage } = await mount(running(25), 'line');
    const heard = screen.getByRole('status');
    expect(heard.textContent).toBe('');
    expect(screen.queryByTestId('focus-line')).toBeNull();
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_LINE_KEY, value: JSON.stringify(end) }));
    expect(screen.getByRole('status')).toBe(heard);
    expect(heard.textContent).toBe(end.text);
    expect(screen.getByTestId('focus-line')).toBeTruthy();
  });

  it('offers Keep going and Take a break at the planned end', async () => {
    const { link } = await mount(withLine(end), 'line');
    expect(screen.getByText(end.text)).toBeTruthy();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Keep going', 'Take a break']);
    fireEvent.click(screen.getByRole('button', { name: 'Take a break' }));
    expect(link.respond).toHaveBeenCalledWith(7, 'take-a-break');
  });

  it('offers three buttons for a check-in, and goes away once answered', async () => {
    const { link } = await mount(withLine(checkIn), 'line');
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Take a break', 'Keep going', 'No more today']);
    fireEvent.click(screen.getByRole('button', { name: 'No more today' }));
    expect(link.respond).toHaveBeenCalledWith(8, 'no-more-today');
    expect(screen.queryByTestId('focus-line')).toBeNull();
  });

  it('is not shown for a session that has ended or been replaced, or when there is none', async () => {
    const { storage } = await mount(withLine(checkIn), 'line');
    expect(screen.getByTestId('focus-line')).toBeTruthy();
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_KEY, value: JSON.stringify({ state: 'on', startedAt: NOW + 1, endsAt: null }) }));
    expect(screen.queryByTestId('focus-line')).toBeNull();
  });

  it('goes away in every window when main takes the line down', async () => {
    const { storage } = await mount(withLine(checkIn), 'line');
    act(() => storage.applyRemote({ revision: 1, key: FOCUS_LINE_KEY, value: 'null' }));
    expect(screen.queryByTestId('focus-line')).toBeNull();
  });
});

describe('the focus page', () => {
  it('starts and ends a session', async () => {
    const { link } = await mount({}, 'page');
    expect(screen.getByText('No session is running.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start 90 minutes' }));
    expect(link.start).toHaveBeenLastCalledWith(90);
    fireEvent.click(screen.getByRole('button', { name: 'Start until i stop' }));
    expect(link.start).toHaveBeenLastCalledWith(null);
  });

  it('shows a running session with End, and reads out only that the time is up', async () => {
    const { link } = await mount(running(50), 'page');
    expect(screen.getByText('Focus: 50 min left')).toBeTruthy();
    expect(screen.getByText('Focus: 50 min left').closest('[role="status"], [aria-live]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'End focus' }));
    expect(link.end).toHaveBeenCalledOnce();
  });

  it('says what ORCA keeps about sessions, and claims no less', async () => {
    await mount({}, 'page');
    const said = screen.getByRole('heading', { name: 'Gentle check-ins' }).closest('section')!.textContent!;
    expect(said).toMatch(/ORCA keeps no totals, streaks or history of your sessions\. The last 20 context events on the privacy page show when sessions started and ended, until you clear them\. Her notes about a running session, and the sessions she started or ended for you, stay with that conversation until it is deleted\./);
    expect(said).not.toMatch(/no record/);
  });

  it('shows the check-in defaults: on, twice a day, quiet 22:00 to 08:00', async () => {
    await mount({}, 'page');
    expect((screen.getByRole('switch', { name: 'Check-ins are on' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: /At most/ }).value).toBe('2');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Quiet hours from' }).value).toBe(String(22 * 60));
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'to' }).value).toBe(String(8 * 60));
  });

  it('changes the switch, the daily limit and quiet hours in 30-minute steps', async () => {
    const { link } = await mount({}, 'page');
    fireEvent.click(screen.getByRole('switch', { name: 'Check-ins are on' }));
    expect(link.setCheckIns).toHaveBeenLastCalledWith({ on: false });
    fireEvent.change(screen.getByRole('combobox', { name: /At most/ }), { target: { value: '3' } });
    expect(link.setCheckIns).toHaveBeenLastCalledWith({ perDay: 3 });
    const from = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Quiet hours from' });
    expect(from.options).toHaveLength(48);
    fireEvent.change(from, { target: { value: '1290' } });
    expect(link.setCheckIns).toHaveBeenLastCalledWith({ from: 1290 });
  });

  it('snoozes for an hour or until tomorrow morning, says until when, and resumes', async () => {
    const { link } = await mount({ [CHECK_INS_KEY]: serializeCheckIns({ ...DEFAULT_CHECK_INS, snoozedUntil: NOW + 60 * MIN }) }, 'page');
    const snooze = screen.getByRole('group', { name: 'Snooze check-ins' });
    expect(within(snooze).getByRole('status').textContent).toMatch(/^Snoozed until 10:10/);
    fireEvent.click(within(snooze).getByRole('button', { name: '1 hour' }));
    expect(link.snooze).toHaveBeenLastCalledWith('hour');
    fireEvent.click(within(snooze).getByRole('button', { name: 'Until tomorrow morning' }));
    expect(link.snooze).toHaveBeenLastCalledWith('tomorrow');
    fireEvent.click(within(snooze).getByRole('button', { name: 'Resume' }));
    expect(link.snooze).toHaveBeenLastCalledWith('resume');
  });

  it('says it could not read the check-in settings and turned check-ins off, until main has a value it can read', async () => {
    const { storage } = await mount({ [CHECK_INS_KEY]: '{' }, 'page');
    const said = 'ORCA could not read your check-in settings, so it turned check-ins off.';
    expect(screen.getByText(said)).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Check-ins are off' }) as HTMLInputElement).checked).toBe(false);
    act(() => storage.applyRemote({ revision: 1, key: CHECK_INS_KEY, value: serializeCheckIns({ ...DEFAULT_CHECK_INS, on: false }) }));
    expect(screen.queryByText(said)).toBeNull();
  });

  it('writes the snooze time as the reminders do, with no leading zero in a 12-hour clock', async () => {
    const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
    const sameDay = new Date(2026, 11, 14, 9, 40).getTime();
    const { storage } = await mount({ [CHECK_INS_KEY]: serializeCheckIns({ ...DEFAULT_CHECK_INS, snoozedUntil: sameDay }) }, 'page');
    const said = () => within(screen.getByRole('group', { name: 'Snooze check-ins' })).getByRole('status').textContent;
    expect(said()).toBe(`Snoozed until ${time.format(sameDay)}.`);
    const tomorrow = new Date(2026, 11, 15, 8).getTime();
    act(() => storage.applyRemote({ revision: 1, key: CHECK_INS_KEY, value: serializeCheckIns({ ...DEFAULT_CHECK_INS, snoozedUntil: tomorrow }) }));
    expect(said()).toMatch(new RegExp(`\\s${time.format(tomorrow)}\\.$`));
  });

  it('says check-ins are not snoozed, and offers no Resume, when they are not', async () => {
    await mount({}, 'page');
    const snooze = screen.getByRole('group', { name: 'Snooze check-ins' });
    expect(within(snooze).getByRole('status').textContent).toBe('Check-ins are not snoozed.');
    expect((within(snooze).getByRole('button', { name: 'Resume' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

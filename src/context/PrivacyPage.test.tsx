import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTEXT_LOG_KEY, MODE_KEY } from './model';
import { DEFAULT_PRIVACY, PRIVACY_KEY } from './privacy';
import type { ContextLink, OrcaBridge } from '../platform/contract';
import { createReplica } from '../platform/replica';

async function mount(entries: Record<string, string> = {}) {
  const storage = createReplica({ revision: 0, entries }, () => undefined);
  const link = {
    setMode: vi.fn(async () => ({ ok: true as const, state: { mode: null } })),
    set: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
    clearLog: vi.fn(async () => undefined),
  };
  vi.resetModules();
  vi.doMock('../platform/index', () => ({ platform: { kind: 'desktop', desktop: { storage, activity: { clearHistory: vi.fn() } } as unknown as OrcaBridge } }));
  const { default: PrivacyPage } = await import('./PrivacyPage');
  render(
    <MemoryRouter>
      <PrivacyPage link={link as unknown as ContextLink} />
    </MemoryRouter>,
  );
  await act(async () => undefined);
  return { storage, link };
}

afterEach(() => vi.doUnmock('../platform/index'));

describe('the privacy panel', () => {
  it('says what stays here, what goes to Claude and what is never read', async () => {
    await mount();
    expect(screen.getByText('Stays on this computer:')).toBeTruthy();
    const goes = screen.getByText(/Goes to Claude/).closest('li')!.textContent!;
    for (const kind of ['the local time and time zone', 'her name and yours', 'your mode as one word and when you chose it', 'whether you said each message aloud', 'whether memory is paused or mood guessing is off', 'your memories, listed when a conversation starts and again after an Undo, the end of a memory pause, a change to mood guessing or a restart of ORCA', 'ORCA’s instructions for her', 'whatever her tools read or change']) expect(goes).toContain(kind);
    expect(goes).toMatch(/Nothing else\.$/);
    const never = screen.getByText(/ORCA never reads/).closest('li')!.textContent!;
    for (const word of ['window titles', 'clipboard', 'screenshots']) expect(never).toContain(word);
  });

  it('offers modes on by default, and level 1 as unavailable with its reason', async () => {
    const { link } = await mount();
    const modes = screen.getByRole('switch', { name: 'Modes are on' }) as HTMLInputElement;
    expect(modes.checked).toBe(true);
    fireEvent.click(modes);
    expect(link.set).toHaveBeenCalledWith('modes', false);
    const level1 = screen.getByRole('switch', { name: 'Tell her the kind of app I am in', description: /needs a GNOME extension that you would review and install/ }) as HTMLInputElement;
    expect(level1.disabled).toBe(true);
    expect(level1.checked).toBe(false);
  });

  it('says when it could not read the stored settings and chose the most private ones', async () => {
    await mount({ [PRIVACY_KEY]: '{"modes":tru' });
    expect(screen.getByText('ORCA could not read your privacy settings, so it chose the most private ones.')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Modes are off' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('switch', { name: 'Recording is off' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('Context paused until you resume.')).toBeTruthy();
  });

  it('says nothing of the kind when the settings read well', async () => {
    await mount();
    expect(screen.queryByText(/could not read your privacy settings/)).toBeNull();
  });

  it('hides the mode control when modes are off', async () => {
    await mount({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, modes: false }) });
    expect(screen.queryByRole('combobox', { name: 'Mode' })).toBeNull();
    expect((screen.getByRole('switch', { name: 'Modes are off' }) as HTMLInputElement).checked).toBe(false);
  });

  it('says that a mode already sent stays in the current chat until a new one, whether modes are off or context is paused', async () => {
    await mount({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, modes: false }) });
    for (const said of screen.getAllByText(/from your next message she is told no mode/i)) expect(said.textContent).toMatch(/keep the mode (and the focus line )?they were sent with until you start a new chat/);
    expect(screen.getAllByText(/from your next message she is told no mode/i)).toHaveLength(2);
  });

  it('pauses context for each duration, and shows the end and a way back', async () => {
    const { link, storage } = await mount();
    const group = screen.getByRole('group', { name: 'Pause context' });
    fireEvent.click(within(group).getByRole('button', { name: 'Pause for 1 hour' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Pause until tomorrow morning' }));
    fireEvent.click(within(group).getByRole('button', { name: 'Pause until I resume' }));
    expect(link.pause.mock.calls).toEqual([['context', 'hour'], ['context', 'tomorrow'], ['context', 'until-resumed']]);
    act(() => storage.applyRemote({ revision: 1, key: PRIVACY_KEY, value: JSON.stringify({ contextPause: { until: 'resumed' } }) }));
    expect(screen.getByText('Context paused until you resume.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(link.resume).toHaveBeenCalledWith('context');
  });

  it('lists the context events, newest first, and clears them', async () => {
    const { link } = await mount({
      [MODE_KEY]: JSON.stringify({ mode: 'studying', since: 2 }),
      [CONTEXT_LOG_KEY]: JSON.stringify([
        { at: 1, level: 0, kind: 'mode', value: 'coding', source: 'tray' },
        { at: 2, level: 0, kind: 'mode', value: 'studying', source: 'tool' },
      ]),
    });
    const items = within(screen.getByRole('list', { name: 'Context events' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual([expect.stringContaining('Mode: Studying, from telling her'), expect.stringContaining('Mode: Coding, from the tray')]);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(link.clearLog).toHaveBeenCalled();
  });

  it('says the timeline and time per area stay 14 days, and that what milestones count from is kept beyond that', async () => {
    await mount();
    const activity = screen.getByText(/^The timeline of what you do inside ORCA/).textContent!;
    expect(activity).toMatch(/the timeline and the time you spend in each area stay on this computer for 14 days/);
    for (const kept of ['the days you used ORCA (the latest 366)', 'the areas you visited', 'what you tapped', 'how many dreams came true']) expect(activity).toContain(kept);
  });

  it('starts with activity recording off, turns it on, pauses it and turns it off', async () => {
    const { link, storage } = await mount();
    expect(screen.queryByRole('group', { name: 'Pause activity recording' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Recording is off' }));
    expect(link.set).toHaveBeenCalledWith('recording', true);
    act(() => storage.applyRemote({ revision: 1, key: PRIVACY_KEY, value: JSON.stringify({ ...DEFAULT_PRIVACY, recording: true }) }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Pause activity recording' })).getByRole('button', { name: 'Pause for 1 hour' }));
    expect(link.pause).toHaveBeenCalledWith('recording', 'hour');
    fireEvent.click(screen.getByRole('switch', { name: 'Recording is on' }));
    expect(link.set).toHaveBeenCalledWith('recording', false);
  });
});

describe('focus on the privacy panel', () => {
  it('says what is kept and sent about a focus session, and when she checks in, with a link to the settings', async () => {
    await mount();
    const stays = screen.getByText('Stays on this computer:').closest('li')!.textContent!;
    expect(stays).toMatch(/focus session you started/);
    expect(stays).toMatch(/ORCA keeps no totals, streaks or history of focus sessions\. The last 20 context events below show when sessions started and ended, until you clear them\./);
    expect(stays).toMatch(/Her notes about a running session, and the sessions she started or ended for you, stay with that conversation until it is deleted\./);
    expect(stays).not.toMatch(/no record/);
    expect(screen.getByText(/Goes to Claude/).closest('li')!.textContent).toMatch(/one line about a focus session you started, saying when it began, how long you set it for and how much time is left or over\./);
    const alone = screen.getByRole('heading', { name: 'What she does on her own' }).closest('section')!;
    expect(alone.textContent).toMatch(/Check-ins come only from a focus session you started/);
    expect(within(alone).getByRole('link', { name: 'Check-in settings' }).getAttribute('href')).toBe('/focus');
  });

  it('says pausing context leaves the focus line out of her next note, while earlier notes in the chat keep it', async () => {
    await mount();
    const pause = screen.getByRole('heading', { name: 'Pause context' }).closest('section')!.textContent!;
    expect(pause).toMatch(/from your next message she is told no mode and nothing about your focus session\. The session keeps running and showing\./);
    expect(pause).toMatch(/Messages already in your current chat keep the mode and the focus line they were sent with until you start a new chat\./);
  });

  it('names everything she says on her own, not only check-ins', async () => {
    await mount();
    const alone = screen.getByRole('heading', { name: 'What she does on her own' }).closest('section')!.textContent!;
    expect(alone).toMatch(/She says hello when ORCA starts, unless you turn off Greet me at startup in the tray, and again when you come back to ORCA after 30 minutes away\./);
    expect(alone).toMatch(/She tells you when a reminder or something new arrives in your inbox, and she reacts to what you do inside ORCA\./);
    expect(alone).toMatch(/at most three times a day \(twice by default\), never in quiet hours/);
    expect(alone).not.toMatch(/Almost nothing|speaks up by herself only/);
  });

  it('lists a focus start and end in the context events, with where they came from', async () => {
    await mount({
      [CONTEXT_LOG_KEY]: JSON.stringify([
        { at: Date.now() - 60_000, level: 0, kind: 'focus', value: 'start', source: 'tray' },
        { at: Date.now(), level: 0, kind: 'focus', value: 'end', source: 'notice' },
      ]),
    });
    const items = within(screen.getByRole('list', { name: 'Context events' })).getAllByRole('listitem');
    expect(items[0]!.textContent).toMatch(/Focus ended, from a notification/);
    expect(items[1]!.textContent).toMatch(/Focus started, from the tray/);
  });

  it('keeps two identical events from the same millisecond as two entries, each with a key of its own', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const twin = { at: Date.now(), level: 0, kind: 'focus', value: 'start', source: 'tray' };
    const { storage } = await mount({ [CONTEXT_LOG_KEY]: JSON.stringify([twin, twin]) });
    act(() => storage.applyRemote({ revision: 1, key: CONTEXT_LOG_KEY, value: JSON.stringify([twin, twin, { ...twin, value: 'end' }]) }));
    const items = within(screen.getByRole('list', { name: 'Context events' })).getAllByRole('listitem');
    expect(items.map((i) => /Focus (started|ended)/.exec(i.textContent!)?.[0])).toEqual(['Focus ended', 'Focus started', 'Focus started']);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key/);
    errors.mockRestore();
  });
});

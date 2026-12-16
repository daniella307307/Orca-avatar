import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTEXT_LOG_KEY, MODE_KEY } from './model';
import { EXTENSIONS_KEY } from './extensions';
import { DEFAULT_PRIVACY, PRIVACY_KEY } from './privacy';
import type { ContextLink, OrcaBridge, VoiceLink } from '../platform/contract';
import { fakeVoice, status as voiceStatus } from '../voice/testing';
import { createReplica } from '../platform/replica';

async function mount(entries: Record<string, string> = {}, voice?: VoiceLink) {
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
      <PrivacyPage link={link as unknown as ContextLink} voice={voice} />
    </MemoryRouter>,
  );
  await act(async () => undefined);
  return { storage, link };
}

afterEach(() => vi.doUnmock('../platform/index'));

describe('the privacy panel’s voice card', () => {
  const card = () => screen.getByRole('heading', { name: 'Voice and the microphone' }).closest('section, div')!.parentElement!;

  it('says what the microphone hears in each mode, and what is kept', async () => {
    await mount({}, fakeVoice().link);
    const text = card().textContent!;
    expect(text).toMatch(/closed except while she is listening after you press her button/);
    expect(text).toMatch(/The sound is never saved or uploaded/);
    expect(text).toMatch(/If you let yourself interrupt her:.*only whether someone is speaking\. The last moment, under a second, is held in memory and nowhere else/);
    expect(text).toMatch(/and for the few seconds of a Test microphone you press/);
    expect(text).toMatch(/If you turn on “Hey Orca”:.*even though you pressed nothing.*hears the phrase and nothing else.*records, turns into text and sends nothing/);
    expect(text).toMatch(/microphone indicator stays on the whole time/);
    expect(text).toMatch(/Her window holds the microphone/);
  });

  it('shows the amber banner while the microphone is open for the wake word, with pause and turn-off controls', async () => {
    const voice = fakeVoice(voiceStatus({ microphone: 'wake-word', wake: { ...voiceStatus().wake, on: true } }));
    await mount({}, voice.link);
    expect(screen.getByTestId('microphone-open').textContent).toContain('Microphone open, waiting for “Hey Orca”');
    fireEvent.click(screen.getByRole('button', { name: 'Pause wake word until I resume' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn off wake word' }));
    expect(voice.calls).toEqual(['pause wake true', 'wake false']);
    act(() => voice.change(voiceStatus({ wake: { ...voiceStatus().wake, on: true, paused: true } })));
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume wake word' }));
    expect(voice.calls.at(-1)).toBe('pause wake false');
  });

  it('says beside its controls when a pause, a resume or a switch could not be saved, until it is saved', async () => {
    const on = { ...voiceStatus().wake, on: true };
    const voice = fakeVoice(voiceStatus({ wake: { ...on, paused: true }, unsaved: { interrupt: false, wake: false, wakePaused: true } }));
    await mount({}, voice.link);
    expect(within(card()).getByText('ORCA could not save the pause, so it lasts only until ORCA quits. After a restart the wake word is no longer paused.')).toBeTruthy();
    act(() => voice.change(voiceStatus({ wake: on, unsaved: { interrupt: false, wake: false, wakePaused: true } })));
    expect(within(card()).getByText('ORCA could not save the resume, so it lasts only until ORCA quits. After a restart the wake word is paused again.')).toBeTruthy();
    act(() => voice.change(voiceStatus({ unsaved: { interrupt: true, wake: true, wakePaused: false } })));
    expect(screen.queryByRole('button', { name: /wake word/ })).toBeNull();
    expect(within(card()).getByText('ORCA could not save turning the wake word off, so it is off only until ORCA quits. After a restart it is on again.')).toBeTruthy();
    expect(within(card()).getByText('ORCA could not save turning interrupting off, so it is off only until ORCA quits. After a restart it is on again.')).toBeTruthy();
    act(() => voice.change(voiceStatus()));
    expect(within(card()).queryByText(/ORCA could not save/)).toBeNull();
  });

  it('shows no banner and no wake word controls while the wake word is off and the microphone closed', async () => {
    await mount({}, fakeVoice().link);
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    expect(screen.queryByRole('button', { name: /wake word/ })).toBeNull();
  });

  it('says that Pause context pauses the wake word', async () => {
    await mount({}, fakeVoice().link);
    expect(screen.getByText(/It also pauses the “Hey Orca” wake word/)).toBeTruthy();
  });

  it('has no voice card without a voice link', async () => {
    await mount();
    expect(screen.queryByRole('heading', { name: 'Voice and the microphone' })).toBeNull();
  });
});

describe('the privacy panel', () => {
  it('says what stays here, what goes to Claude and what is never read', async () => {
    await mount();
    expect(screen.getByText('Stays on this computer:')).toBeTruthy();
    const goes = screen.getByText(/Goes to Claude/).closest('li')!.textContent!;
    for (const kind of ['the local time and time zone', 'her name and yours', 'your mode as one word and when you chose it', 'the kind of app in front of you as one word (only if you turned that on)', 'text you chose to send from VS Code and its language (only when you press Send)', 'whether you said each message aloud', 'whether memory is paused or mood guessing is off', 'your memories, listed when a conversation starts and again after an Undo, the end of a memory pause, a change to mood guessing or a restart of ORCA', 'ORCA’s instructions for her', 'whatever her tools read or change']) expect(goes).toContain(kind);
    expect(goes).toMatch(/Nothing else\.$/);
    const never = screen.getByText(/ORCA never reads/).closest('li')!.textContent!;
    for (const word of ['window titles', 'clipboard', 'screenshots']) expect(never).toContain(word);
  });

  it('says that with OpenRouter chosen the same content goes to OpenRouter and the model’s company, under their policies and limits', async () => {
    await mount();
    expect(screen.getByText(/Goes to Claude, or to OpenRouter if you chose it, when you send her a message/)).toBeTruthy();
    const which = screen.getByText('Claude or OpenRouter:').closest('li')!.textContent!;
    expect(which).toMatch(/Anthropic’s Claude answers by default/);
    expect(which).toMatch(/all of the above goes instead to OpenRouter and to the company that runs the free model you picked/);
    expect(which).toMatch(/depends on that company and on your OpenRouter privacy settings \(openrouter\.ai\/settings\/privacy\)/);
    expect(which).toMatch(/daily limits/);
  });

  it('offers modes on by default', async () => {
    const { link } = await mount();
    const modes = screen.getByRole('switch', { name: 'Modes are on' }) as HTMLInputElement;
    expect(modes.checked).toBe(true);
    fireEvent.click(modes);
    expect(link.set).toHaveBeenCalledWith('modes', false);
  });

  describe('level 1', () => {
    const level1 = () => screen.getByRole('switch', { name: 'Tell her the kind of app I am in' }) as HTMLInputElement;

    it('starts off, says what it learns, never reads and sends, and where the source is, and asks main to turn it on', async () => {
      const { link } = await mount();
      expect(level1().checked).toBe(false);
      expect(level1().disabled).toBe(false);
      const card = level1().closest('section, div')!.parentElement!.textContent!;
      expect(card).toMatch(/one word/);
      expect(card).toMatch(/app’s id and its list of categories/);
      expect(card).toMatch(/never reads:.*window titles.*clipboard/);
      expect(card).toMatch(/one line of her note with each message you send/);
      expect(card).toMatch(/saved with the conversation and deleted with it/);
      expect(card).toMatch(/words already in your current chat’s notes still go with each later message until you start a new chat/);
      expect(card).not.toMatch(/not stored/);
      expect(card).toContain('extensions/gnome-shell/orca-app-category@orca.app');
      expect(card).toMatch(/any program you run outside a sandbox can ask it for the same word, whether or not ORCA is running/);
      expect(card).toMatch(/turn the extension off in GNOME’s Extensions app/);
      expect(screen.queryByText(/The extension is/)).toBeNull();
      fireEvent.click(level1());
      expect(link.set).toHaveBeenCalledWith('appCategory', true);
    });

    it.each([
      ['running', 'The extension is running.'],
      ['missing', /The extension is not running\. ORCA cannot find it/],
      ['off', 'Looking for the extension…'],
    ] as const)('while on, shows the extension as %s', async (state, said) => {
      await mount({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, appCategory: true }), [EXTENSIONS_KEY]: JSON.stringify({ appCategory: state }) });
      expect(level1().checked).toBe(true);
      expect(screen.getByText(said)).toBeTruthy();
    });

    it('says ORCA is not asking while context is paused', async () => {
      await mount({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, appCategory: true, contextPause: { until: 'resumed' } }), [EXTENSIONS_KEY]: JSON.stringify({ appCategory: 'off' }) });
      expect(screen.getByText('Context is paused, so ORCA is not asking the extension.')).toBeTruthy();
    });
  });

  describe('level 2', () => {
    const level2 = () => screen.getByRole('switch', { name: 'Let VS Code send me text' }) as HTMLInputElement;
    const on = (status: string, extra: object = {}) => ({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, vscode: true, ...extra }), [EXTENSIONS_KEY]: JSON.stringify({ vscode: status }) });

    it('starts off, says what is accepted, from where, and that nothing goes on until Send, and asks main to turn it on', async () => {
      const { link } = await mount();
      expect(level2().checked).toBe(false);
      const card = level2().closest('div')!.textContent!;
      expect(card).toMatch(/up to 20,000 characters.*nothing else: no file name, path, folder/);
      expect(card).toMatch(/private socket that only your user/);
      expect(card).toMatch(/Nothing is sent until you press Send/);
      expect(card).toContain('extensions/vscode');
      expect(screen.queryByText(/Listening for VS Code/)).toBeNull();
      fireEvent.click(level2());
      expect(link.set).toHaveBeenCalledWith('vscode', true);
    });

    it.each([
      ['listening', 'Listening for VS Code.'],
      ['failed', 'ORCA could not open its socket, so VS Code cannot reach it.'],
      ['off', 'Opening the socket…'],
    ])('while on, shows the socket as %s', async (state, said) => {
      await mount(on(state));
      expect(level2().checked).toBe(true);
      expect(screen.getByText(said)).toBeTruthy();
    });

    it('says ORCA is refusing text while context is paused', async () => {
      await mount(on('listening', { contextPause: { until: 'resumed' } }));
      expect(screen.getByText('Context is paused, so ORCA is refusing text from VS Code.')).toBeTruthy();
    });

    it('lists a share in the log by its line count', async () => {
      await mount({ [CONTEXT_LOG_KEY]: JSON.stringify([{ at: 1, level: 2, kind: 'share', value: 12, source: 'vscode' }]) });
      expect(within(screen.getByRole('list', { name: 'Context events' })).getByText(/Shared from VS Code: 12 lines/)).toBeTruthy();
    });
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
    for (const said of screen.getAllByText(/from your next message she is told no mode/i)) expect(said.textContent).toMatch(/keep the mode(, the kind of app and the focus line)? they were sent with until you start a new chat/);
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

  it('says pausing context leaves the mode, the kind of app and the focus line out of her next note and refuses VS Code text, while earlier notes in the chat keep them', async () => {
    await mount();
    const pause = screen.getByRole('heading', { name: 'Pause context' }).closest('section')!.textContent!;
    expect(pause).toMatch(/from your next message she is told no mode, no kind of app and nothing about your focus session\. ORCA also refuses text from VS Code and drops any that is waiting\. The session keeps running and showing\./);
    expect(pause).toMatch(/Messages already in your current chat keep the mode, the kind of app and the focus line they were sent with until you start a new chat\./);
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

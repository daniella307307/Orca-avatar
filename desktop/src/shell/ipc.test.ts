// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Reminders } from '../reminders/scheduler';
import type { StateHub } from '../state/hub';
import type { IpcDeps } from './ipc';
import type { Keybinding } from './keybinding';

/** `ipcMain.on` listeners by channel: the test plays the part of a page sending to main. */
const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();

vi.mock('electron', () => ({
  app: { getName: () => 'ORCA', getVersion: () => '0.0.0', isPackaged: false },
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: { handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) => void handlers.set(channel, handler), on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void listeners.set(channel, listener) },
}));

const { registerIpc } = await import('./ipc');

const sender = { id: 7, once: () => undefined, isDestroyed: () => false, send: () => undefined };
/** What our own page's call returns, as `sendSync` would see it. */
function fromPage(channel: string, ...args: unknown[]): unknown {
  const event = { senderFrame: { url: 'app://orca/' }, sender, returnValue: undefined as unknown };
  listeners.get(channel)?.(event, ...args);
  return event.returnValue;
}

function register(hub: Partial<StateHub>, rest: Partial<IpcDeps> = {}) {
  registerIpc({
    hub: hub as StateHub,
    reminders: {} as Reminders,
    keybinding: {} as Keybinding,
    assistant: {} as IpcDeps['assistant'],
    companion: {} as IpcDeps['companion'],
    voice: {} as IpcDeps['voice'],
    context: {} as IpcDeps['context'],
    focus: {} as IpcDeps['focus'],
    memory: {} as IpcDeps['memory'],
    share: {} as IpcDeps['share'],
    openWorld: () => undefined,
    startupGreeting: () => false,
    ...rest,
  });
}

const invokeFrom = async (channel: string, sender_: unknown, url: string, ...args: unknown[]) => handlers.get(channel)!({ senderFrame: { url }, sender: sender_ }, ...args);

afterEach(() => {
  listeners.clear();
  handlers.clear();
  vi.restoreAllMocks();
});

describe('main’s side of the shared values', () => {
  it('answers a snapshot it could not take with null, never with empty values a window would save over the real ones', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    register({
      connect: () => {
        throw new Error('disk I/O error');
      },
    });
    expect(fromPage('orca:state-snapshot')).toBeNull();
  });

  it('a handler that throws on a page’s message is logged, not thrown into Electron', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    register({
      activity: () => {
        throw new Error('database is locked');
      },
    });
    expect(() => fromPage('orca:activity', { event: { type: 'task.completed' } })).not.toThrow();
    expect(error).toHaveBeenCalled();
  });
});

describe('chat, as the pages may reach it', () => {
  it('tells main which window a message was typed in, so a message she cannot keep goes back to that window', async () => {
    const her = { id: 1 };
    const world = { id: 2 };
    const sent: unknown[] = [];
    const assistant = { send: (text: unknown, mode: unknown) => (sent.push([text, mode]), { ok: true }) } as unknown as IpcDeps['assistant'];
    register({}, { assistant, companion: { owns: (s: unknown) => s === her } as unknown as IpcDeps['companion'] });
    await invokeFrom('orca:chat-send', her, 'app://orca/', 'Hi');
    await invokeFrom('orca:chat-send', world, 'app://orca/', 'Hello');
    expect(sent).toEqual([
      ['Hi', { spoken: false, from: 'companion' }],
      ['Hello', { spoken: false, from: 'world' }],
    ]);
  });
});

describe('text from VS Code, as the pages may reach it', () => {
  const page = { id: 1 };
  const calls: string[] = [];
  const assistant = {
    send: (text: unknown) => (calls.push(`send ${String(text)}`), { ok: true }),
    sendWithShare: (text: unknown, _mode: unknown, id: unknown) => (calls.push(`send ${String(text)} with ${String(id)}`), { ok: true }),
  } as unknown as IpcDeps['assistant'];
  const share = { pending: () => ({ id: 5 }), discard: (id: unknown) => void calls.push(`discard ${String(id)}`) } as unknown as IpcDeps['share'];

  it('sends a share only with the id the page names, and a plain message otherwise', async () => {
    calls.length = 0;
    register({}, { assistant, share, companion: { owns: () => true } as unknown as IpcDeps['companion'] });
    await invokeFrom('orca:chat-send', page, 'app://orca/', 'Hi');
    await invokeFrom('orca:chat-send', page, 'app://orca/', 'Hi', 5);
    await invokeFrom('orca:chat-send', page, 'app://orca/', 'Hi', null);
    expect(calls).toEqual(['send Hi', 'send Hi with 5', 'send Hi with null']);
  });

  it('discards only by a whole-number id, and shows the waiting share to a trusted page only', async () => {
    calls.length = 0;
    register({}, { share });
    await invokeFrom('orca:share-discard', page, 'app://orca/', 5);
    await invokeFrom('orca:share-discard', page, 'app://orca/', '5');
    await invokeFrom('orca:share-discard', page, 'app://orca/', 5.5);
    expect(calls).toEqual(['discard 5']);
    expect(await invokeFrom('orca:share-get', page, 'app://orca/')).toEqual({ id: 5 });
    await expect(invokeFrom('orca:share-get', page, 'https://evil.example/')).rejects.toThrow(/untrusted/);
  });
});

describe('voice, as the pages may reach it', () => {
  const her = { id: 1 };
  const world = { id: 2 };
  const calls: string[] = [];
  const voice = {
    status: () => ({ enabled: false }),
    setEnabled: (on: boolean) => void calls.push(`enabled ${on}`),
    setRate: (rate: unknown) => void calls.push(`rate ${String(rate)}`),
    download: async () => void calls.push('download'),
    cancelDownload: () => void calls.push('cancel download'),
    listen: (from: unknown) => void calls.push(`listen from ${String(from)}`),
    finish: () => void calls.push('finish'),
    cancel: () => void calls.push('cancel'),
    microphoneFailed: () => void calls.push('microphone failed'),
    audio: (frame: unknown) => void calls.push(`audio ${String(frame)}`),
    played: (u: unknown) => void calls.push(`played ${String(u)}`),
    setInterrupt: (on: boolean) => void calls.push(`interrupt ${on}`),
    setWake: (on: boolean) => void calls.push(`wake ${on}`),
    pauseWake: (paused: boolean) => void calls.push(`pause wake ${paused}`),
    downloadWake: async () => void calls.push('download wake'),
    chooseInput: (device: unknown) => void calls.push(`input ${JSON.stringify(device)}`),
    test: () => void calls.push('test'),
    devices: (list: unknown) => void calls.push(`devices ${JSON.stringify(list)}`),
    level: (level: unknown) => void calls.push(`level ${String(level)}`),
  } as unknown as IpcDeps['voice'];
  const opened: string[] = [];
  const companion = { owns: (s: unknown) => s === her, setExpanded: () => undefined, setShown: (shown: boolean) => void calls.push(`companion ${shown ? 'shown' : 'hidden'}`) } as unknown as IpcDeps['companion'];
  const APP = 'app://orca/';

  afterEach(() => {
    calls.length = 0;
    opened.length = 0;
  });
  const setup = () => register({}, { voice, companion, openWorld: (route) => void opened.push(route) });

  it('lets any page of ours start, finish and cancel listening, tells voice whose microphone it was, and shows her first when it is not hers', async () => {
    setup();
    await invokeFrom('orca:voice-listen', her, APP);
    expect(calls.splice(0), 'listen from her').toEqual(['listen from companion']);
    await invokeFrom('orca:voice-listen', world, APP);
    expect(calls.splice(0), 'listen from the world').toEqual(['companion shown', 'listen from world']);
    for (const [channel, call] of [['orca:voice-finish', 'finish'], ['orca:voice-cancel', 'cancel']] as const) {
      for (const page of [her, world]) {
        await invokeFrom(channel, page, APP);
        expect(calls.splice(0), `${channel} from ${page === her ? 'her' : 'the world'}`).toEqual([call]);
      }
    }
  });

  it('leaves microphone failures to her page, the only one that holds the microphone', async () => {
    setup();
    await invokeFrom('orca:voice-microphone-failed', world, APP);
    expect(calls).toEqual([]);
    await invokeFrom('orca:voice-microphone-failed', her, APP);
    expect(calls).toEqual(['microphone failed']);
  });

  it('takes setup and settings from any page of ours: on or off, the download and the rate', async () => {
    setup();
    await invokeFrom('orca:voice-set-enabled', world, APP, true);
    await invokeFrom('orca:voice-set-rate', world, APP, 1.2);
    await invokeFrom('orca:voice-download', world, APP);
    await invokeFrom('orca:voice-cancel-download', world, APP);
    expect(calls).toEqual(['enabled true', 'rate 1.2', 'download', 'cancel download']);
    expect(await invokeFrom('orca:voice-status', world, APP)).toEqual({ enabled: false });
  });

  it('turns voice on only for a real true or false', async () => {
    setup();
    for (const odd of ['true', 1, null, undefined, {}]) await invokeFrom('orca:voice-set-enabled', world, APP, odd);
    expect(calls).toEqual([]);
  });

  it('hears microphone frames and playback reports from her page only', () => {
    setup();
    const send = (channel: string, from: unknown, payload: unknown) => listeners.get(channel)!({ senderFrame: { url: APP }, sender: from }, payload);
    send('orca:voice-audio', world, new Float32Array(1));
    send('orca:voice-played', world, 3);
    expect(calls).toEqual([]);
    send('orca:voice-audio', her, 'frame');
    send('orca:voice-played', her, 3);
    expect(calls).toEqual(['audio frame', 'played 3']);
  });

  it('takes the new switches, the keyword download, the device choice and the test from any page of ours, and a switch only for a real true or false', async () => {
    setup();
    await invokeFrom('orca:voice-set-interrupt', world, APP, true);
    await invokeFrom('orca:voice-set-wake', world, APP, true);
    await invokeFrom('orca:voice-pause-wake', world, APP, true);
    await invokeFrom('orca:voice-download-wake', world, APP);
    await invokeFrom('orca:voice-cancel-wake-download', world, APP);
    await invokeFrom('orca:voice-choose-input', world, APP, { id: 'a', label: 'Mic' });
    await invokeFrom('orca:voice-test', world, APP);
    expect(calls.splice(0)).toEqual(['interrupt true', 'wake true', 'pause wake true', 'download wake', 'cancel download', 'input {"id":"a","label":"Mic"}', 'test']);
    for (const channel of ['orca:voice-set-interrupt', 'orca:voice-set-wake', 'orca:voice-pause-wake']) for (const odd of ['true', 1, null, undefined, {}]) await invokeFrom(channel, world, APP, odd);
    expect(calls).toEqual([]);
  });

  it('hears the device list and the level from her page only', () => {
    setup();
    const send = (channel: string, from: unknown, payload: unknown) => listeners.get(channel)!({ senderFrame: { url: APP }, sender: from }, payload);
    send('orca:voice-devices', world, [{ id: 'a', label: 'x' }]);
    send('orca:voice-level', world, 0.5);
    expect(calls).toEqual([]);
    send('orca:voice-devices', her, [{ id: 'a', label: 'x' }]);
    send('orca:voice-level', her, 0.5);
    expect(calls).toEqual(['devices [{"id":"a","label":"x"}]', 'level 0.5']);
  });

  it('refuses every voice call from a page that is not ours', async () => {
    setup();
    await expect(invokeFrom('orca:voice-set-enabled', her, 'https://example.com/', true)).rejects.toThrow(/untrusted frame/);
    await expect(invokeFrom('orca:voice-listen', her, 'app://elsewhere/')).rejects.toThrow(/untrusted frame/);
    listeners.get('orca:voice-audio')!({ senderFrame: { url: 'https://example.com/' }, sender: her }, new Float32Array(1));
    expect(calls).toEqual([]);
  });

  it('opens one of the world’s pages for her page, and nothing else for nobody else', async () => {
    setup();
    await invokeFrom('orca:companion-open-world', her, APP, '/voice');
    await invokeFrom('orca:companion-open-world', her, APP, '/etc/passwd');
    await invokeFrom('orca:companion-open-world', her, APP, { toString: () => '/voice' });
    await invokeFrom('orca:companion-open-world', world, APP, '/voice');
    expect(opened).toEqual(['/voice']);
  });
});

describe('focus, as the pages may reach it', () => {
  const her = { id: 1 };
  const world = { id: 2 };
  const APP = 'app://orca/';
  const calls: unknown[][] = [];
  const focus = {
    start: (...args: unknown[]) => void calls.push(['start', ...args]),
    end: (...args: unknown[]) => void calls.push(['end', ...args]),
    respond: (...args: unknown[]) => void calls.push(['respond', ...args]),
    setCheckIns: (...args: unknown[]) => void calls.push(['setCheckIns', ...args]),
    snooze: (...args: unknown[]) => void calls.push(['snooze', ...args]),
  } as unknown as IpcDeps['focus'];
  const setup = () => register({}, { focus, companion: { owns: (s: unknown) => s === her } as unknown as IpcDeps['companion'] });
  afterEach(() => void (calls.length = 0));

  it('starts a session from the window that asked, named by main', async () => {
    setup();
    await invokeFrom('orca:focus-start', her, APP, 25);
    await invokeFrom('orca:focus-start', world, APP, null);
    await invokeFrom('orca:focus-end', world, APP);
    expect(calls).toEqual([['start', 25, 'companion'], ['start', null, 'world'], ['end', 'world']]);
  });

  it('starts nothing for a length that is not 5 to 180 whole minutes, so a crafted call cannot start a session of years', async () => {
    setup();
    for (const odd of [0, 4, 181, 525_600, 25.5, -25, Number.NaN, Infinity, '25', undefined, {}, [25]]) await invokeFrom('orca:focus-start', world, APP, odd);
    expect(calls).toEqual([]);
  });

  it('passes only offered check-in settings and snooze choices', async () => {
    setup();
    await invokeFrom('orca:focus-set-check-ins', world, APP, { perDay: 1000, on: false, from: 45, to: 90, snoozedUntil: Infinity, extra: 1 });
    await invokeFrom('orca:focus-snooze', world, APP, 'forever');
    await invokeFrom('orca:focus-snooze', world, APP, 'tomorrow');
    await invokeFrom('orca:focus-respond', world, APP, 3.5, 'keep-going');
    await invokeFrom('orca:focus-respond', world, APP, 3, 'give-up');
    await invokeFrom('orca:focus-respond', world, APP, 3, 'snooze');
    await invokeFrom('orca:focus-respond', world, APP, 3, 'no-more-today');
    expect(calls).toEqual([['setCheckIns', { on: false, to: 90 }], ['snooze', 'tomorrow'], ['respond', 3, 'no-more-today', 'world']]);
  });

  it('refuses every focus call from a page that is not ours', async () => {
    setup();
    await expect(invokeFrom('orca:focus-start', world, 'https://example.com/', 25)).rejects.toThrow(/untrusted frame/);
    await expect(invokeFrom('orca:focus-end', world, 'app://elsewhere/')).rejects.toThrow(/untrusted frame/);
    await expect(invokeFrom('orca:focus-set-check-ins', world, 'https://example.com/', { on: false })).rejects.toThrow(/untrusted frame/);
    expect(calls).toEqual([]);
  });
});

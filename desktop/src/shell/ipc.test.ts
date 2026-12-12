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
    listen: () => void calls.push('listen'),
    finish: () => void calls.push('finish'),
    cancel: () => void calls.push('cancel'),
    microphoneFailed: () => void calls.push('microphone failed'),
    audio: (frame: unknown) => void calls.push(`audio ${String(frame)}`),
    played: (u: unknown) => void calls.push(`played ${String(u)}`),
  } as unknown as IpcDeps['voice'];
  const opened: string[] = [];
  const companion = { owns: (s: unknown) => s === her, setExpanded: () => undefined } as unknown as IpcDeps['companion'];
  const APP = 'app://orca/';

  afterEach(() => {
    calls.length = 0;
    opened.length = 0;
  });
  const setup = () => register({}, { voice, companion, openWorld: (route) => void opened.push(route) });

  it('lets the companion drive the microphone and nothing else', async () => {
    setup();
    for (const [channel, call] of [['orca:voice-listen', 'listen'], ['orca:voice-finish', 'finish'], ['orca:voice-cancel', 'cancel'], ['orca:voice-microphone-failed', 'microphone failed']] as const) {
      await invokeFrom(channel, world, APP);
      expect(calls, `${channel} from the world`).toEqual([]);
      await invokeFrom(channel, her, APP);
      expect(calls.splice(0), `${channel} from her`).toEqual([call]);
    }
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

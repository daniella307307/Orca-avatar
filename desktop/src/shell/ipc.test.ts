// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Reminders } from '../reminders/scheduler';
import type { StateHub } from '../state/hub';
import type { IpcDeps } from './ipc';
import type { Keybinding } from './keybinding';

/** `ipcMain.on` listeners by channel: the test plays the part of a page sending to main. */
const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>();

vi.mock('electron', () => ({
  app: { getName: () => 'ORCA', getVersion: () => '0.0.0', isPackaged: false },
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: { handle: () => undefined, on: (channel: string, listener: (event: unknown, ...args: unknown[]) => void) => void listeners.set(channel, listener) },
}));

const { registerIpc } = await import('./ipc');

const sender = { id: 7, once: () => undefined, isDestroyed: () => false, send: () => undefined };
/** What our own page's call returns, as `sendSync` would see it. */
function fromPage(channel: string, ...args: unknown[]): unknown {
  const event = { senderFrame: { url: 'app://orca/' }, sender, returnValue: undefined as unknown };
  listeners.get(channel)?.(event, ...args);
  return event.returnValue;
}

function register(hub: Partial<StateHub>) {
  registerIpc({
    hub: hub as StateHub,
    reminders: {} as Reminders,
    keybinding: {} as Keybinding,
    assistant: {} as IpcDeps['assistant'],
    companion: {} as IpcDeps['companion'],
    startupGreeting: () => false,
  });
}

afterEach(() => {
  listeners.clear();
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

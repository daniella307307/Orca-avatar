import { describe, expect, it } from 'vitest';
import { ORCA_BRIDGE_KEYS, type AppInfo, type OrcaBridge } from './contract';
import { detectPlatform } from './index';
import { createReplica } from './replica';

describe('platform detection', () => {
  it('is the web platform without window.orca, with no desktop capabilities', () => {
    const p = detectPlatform({});
    expect(p.kind).toBe('web');
    expect('desktop' in p).toBe(false);
    expect(Object.keys(p)).toEqual(['kind']);
  });

  it('is the desktop platform when the preload bridge exists, and forwards to it', async () => {
    const info: AppInfo = { name: 'ORCA', version: '1.2.3', electron: '45.0.0', packaged: true };
    const bridge: OrcaBridge = {
      appInfo: async () => info,
      storage: createReplica({ revision: 0, entries: { 'orca.me.v1': '{}' } }, () => undefined),
      activity: { send: () => undefined, onRelay: () => () => undefined, clearHistory: () => undefined, takeHeld: async () => [] },
      claimOnce: () => true,
      startupGreeting: async () => false,
      reminders: { list: async () => [], add: async () => ({ ok: false, error: 'empty' }), remove: async () => undefined, onChange: () => () => undefined },
      shortcut: {
        status: async () => ({ available: false, reason: 'test' }),
        install: async () => ({ ok: false, error: 'unavailable' }),
        remove: async () => ({ ok: false, error: 'unavailable' }),
      },
      onNavigate: () => () => undefined,
    };
    const p = detectPlatform({ orca: bridge });
    expect(p.kind).toBe('desktop');
    if (p.kind !== 'desktop') throw new Error('unreachable');
    expect(await p.desktop.appInfo()).toEqual(info);
    expect(p.desktop.storage.getItem('orca.me.v1')).toBe('{}');
  });

  it('lists exactly the keys the bridge needs', () => {
    expect([...ORCA_BRIDGE_KEYS]).toEqual(['appInfo', 'storage', 'activity', 'claimOnce', 'startupGreeting', 'reminders', 'shortcut', 'onNavigate']);
  });
});

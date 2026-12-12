import { describe, expect, it } from 'vitest';
import { ORCA_BRIDGE_KEYS, type AppInfo, type OrcaBridge } from './contract';
import { detectPlatform } from './index';

describe('platform detection', () => {
  it('is the web platform without window.orca, with no desktop capabilities', () => {
    const p = detectPlatform({});
    expect(p.kind).toBe('web');
    expect('desktop' in p).toBe(false);
    expect(Object.keys(p)).toEqual(['kind']);
  });

  it('is the desktop platform when the preload bridge exists, and forwards to it', async () => {
    const info: AppInfo = { name: 'ORCA', version: '1.2.3', electron: '45.0.0', packaged: true };
    const bridge: OrcaBridge = { appInfo: async () => info };
    const p = detectPlatform({ orca: bridge });
    expect(p.kind).toBe('desktop');
    if (p.kind !== 'desktop') throw new Error('unreachable');
    expect(await p.desktop.appInfo()).toEqual(info);
  });

  it('lists exactly the keys the bridge needs', () => {
    expect([...ORCA_BRIDGE_KEYS]).toEqual(['appInfo']);
  });
});

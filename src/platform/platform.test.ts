import { describe, expect, it } from 'vitest';
import { ORCA_BRIDGE_KEYS, type AppInfo, type AssistantStatus, type OrcaBridge, type VoiceStatus } from './contract';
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
    const status: AssistantStatus = { provider: 'claude', credentials: 'none', keySaved: false, keyring: true, retentionDays: 30, model: 'claude-opus-5-5', openRouter: { keySaved: false, model: null } };
    const voice: VoiceStatus = { enabled: false, phase: 'off', problem: null, models: [], rate: 1, saying: false, microphone: 'none', startedBy: null, interrupt: false, wake: { on: false, paused: false, contextPaused: false, failed: null, model: null }, unsaved: { interrupt: false, wake: false, wakePaused: false }, input: { chosen: null, devices: [] } };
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
      chat: {
        view: async () => ({ entries: [], turn: null, closed: false, seq: 0 }),
        send: async () => ({ ok: false, error: 'empty' }),
        stop: async () => undefined,
        newChat: async () => undefined,
        deleteAll: async () => undefined,
        onEvent: () => () => undefined,
      },
      assistant: {
        status: async () => status,
        saveKey: async () => ({ ok: false, error: 'no-keyring' }),
        removeKey: async () => status,
        setRetention: async () => status,
        setModel: async () => ({ ok: false, error: 'bad-model' }),
        setProvider: async () => status,
        saveOpenRouterKey: async () => ({ ok: false, error: 'no-keyring' }),
        removeOpenRouterKey: async () => status,
        openRouterModels: async () => ({ ok: false, problem: 'offline' }),
        setOpenRouterModel: async () => ({ ok: false, error: 'bad-model' }),
      },
      companion: { setExpanded: async () => undefined, openWorld: async () => undefined },
      voice: {
        status: async () => voice,
        setEnabled: async () => undefined,
        download: async () => undefined,
        cancelDownload: async () => undefined,
        listen: async () => undefined,
        finish: async () => undefined,
        cancel: async () => undefined,
        microphoneFailed: async () => undefined,
        setRate: async () => undefined,
        setInterrupt: async () => undefined,
        setWake: async () => undefined,
        pauseWake: async () => undefined,
        downloadWake: async () => undefined,
        cancelWakeDownload: async () => undefined,
        chooseInput: async () => undefined,
        testMicrophone: async () => undefined,
        reportDevices: () => undefined,
        reportLevel: () => undefined,
        onLevel: () => () => undefined,
        pushAudio: () => undefined,
        played: () => undefined,
        onChange: () => () => undefined,
        onSpeech: () => () => undefined,
      },
      context: {
        setMode: async () => ({ ok: true, state: { mode: null } }),
        set: async () => undefined,
        pause: async () => undefined,
        resume: async () => undefined,
        clearLog: async () => undefined,
      },
      focus: { start: async () => undefined, end: async () => undefined, respond: async () => undefined, setCheckIns: async () => undefined, snooze: async () => undefined },
      memory: { list: async () => [], edit: async () => ({ ok: false, error: 'not-found' }), remove: async () => undefined, undo: async () => undefined, forgetAll: async () => undefined, onChange: () => () => undefined },
      share: { pending: async () => null, discard: async () => undefined, onChange: () => () => undefined },
      onSay: () => () => undefined,
    };
    const p = detectPlatform({ orca: bridge });
    expect(p.kind).toBe('desktop');
    if (p.kind !== 'desktop') throw new Error('unreachable');
    expect(await p.desktop.appInfo()).toEqual(info);
    expect(p.desktop.storage.getItem('orca.me.v1')).toBe('{}');
  });

  it('lists exactly the keys the bridge needs', () => {
    expect([...ORCA_BRIDGE_KEYS]).toEqual(['appInfo', 'storage', 'activity', 'claimOnce', 'startupGreeting', 'reminders', 'shortcut', 'onNavigate', 'chat', 'assistant', 'companion', 'voice', 'context', 'focus', 'memory', 'share', 'onSay']);
  });
});

// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { Session, WebContents } from 'electron';

vi.mock('electron', () => ({ app: { on: () => undefined }, shell: { openExternal: () => undefined } }));

const { lockDownSession, microphoneAllowed } = await import('./security');

const granted = { permission: 'media', mediaTypes: ['audio'], requestingUrl: 'app://orca/companion.html?quality=low', isMainFrame: true, fromCompanion: true, voiceEnabled: true } as const;

describe('who may use the microphone', () => {
  it('is only the companion’s own page, for audio alone, while voice is on', () => {
    expect(microphoneAllowed(granted)).toBe(true);
  });

  it.each([
    ['voice is off', { voiceEnabled: false }],
    ['another window asks', { fromCompanion: false }],
    ['the request wants video as well', { mediaTypes: ['audio', 'video'] }],
    ['the request wants video only', { mediaTypes: ['video'] }],
    ['the request names no media type', { mediaTypes: [] }],
    ['the request is not about media', { mediaTypes: undefined }],
    ['it is another permission', { permission: 'notifications' }],
    ['it is the screen', { permission: 'display-capture' }],
    ['it is the geolocation', { permission: 'geolocation' }],
    ['a page from outside asks', { requestingUrl: 'https://example.com/companion.html' }],
    ['a page of another app origin asks', { requestingUrl: 'app://other/companion.html' }],
    ['a frame inside the page asks', { isMainFrame: false }],
  ])('is refused when %s', (_what, change) => {
    expect(microphoneAllowed({ ...granted, ...change })).toBe(false);
  });
});

describe('a session with the gate installed', () => {
  function install(policy: { companion: WebContents | null; on: boolean }) {
    const handlers: Record<string, (...args: never[]) => unknown> = {};
    const session = {
      setPermissionRequestHandler: (h: never) => void (handlers['request'] = h),
      setPermissionCheckHandler: (h: never) => void (handlers['check'] = h),
      setDevicePermissionHandler: (h: never) => void (handlers['device'] = h),
    } as unknown as Session;
    lockDownSession(session, { isCompanion: (c) => c === policy.companion, voiceEnabled: () => policy.on });
    const ask = (contents: WebContents | null, permission: string, details: object) => {
      let answer: boolean | undefined;
      (handlers['request'] as unknown as (...a: unknown[]) => void)(contents, permission, (ok: boolean) => (answer = ok), { requestingUrl: 'app://orca/companion.html', isMainFrame: true, ...details });
      return answer;
    };
    return { handlers, ask };
  }
  const companion = { id: 1 } as unknown as WebContents;
  const world = { id: 2 } as unknown as WebContents;

  it('grants the companion audio while voice is on, and asks again each time', () => {
    const policy = { companion, on: true };
    const { ask } = install(policy);
    expect(ask(companion, 'media', { mediaTypes: ['audio'] })).toBe(true);
    policy.on = false;
    expect(ask(companion, 'media', { mediaTypes: ['audio'] })).toBe(false);
    policy.on = true;
    expect(ask(companion, 'media', { mediaTypes: ['audio'] })).toBe(true);
  });

  it('refuses the world window, a request with no window, video, and every other permission', () => {
    const { ask } = install({ companion, on: true });
    expect(ask(world, 'media', { mediaTypes: ['audio'] })).toBe(false);
    expect(ask(null, 'media', { mediaTypes: ['audio'] })).toBe(false);
    expect(ask(companion, 'media', { mediaTypes: ['audio', 'video'] })).toBe(false);
    expect(ask(companion, 'notifications', {})).toBe(false);
    expect(ask(companion, 'clipboard-read', {})).toBe(false);
  });

  it('answers an audio check by the same rule, so her page can read microphone names, and no other check', () => {
    const policy = { companion, on: true };
    const { handlers } = install(policy);
    const check = handlers['check'] as unknown as (c: WebContents | null, p: string, o: string, d: object) => boolean;
    const details = { requestingUrl: 'app://orca/companion.html', isMainFrame: true };
    expect(check(companion, 'media', 'app://orca/', { ...details, mediaType: 'audio' })).toBe(true);
    expect(check(companion, 'media', 'app://orca/', { ...details, mediaType: 'video' })).toBe(false);
    expect(check(companion, 'media', 'app://orca/', details)).toBe(false);
    expect(check(companion, 'speaker-selection', 'app://orca/', details)).toBe(false);
    expect(check(world, 'media', 'app://orca/', { ...details, mediaType: 'audio' })).toBe(false);
    expect(check(null, 'media', 'app://orca/', { ...details, mediaType: 'audio' })).toBe(false);
    expect(check(companion, 'media', 'app://orca/', { ...details, mediaType: 'audio', isMainFrame: false })).toBe(false);
    policy.on = false;
    expect(check(companion, 'media', 'app://orca/', { ...details, mediaType: 'audio' })).toBe(false);
  });

  it('answers every device request with no', () => {
    const { handlers } = install({ companion, on: true });
    expect((handlers['device'] as () => boolean)()).toBe(false);
  });
});

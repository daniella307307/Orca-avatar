import type { ActivityEvent } from '../../../src/activity/events';

export type PeerId = number;

/** One window's own input state, as its DOM emitters report it. */
interface WindowPresence {
  readonly idle: boolean;
  readonly lastActiveAt: number;
}

/**
 * Whether the person is at ORCA, derived from every open window. They are away
 * only when every window is idle. Nothing outside ORCA's windows is observed.
 */
export interface Presence {
  readonly windows: ReadonlyMap<PeerId, WindowPresence>;
  /** When the person went away, or null while they are here. */
  readonly awaySince: number | null;
}

/** A return after this long away is "coming back", the same rule a browser tab uses (installDomEmitters). */
export const RESUME_AFTER_MS = 30 * 60_000;

export const initialPresence: Presence = { windows: new Map(), awaySince: null };

export type PresenceInput =
  | { readonly kind: 'open'; readonly window: PeerId; readonly at: number }
  | { readonly kind: 'close'; readonly window: PeerId; readonly at: number }
  | { readonly kind: 'idle'; readonly window: PeerId; readonly lastActiveAt: number; readonly at: number }
  | { readonly kind: 'active'; readonly window: PeerId; readonly at: number };

export interface PresenceStep {
  readonly presence: Presence;
  /** The person's own transition, for every window's avatar, or null when it did not change. */
  readonly person: Extract<ActivityEvent, { type: 'user.idle' | 'user.active' | 'session.resumed' }> | null;
}

export function stepPresence(p: Presence, input: PresenceInput): PresenceStep {
  const windows = new Map(p.windows);
  let lastActiveAt = 0;
  switch (input.kind) {
    case 'open':
    case 'active':
      windows.set(input.window, { idle: false, lastActiveAt: input.at });
      break;
    case 'idle':
      windows.set(input.window, { idle: true, lastActiveAt: input.lastActiveAt });
      break;
    case 'close': {
      const closing = windows.get(input.window);
      // Closing a window you were using is the last thing you did in it.
      if (closing) lastActiveAt = closing.idle ? closing.lastActiveAt : input.at;
      windows.delete(input.window);
      break;
    }
  }
  const everyIdle = [...windows.values()].every((w) => w.idle);
  if (p.awaySince === null && everyIdle) {
    for (const w of windows.values()) lastActiveAt = Math.max(lastActiveAt, w.lastActiveAt);
    return { presence: { windows, awaySince: input.at }, person: { type: 'user.idle', lastActiveAt } };
  }
  if (p.awaySince !== null && !everyIdle) {
    const longAway = input.kind === 'active' && input.at - p.awaySince >= RESUME_AFTER_MS;
    return { presence: { windows, awaySince: null }, person: { type: longAway ? 'session.resumed' : 'user.active' } };
  }
  return { presence: { windows, awaySince: p.awaySince }, person: null };
}

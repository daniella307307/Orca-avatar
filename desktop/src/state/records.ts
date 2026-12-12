import type { ActivityEvent, ActivityEventType, InteractionTarget, NotificationCategory } from '../../../src/activity/events';
import type { ModuleNames } from '../../../src/activity/labels';

type Raw = Readonly<Record<string, unknown>>;

const TARGETS: Readonly<Record<InteractionTarget, true>> = { avatar: true, lamp: true, orb: true, vanity: true, plant: true, wardrobe: true };
const CATEGORIES: Readonly<Record<NotificationCategory, true>> = { reminder: true, system: true, update: true };

const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w.-]{1,64}$/.test(v);
const isTarget = (v: unknown): v is InteractionTarget => typeof v === 'string' && Object.hasOwn(TARGETS, v);
const isCategory = (v: unknown): v is NotificationCategory => typeof v === 'string' && Object.hasOwn(CATEGORIES, v);

/**
 * One builder per event type. Each keeps only the fields the contract defines, so a
 * page can never smuggle free text into history or another window. Adding an event
 * type fails to compile until it has a builder here.
 */
const BUILD: { readonly [T in ActivityEventType]: (e: Raw, now: number, modules: ModuleNames) => Extract<ActivityEvent, { type: T }> | null } = {
  'session.started': () => ({ type: 'session.started' }),
  'session.resumed': () => ({ type: 'session.resumed' }),
  // Only a module main has: an id such as `constructor` would otherwise reach history as a module.
  'route.changed': (e, _now, modules) => (typeof e.module === 'string' && Object.hasOwn(modules, e.module) ? { type: 'route.changed', module: e.module } : null),
  'editing.started': () => ({ type: 'editing.started' }),
  'editing.ended': () => ({ type: 'editing.ended' }),
  'reading.started': () => ({ type: 'reading.started' }),
  'reading.ended': () => ({ type: 'reading.ended' }),
  'avatar.interacted': (e) => (isTarget(e.target) ? { type: 'avatar.interacted', target: e.target } : null),
  'request.started': (e) => (isId(e.requestId) ? { type: 'request.started', requestId: e.requestId } : null),
  'request.settled': (e) => (isId(e.requestId) ? { type: 'request.settled', requestId: e.requestId } : null),
  'notification.received': (e) => (isCategory(e.category) ? { type: 'notification.received', category: e.category } : null),
  'task.completed': () => ({ type: 'task.completed' }),
  'user.idle': (e, now) =>
    typeof e.lastActiveAt === 'number' && Number.isFinite(e.lastActiveAt) ? { type: 'user.idle', lastActiveAt: Math.min(e.lastActiveAt, now) } : null,
  'user.active': () => ({ type: 'user.active' }),
};

/** Parses the event of a record a window sent. Anything malformed is null. A future `lastActiveAt` is clamped to `now`. */
export function parseActivityEvent(raw: unknown, now: number, modules: ModuleNames): ActivityEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const event = (raw as Raw)['event'];
  if (typeof event !== 'object' || event === null) return null;
  const type = (event as Raw)['type'];
  if (typeof type !== 'string' || !Object.hasOwn(BUILD, type)) return null;
  return BUILD[type as ActivityEventType](event as Raw, now, modules);
}

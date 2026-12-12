/**
 * The ActivityEvent contract. ORCA modules emit these; nothing else feeds the
 * avatar. Events deliberately carry no free text, record IDs or user content:
 * only categories, so anything derived from them is privacy-safe by construction.
 */
export type ModuleId = string;

export type NotificationCategory = 'reminder' | 'system' | 'update';

export type InteractionTarget = 'avatar' | 'lamp' | 'orb' | 'vanity' | 'plant' | 'wardrobe';

export type ActivityEvent =
  | { type: 'session.started' }
  | { type: 'session.resumed' }
  | { type: 'route.changed'; module: ModuleId }
  | { type: 'editing.started' }
  | { type: 'editing.ended' }
  | { type: 'reading.started' }
  | { type: 'reading.ended' }
  | { type: 'avatar.interacted'; target: InteractionTarget }
  | { type: 'request.started'; requestId: string }
  | { type: 'request.settled'; requestId: string }
  | { type: 'notification.received'; category: NotificationCategory }
  | { type: 'task.completed' }
  /** `lastActiveAt` is when input last happened, so idle detection time isn't counted as active. */
  | { type: 'user.idle'; lastActiveAt: number }
  | { type: 'user.active' };

export type ActivityEventType = ActivityEvent['type'];

export interface ActivityRecord {
  readonly event: ActivityEvent;
  readonly at: number;
  /** Set on records another ORCA window produced, delivered through the main process. They are never sent on again. */
  readonly relayed?: true;
}

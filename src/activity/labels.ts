import type { ActivityEvent, InteractionTarget, NotificationCategory } from './events';

export type ModuleNames = Readonly<Record<string, string>>;

const NOTIFICATION_LABELS: Record<NotificationCategory, string> = {
  reminder: 'Received a reminder',
  system: 'Received a system notice',
  update: 'Received an update',
};

const INTERACTION_LABELS: Record<InteractionTarget, string> = {
  avatar: 'Said hello to your twin',
  lamp: 'Played with the lamp',
  orb: 'Gazed into the star orb',
  vanity: 'Checked the vanity',
  plant: 'Tended the plant',
  wardrobe: 'Browsed the wardrobe',
};

/**
 * Generic, privacy-preserving timeline label for an event, or null when the
 * event is plumbing (requests, idle) rather than something worth listing.
 */
export function describeActivity(event: ActivityEvent, modules: ModuleNames): string | null {
  switch (event.type) {
    case 'session.started':
      return 'Opened ORCA';
    case 'session.resumed':
      return 'Came back to ORCA';
    case 'route.changed':
      return `Visited ${(Object.hasOwn(modules, event.module) && modules[event.module]) || 'a module'}`;
    case 'editing.started':
      return 'Wrote something';
    case 'reading.started':
      return 'Read something';
    case 'avatar.interacted':
      return INTERACTION_LABELS[event.target];
    case 'notification.received':
      return NOTIFICATION_LABELS[event.category];
    case 'task.completed':
      return 'Made a dream come true';
    case 'editing.ended':
    case 'reading.ended':
    case 'request.started':
    case 'request.settled':
    case 'user.idle':
    case 'user.active':
      return null;
  }
}

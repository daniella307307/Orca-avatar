import type { NotificationCategory } from '../activity/events';
import type { AvatarState } from './engine/states';

/**
 * Short lines Muse says aloud. Generic on purpose: no task names, no message
 * contents, nothing that could leak what's on screen to someone nearby.
 */
export function speechFor(state: AvatarState, notification?: NotificationCategory): string | null {
  switch (state) {
    case 'greeting':
      return 'Hey you ✦ good to see you.';
    case 'notification':
      return notification === 'reminder' ? 'Psst, you have a reminder.' : 'Something new just arrived.';
    case 'celebrating':
      return 'Done! That’s one off the list ✦';
    case 'interacting':
      return 'Hehe, hi!';
    case 'thinking':
      return 'Hang on, loading…';
    default:
      return null;
  }
}

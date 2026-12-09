import type { ActivityEvent } from '../../activity/events';
import type { OneShotState } from './states';

/** What an activity event asks of the machine. */
export type Intent =
  | { kind: 'perform'; state: OneShotState; dedupeKey: string }
  | { kind: 'sustain'; state: 'working' | 'reading'; on: boolean }
  | { kind: 'request'; requestId: string; pending: boolean }
  | { kind: 'rest' }
  | { kind: 'wake' };

/**
 * The single place where application activity becomes avatar behaviour.
 * Exhaustive by construction: adding an event type fails to compile until it
 * is mapped here.
 */
export function intentFor(event: ActivityEvent): Intent | null {
  switch (event.type) {
    case 'session.started':
    case 'session.resumed':
      return { kind: 'perform', state: 'greeting', dedupeKey: 'greeting' };
    case 'route.changed':
      return { kind: 'perform', state: 'exploring', dedupeKey: `route:${event.module}` };
    case 'avatar.interacted':
      return { kind: 'perform', state: 'interacting', dedupeKey: `interact:${event.target}` };
    case 'notification.received':
      return { kind: 'perform', state: 'notification', dedupeKey: `notify:${event.category}` };
    case 'task.completed':
      return { kind: 'perform', state: 'celebrating', dedupeKey: 'task' };
    case 'editing.started':
      return { kind: 'sustain', state: 'working', on: true };
    case 'editing.ended':
      return { kind: 'sustain', state: 'working', on: false };
    case 'reading.started':
      return { kind: 'sustain', state: 'reading', on: true };
    case 'reading.ended':
      return { kind: 'sustain', state: 'reading', on: false };
    case 'request.started':
      return { kind: 'request', requestId: event.requestId, pending: true };
    case 'request.settled':
      return { kind: 'request', requestId: event.requestId, pending: false };
    case 'user.idle':
      return { kind: 'rest' };
    case 'user.active':
      return { kind: 'wake' };
  }
}

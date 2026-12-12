import type { ActivityLink } from '../platform/contract';
import type { ActivityBus } from './bus';
import type { ActivityEventType } from './events';

/**
 * Joins this window to the activity stream every ORCA window shares. Records made
 * here go to main; records main relays from other windows arrive marked `relayed`
 * and are never sent back, so nothing loops.
 */
export function joinActivityStream(bus: ActivityBus, link: ActivityLink): () => void {
  const stopSending = bus.subscribe(({ event, at, relayed }) => {
    if (!relayed) link.send({ event, at });
  });
  const stopReceiving = link.onRelay((record) => bus.receive(record));
  return () => {
    stopSending();
    stopReceiving();
  };
}

/** This window's own input state. Main combines every window's into the person's presence and relays that instead. */
const OWN_PRESENCE: ReadonlySet<ActivityEventType> = new Set(['user.idle', 'user.active', 'session.resumed']);

/**
 * What a desktop window's avatar engine listens to: everything local except its
 * own presence, plus everything relayed. Every window then rests and wakes at the
 * same moments, so all of them show her in the same state.
 */
export function engineFeed(bus: Pick<ActivityBus, 'subscribe'>): Pick<ActivityBus, 'subscribe'> {
  return {
    subscribe: (listener) =>
      bus.subscribe((record) => {
        if (record.relayed || !OWN_PRESENCE.has(record.event.type)) listener(record);
      }),
  };
}

import type { ActivityEvent, ActivityRecord } from './events';

export type ActivityListener = (record: ActivityRecord) => void;

export interface ActivityBus {
  emit(event: ActivityEvent): void;
  /** Hands listeners a record another window produced, marked as relayed. */
  receive(record: ActivityRecord): void;
  subscribe(listener: ActivityListener): () => void;
}

export function createActivityBus(clock: () => number = Date.now): ActivityBus {
  const listeners = new Set<ActivityListener>();
  const publish = (record: ActivityRecord) => {
    for (const listener of listeners) listener(record);
  };
  return {
    emit: (event) => publish({ event, at: clock() }),
    receive: ({ event, at }) => publish({ event, at, relayed: true }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app-wide bus. Libraries embedding the avatar can create their own instead. */
export const activityBus = createActivityBus();

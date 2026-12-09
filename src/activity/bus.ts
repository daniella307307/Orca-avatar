import type { ActivityEvent, ActivityRecord } from './events';

export type ActivityListener = (record: ActivityRecord) => void;

export interface ActivityBus {
  emit(event: ActivityEvent): void;
  subscribe(listener: ActivityListener): () => void;
}

export function createActivityBus(clock: () => number = Date.now): ActivityBus {
  const listeners = new Set<ActivityListener>();
  return {
    emit(event) {
      const record = { event, at: clock() };
      for (const listener of listeners) listener(record);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The app-wide bus. Libraries embedding the avatar can create their own instead. */
export const activityBus = createActivityBus();

import { useEffect, useState } from 'react';
import { activityBus } from '../activity/bus';
import type { NotificationCategory } from '../activity/events';
import { useAvatarEngine } from './engine/controller';
import { speechFor } from './speech';
import { useSaid } from './useSaid';

/** Last notification category, so her bubble can say "reminder" without knowing its content. */
function useLastNotificationCategory() {
  const [category, setCategory] = useState<NotificationCategory>();
  useEffect(
    () =>
      activityBus.subscribe(({ event }) => {
        if (event.type === 'notification.received') setCategory(event.category);
      }),
    [],
  );
  return category;
}

/** What she says right now, or null when she has nothing to say. */
export function useSpeech(): string | null {
  const state = useAvatarEngine((e) => e.state);
  const said = useSaid();
  const category = useLastNotificationCategory();
  return said ?? speechFor(state, category);
}

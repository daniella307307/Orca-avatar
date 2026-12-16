import { useCallback, useSyncExternalStore } from 'react';
import { platform } from './index';

const never = () => () => undefined;

/** Text, which callers parse: `useSyncExternalStore` loops unless an unchanged key gives an `Object.is`-equal snapshot, which a fresh parse never is. */
export function useSharedKey(key: string): string | null {
  const subscribe = useCallback(
    (notify: () => void) => (platform.kind === 'desktop' ? platform.desktop.storage.onChange((changed) => changed === key && notify()) : never()),
    [key],
  );
  const read = useCallback(() => (platform.kind === 'desktop' ? platform.desktop.storage.getItem(key) : null), [key]);
  return useSyncExternalStore(subscribe, read);
}

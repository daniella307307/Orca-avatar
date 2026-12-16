import { useEffect, useState } from 'react';
import type { Memory } from './memory';
import type { MemoryLink } from '../platform/contract';

export function useMemories(link: MemoryLink | null | undefined): readonly Memory[] | null {
  const [memories, setMemories] = useState<readonly Memory[] | null>(null);
  useEffect(() => {
    if (!link) return;
    let current = true;
    // A change that arrives before the first answer is newer than it.
    let changed = false;
    const stop = link.onChange((next) => {
      changed = true;
      setMemories(next);
    });
    void link.list().then((first) => {
      if (current && !changed) setMemories(first);
    });
    return () => {
      current = false;
      stop();
    };
  }, [link]);
  return link ? memories : null;
}

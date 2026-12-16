import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { activityBus } from '../../activity/bus';
import { jsonStorage, shareStore } from '../../platform/storage';
import { DREAMS_KEY, newDream, parseDreams, type Dream } from './model';

export { DREAM_MAX, parseDreams, type Dream } from './model';

interface DreamState {
  dreams: Dream[];
  add(text: string): void;
  toggle(id: string): void;
  remove(id: string): void;
}

/** Wishes and goals. Ticking one off tells the avatar a dream came true. A wish leaves the device only through her dream tools, when she adds one or looks for one to mark as come true. */
export const useDreams = shareStore(create<DreamState>()(
  persist(
    (set, get) => ({
      dreams: [],
      add: (text) => {
        const dream = newDream(text, crypto.randomUUID(), Date.now());
        if (dream) set((s) => ({ dreams: [...s.dreams, dream] }));
      },
      toggle: (id) => {
        const dream = get().dreams.find((d) => d.id === id);
        if (!dream) return;
        set((s) => ({ dreams: s.dreams.map((d) => (d.id === id ? { ...d, done: !d.done } : d)) }));
        if (!dream.done) activityBus.emit({ type: 'task.completed' });
      },
      remove: (id) => set((s) => ({ dreams: s.dreams.filter((d) => d.id !== id) })),
    }),
    {
      name: DREAMS_KEY,
      storage: jsonStorage,
      partialize: ({ dreams }) => ({ dreams }),
      merge: (persisted, current) => ({ ...current, dreams: parseDreams((persisted as { dreams?: unknown } | null)?.dreams) }),
    },
  ),
));

export const useDreamsCameTrue = () => useDreams((s) => s.dreams.filter((d) => d.done).length);

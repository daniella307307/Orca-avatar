import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { activityBus } from '../../activity/bus';
import { jsonStorage, shareStore } from '../../platform/storage';

export const DREAM_MAX = 140;

export interface Dream {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
}

interface DreamState {
  dreams: Dream[];
  add(text: string): void;
  toggle(id: string): void;
  remove(id: string): void;
}

/** Keeps only well-formed dreams from storage. */
export function parseDreams(raw: unknown): Dream[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((d): Dream[] => {
    if (!d || typeof d !== 'object') return [];
    const { id, text, done, createdAt } = d as Record<string, unknown>;
    if (typeof id !== 'string' || typeof text !== 'string' || !text.trim()) return [];
    return [{ id, text: text.slice(0, DREAM_MAX), done: done === true, createdAt: typeof createdAt === 'number' ? createdAt : 0 }];
  });
}

/** Wishes and goals. Ticking one off tells the avatar a dream came true; the wish itself never leaves this store. */
export const useDreams = shareStore(create<DreamState>()(
  persist(
    (set, get) => ({
      dreams: [],
      add: (text) => {
        const clean = text.trim().slice(0, DREAM_MAX);
        if (!clean) return;
        set((s) => ({ dreams: [...s.dreams, { id: crypto.randomUUID(), text: clean, done: false, createdAt: Date.now() }] }));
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
      name: 'orca.dreams.v1',
      storage: jsonStorage,
      partialize: ({ dreams }) => ({ dreams }),
      merge: (persisted, current) => ({ ...current, dreams: parseDreams((persisted as { dreams?: unknown } | null)?.dreams) }),
    },
  ),
));

export const useDreamsCameTrue = () => useDreams((s) => s.dreams.filter((d) => d.done).length);

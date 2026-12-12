import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { jsonStorage, shareStore } from '../../platform/storage';

export const STICKERS = ['🌙', '🌸', '⭐', '🍓', '☁️', '🦋', '🍵', '💌'] as const;
export type Sticker = (typeof STICKERS)[number];
export const DIARY_MAX = 2000;

export interface DiaryEntry {
  id: string;
  at: number;
  text: string;
  sticker: Sticker;
}

interface DiaryState {
  entries: DiaryEntry[];
  add(text: string, sticker: Sticker): void;
  remove(id: string): void;
}

const isSticker = (v: unknown): v is Sticker => STICKERS.some((s) => s === v);

/** Keeps only well-formed entries from storage, newest first. */
export function parseEntries(raw: unknown): DiaryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((e): DiaryEntry[] => {
      if (!e || typeof e !== 'object') return [];
      const { id, at, text, sticker } = e as Record<string, unknown>;
      if (typeof id !== 'string' || typeof text !== 'string' || !text.trim()) return [];
      return [{ id, at: typeof at === 'number' ? at : 0, text: text.slice(0, DIARY_MAX), sticker: isSticker(sticker) ? sticker : STICKERS[0] }];
    })
    .sort((a, b) => b.at - a.at);
}

/**
 * Your diary. Saving emits nothing: typing already shows up as "editing" and the
 * words never reach the activity bus or its history.
 */
export const useDiary = shareStore(create<DiaryState>()(
  persist(
    (set) => ({
      entries: [],
      add: (text, sticker) => {
        const clean = text.trim().slice(0, DIARY_MAX);
        if (!clean) return;
        set((s) => ({ entries: [{ id: crypto.randomUUID(), at: Date.now(), text: clean, sticker }, ...s.entries] }));
      },
      remove: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
    }),
    {
      name: 'orca.diary.v1',
      storage: jsonStorage,
      partialize: ({ entries }) => ({ entries }),
      merge: (persisted, current) => ({ ...current, entries: parseEntries((persisted as { entries?: unknown } | null)?.entries) }),
    },
  ),
));

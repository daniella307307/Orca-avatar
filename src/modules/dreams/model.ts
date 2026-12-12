/** The dreams store's data, with no zustand or DOM: main edits the same persisted value when she adds or completes one. */
export const DREAM_MAX = 140;

/** Where the dreams store persists, in localStorage or in main's shared values. */
export const DREAMS_KEY = 'orca.dreams.v1';

export interface Dream {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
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

/** A new open dream from what was typed (or said), or null when there is nothing to keep. */
export function newDream(text: string, id: string, createdAt: number): Dream | null {
  const clean = text.trim().slice(0, DREAM_MAX);
  return clean ? { id, text: clean, done: false, createdAt } : null;
}

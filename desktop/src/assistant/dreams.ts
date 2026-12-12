import { newDream, parseDreams, type Dream } from '../../../src/modules/dreams/model';

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function envelope(stored: string | null): Record<string, unknown> {
  try {
    return asRecord(stored === null ? null : JSON.parse(stored));
  } catch {
    return {};
  }
}

/** The dreams in the store's persisted value, through the store's own parser. A damaged value reads as no dreams. */
export const readDreams = (stored: string | null): Dream[] => parseDreams(asRecord(envelope(stored)['state'])['dreams']);

/** The persisted value with `dreams` in place of the old list, other fields kept, as zustand persist writes it. */
export function writeDreams(stored: string | null, dreams: readonly Dream[]): string {
  const outer = envelope(stored);
  return JSON.stringify({ ...outer, state: { ...asRecord(outer['state']), dreams }, version: outer['version'] ?? 0 });
}

export type AddDreamResult = { readonly ok: true; readonly dream: Dream } | { readonly ok: false; readonly error: 'empty' };

/** No match names no dream, only how many are open: their text goes to Claude only when it is what the person asked about. */
export type CompleteDreamResult =
  | { readonly ok: true; readonly dream: Dream }
  | { readonly ok: false; readonly error: 'ambiguous' | 'already-done'; readonly candidates: readonly string[] }
  | { readonly ok: false; readonly error: 'not-found'; readonly open: number };

const normal = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

const words = (text: string) => text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** True when `part`'s words appear in `whole`'s words, together and in order. */
const hasWords = (whole: readonly string[], part: readonly string[]) => part.length > 0 && whole.some((_, i) => part.every((word, j) => whole[i + j] === word));

/**
 * The one open dream `query` names: an exact match (ignoring case and spacing), or else the only dream
 * whose words include the query's words. A dream is never picked out of a longer query ("Go" is not
 * "Go to Japan"), nor a word out of a longer word. Several matches are listed so she can ask which
 * one; no match says only how many dreams are open.
 */
export function pickDream(dreams: readonly Dream[], query: string): CompleteDreamResult {
  const q = normal(query);
  const open = dreams.filter((d) => !d.done);
  const exact = open.find((d) => normal(d.text) === q);
  if (exact) return { ok: true, dream: exact };
  const doneAlready = dreams.find((d) => d.done && normal(d.text) === q);
  if (doneAlready) return { ok: false, error: 'already-done', candidates: [doneAlready.text] };
  const asked = words(query);
  const partial = open.filter((d) => hasWords(words(d.text), asked));
  if (partial.length === 1) return { ok: true, dream: partial[0]! };
  if (partial.length > 1) return { ok: false, error: 'ambiguous', candidates: partial.map((d) => d.text) };
  return { ok: false, error: 'not-found', open: open.length };
}

export interface DreamsEditorDeps {
  readonly read: () => string | null;
  /** Main's write of the whole value, sent to every window. */
  readonly write: (value: string) => void;
  /** A dream came true: her celebration in every window, and a history entry. */
  readonly celebrate: () => void;
  readonly newId: () => string;
  readonly clock: () => number;
}

export interface DreamsEditor {
  add(text: string): AddDreamResult;
  complete(query: string): CompleteDreamResult;
}

/** Her edits to the Dreams page's list, made in main so every window's store follows. */
export function createDreamsEditor({ read, write, celebrate, newId, clock }: DreamsEditorDeps): DreamsEditor {
  return {
    add(text) {
      const dream = newDream(text, newId(), clock());
      if (!dream) return { ok: false, error: 'empty' };
      const stored = read();
      write(writeDreams(stored, [...readDreams(stored), dream]));
      return { ok: true, dream };
    },
    complete(query) {
      const stored = read();
      const dreams = readDreams(stored);
      const picked = pickDream(dreams, query);
      if (!picked.ok) return picked;
      const done = { ...picked.dream, done: true };
      write(writeDreams(stored, dreams.map((d) => (d.id === done.id ? done : d))));
      celebrate();
      return { ok: true, dream: done };
    },
  };
}

import { newDream, parseDreams, type Dream } from '../../../src/modules/dreams/model';
import { matchName, sameName } from './names';
import { storedState, withState } from './persisted';

/** The dreams in the store's persisted value, through the store's own parser. A damaged value reads as no dreams. */
export const readDreams = (stored: string | null): Dream[] => parseDreams(storedState(stored)['dreams']);

/** The persisted value with `dreams` in place of the old list, other fields kept, as zustand persist writes it. */
export const writeDreams = (stored: string | null, dreams: readonly Dream[]): string => withState(stored, { dreams }, 0);

export type AddDreamResult = { readonly ok: true; readonly dream: Dream } | { readonly ok: false; readonly error: 'empty' };

/** No match names no dream, only how many are open: their text goes to Claude only when it is what the person asked about. */
export type CompleteDreamResult =
  | { readonly ok: true; readonly dream: Dream }
  | { readonly ok: false; readonly error: 'ambiguous' | 'already-done'; readonly candidates: readonly string[] }
  | { readonly ok: false; readonly error: 'not-found'; readonly open: number };

/**
 * The one open dream `query` names. A dream is never picked out of a longer query ("Go" is not "Go to Japan").
 * Several matches are listed so she can ask which one; no match says only how many dreams are open.
 */
export function pickDream(dreams: readonly Dream[], query: string): CompleteDreamResult {
  const open = dreams.filter((d) => !d.done);
  const matched = matchName(open, query, (d) => d.text);
  if (matched.kind === 'one' && matched.exact) return { ok: true, dream: matched.value };
  const doneAlready = dreams.find((d) => d.done && sameName(d.text, query));
  if (doneAlready) return { ok: false, error: 'already-done', candidates: [doneAlready.text] };
  if (matched.kind === 'one') return { ok: true, dream: matched.value };
  if (matched.kind === 'several') return { ok: false, error: 'ambiguous', candidates: matched.values.map((d) => d.text) };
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

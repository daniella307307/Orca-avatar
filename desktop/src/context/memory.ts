import { checkMemoryText, MEMORY_LIMIT, type Memory, type MemoryError, type MemoryKind } from '../../../src/context/memory';
import type { MemoryTable } from '../state/db';

export type RememberResult = { readonly ok: true; readonly memory: Memory } | { readonly ok: false; readonly error: MemoryError };
export type ForgetResult = { readonly ok: true } | { readonly ok: false; readonly error: 'not-found' };
export type EditResult = { readonly ok: true; readonly memory: Memory } | { readonly ok: false; readonly error: MemoryError };

export interface MemoryNote {
  readonly paused: boolean;
  /** Moves only when the person changes memories: what her own tools change, she already knows. */
  readonly revision: number;
  readonly items: readonly Memory[];
}

export interface MemoryDeps {
  readonly table: MemoryTable;
  readonly paused: () => boolean;
  readonly guessMood: () => boolean;
  readonly changed: (list: readonly Memory[]) => void;
  readonly withdrawn: () => void;
  readonly clock?: () => number;
}

export interface MemoryService {
  list(): readonly Memory[];
  remember(text: string, kind: MemoryKind): RememberResult;
  /** Allowed while paused: deleting is never the risk. */
  forget(id: number): ForgetResult;
  edit(id: number, text: string): EditResult;
  remove(id: number): boolean;
  /** Undo on her chat line: the memory was saved in the conversation still going, which keeps going. */
  undo(id: number): boolean;
  forgetAll(): void;
  note(): MemoryNote;
}

export function createMemory({ table, paused, guessMood, changed, withdrawn, clock = Date.now }: MemoryDeps): MemoryService {
  let revision = 0;
  const announce = () => changed(table.list());
  const outside = () => {
    revision += 1;
    announce();
  };
  const withdraw = () => {
    outside();
    withdrawn();
  };
  return {
    list: () => table.list(),
    remember(raw, kind) {
      if (paused()) return { ok: false, error: 'paused' };
      if (kind === 'mood' && !guessMood()) return { ok: false, error: 'guessing-off' };
      const checked = checkMemoryText(raw);
      if (!checked.ok) return checked;
      if (table.count() >= MEMORY_LIMIT) return { ok: false, error: 'full' };
      const id = table.add(checked.text, kind, clock());
      announce();
      return { ok: true, memory: table.get(id)! };
    },
    forget(id) {
      if (!table.remove(id)) return { ok: false, error: 'not-found' };
      announce();
      return { ok: true };
    },
    edit(id, raw) {
      const checked = checkMemoryText(raw);
      if (!checked.ok) return checked;
      if (!table.edit(id, checked.text, clock())) return { ok: false, error: 'not-found' };
      withdraw();
      return { ok: true, memory: table.get(id)! };
    },
    remove(id) {
      const removed = table.remove(id);
      if (removed) withdraw();
      return removed;
    },
    undo(id) {
      const removed = table.remove(id);
      if (removed) outside();
      return removed;
    },
    forgetAll() {
      table.removeAll();
      withdraw();
    },
    // Guessing off turns guessing off entirely, so the moods she kept are not hers to use either.
    note: () => ({ paused: paused(), revision, items: paused() ? [] : table.list().filter((m) => m.kind !== 'mood' || guessMood()) }),
  };
}

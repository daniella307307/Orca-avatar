import { MAIN_OWNED_KEYS, type SharedStorage, type StateAck, type StateChange, type StateSnapshot, type StateWrite } from './contract';

/**
 * A window's synchronous copy of the shared values, kept by the preload.
 * Reads never wait, so stores hydrate at import time exactly as they do from
 * localStorage. A write updates the copy at once and goes to main in order;
 * main commits it, sends it to every other window, and answers it.
 */
export interface Replica extends SharedStorage {
  /** Another window's committed write, as main broadcast it. */
  applyRemote(change: StateChange): void;
  /** Main's answer to this window's oldest unanswered write to the key. */
  acknowledge(ack: StateAck): void;
}

/** `snapshot` is null when main could not read its values: this window then starts at defaults and never writes. */
export function createReplica(snapshot: StateSnapshot | null, send: (write: StateWrite) => void): Replica {
  const cache = new Map(Object.entries(snapshot?.entries ?? {}));
  /** Broadcasts at or below this are already in the copy. Main's revisions start at 1. */
  const known = snapshot?.revision ?? 0;
  /** Writes of ours main has not answered yet, per key. Main will commit them after anything it has already broadcast. */
  const pending = new Map<string, number>();
  const listeners = new Set<(key: string) => void>();
  const owned = new Set(MAIN_OWNED_KEYS);
  if (snapshot === null) console.error('[orca] main could not read the saved data, so this window starts empty and saves nothing: it cannot overwrite what is stored');

  const put = (key: string, value: string | null) => (value === null ? cache.delete(key) : cache.set(key, value));
  const changed = (key: string) => {
    for (const listener of listeners) {
      try {
        listener(key);
      } catch (error) {
        console.error(`[orca] applying a change to ${key} failed`, error);
      }
    }
  };
  const write = (key: string, value: string | null) => {
    // Main is the only writer of these; the store follows its broadcasts instead. With no snapshot, nothing is written.
    if (owned.has(key) || snapshot === null) return;
    put(key, value);
    pending.set(key, (pending.get(key) ?? 0) + 1);
    send({ key, value });
  };

  return {
    getItem: (key) => cache.get(key) ?? null,
    setItem: (key, value) => write(key, value),
    removeItem: (key) => write(key, null),
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    applyRemote({ revision, key, value }) {
      // Already in the snapshot, or older than a write of ours that main will commit after it.
      if (revision <= known || pending.has(key)) return;
      put(key, value);
      changed(key);
    },
    acknowledge(ack) {
      const left = (pending.get(ack.key) ?? 0) - 1;
      // A later write of ours to this key is still on its way, and main handles it after this one: its answer decides.
      if (left > 0) return void pending.set(ack.key, left);
      pending.delete(ack.key);
      // Main kept its own value, which may include a change from another window skipped while ours was pending.
      if (!ack.committed && (cache.get(ack.key) ?? null) !== ack.value) {
        put(ack.key, ack.value);
        changed(ack.key);
      }
    },
  };
}

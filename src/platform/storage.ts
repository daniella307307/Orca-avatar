import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { platform } from './index';

/**
 * Browser storage that never throws. Private windows, blocked site data and
 * quota errors degrade to an in-memory map so the UI keeps working.
 */
const memory = new Map<string, string>();

export const safeLocalStorage: StateStorage = {
  getItem(name) {
    try {
      return window.localStorage.getItem(name) ?? memory.get(name) ?? null;
    } catch {
      return memory.get(name) ?? null;
    }
  },
  setItem(name, value) {
    memory.set(name, value);
    try {
      window.localStorage.setItem(name, value);
    } catch {
      /* in-memory copy already holds the value */
    }
  },
  removeItem(name) {
    memory.delete(name);
    try {
      window.localStorage.removeItem(name);
    } catch {
      /* nothing to remove */
    }
  },
};

interface PersistedStore {
  readonly persist: { getOptions(): { name?: string }; rehydrate(): Promise<void> | void };
}

/** Persisted stores by storage key, so another window's change reaches the store that owns the key. */
export function createStoreRegistry() {
  const stores = new Map<string, PersistedStore>();
  return {
    add<S extends PersistedStore>(store: S): S {
      const { name } = store.persist.getOptions();
      if (name) stores.set(name, store);
      return store;
    },
    /** Reloads the store for `key` from storage. Zustand's rehydrate does not write back, so nothing echoes to main. */
    rehydrate(key: string): void {
      void stores.get(key)?.persist.rehydrate();
    },
  };
}

const registry = createStoreRegistry();

/**
 * Marks a persisted store as shared between windows. In a browser there is one
 * window and this changes nothing; on desktop the store reloads whenever another
 * window changes its key.
 */
export const shareStore = registry.add;

/** Where stores persist: localStorage in a browser, the main process's shared values on desktop. */
export const appStorage: StateStorage = platform.kind === 'desktop' ? platform.desktop.storage : safeLocalStorage;

// Subscribed before any store module runs (they all import this one), so no change can slip between a store's hydration and its registration.
if (platform.kind === 'desktop') platform.desktop.storage.onChange(registry.rehydrate);

export const jsonStorage = createJSONStorage(() => appStorage);

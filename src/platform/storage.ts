import { createJSONStorage, type StateStorage } from 'zustand/middleware';

/**
 * Browser storage that never throws. Private windows, blocked site data and
 * quota errors degrade to an in-memory map so the UI keeps working.
 * Swap this for a server-backed StateStorage when ORCA gains a preferences API.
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

export const jsonStorage = createJSONStorage(() => safeLocalStorage);

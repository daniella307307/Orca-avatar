export const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The `{ state, version }` envelope zustand persist writes. A missing or damaged value reads as an empty one. */
export function envelope(stored: string | null): Record<string, unknown> {
  try {
    return asRecord(stored === null ? null : JSON.parse(stored));
  } catch {
    return {};
  }
}

/** The persisted `state` of a store's stored value. */
export const storedState = (stored: string | null): Record<string, unknown> => asRecord(envelope(stored)['state']);

/** The stored value with `patch` laid over its state, every other field and the version kept. */
export function withState(stored: string | null, patch: Record<string, unknown>, defaultVersion: number): string {
  const outer = envelope(stored);
  return JSON.stringify({ ...outer, state: { ...asRecord(outer['state']), ...patch }, version: outer['version'] ?? defaultVersion });
}

import { MAX_NOTIFICATIONS, type OrcaNotification } from '../../../src/modules/inbox/notification';

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * The inbox store's persisted value with `entry` added on top, as zustand persist
 * would write it. Other fields are kept as they are. A damaged value starts a new
 * list rather than block the entry: the store could not have loaded it either.
 */
export function withInboxEntry(stored: string | null, entry: OrcaNotification): string {
  let parsed: unknown = null;
  try {
    parsed = stored === null ? null : JSON.parse(stored);
  } catch {
    parsed = null;
  }
  const outer = asRecord(parsed);
  const state = asRecord(outer['state']);
  const items = Array.isArray(state['items']) ? (state['items'] as unknown[]) : [];
  return JSON.stringify({ ...outer, state: { ...state, items: [entry, ...items].slice(0, MAX_NOTIFICATIONS) }, version: outer['version'] ?? 0 });
}

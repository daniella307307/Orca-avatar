export const MODES = ['coding', 'studying', 'working', 'relaxing'] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABELS: Readonly<Record<Mode, string>> = { coding: 'Coding', studying: 'Studying', working: 'Working', relaxing: 'Relaxing' };

export const isMode = (v: unknown): v is Mode => typeof v === 'string' && Object.hasOwn(MODE_LABELS, v);

export const MODE_KEY = 'orca.mode';

export interface ChosenMode {
  readonly mode: Mode;
  readonly since: number;
}

export type ModeState = ChosenMode | { readonly mode: null };

export const NO_MODE: ModeState = { mode: null };

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function parseJson(raw: string | null): unknown {
  try {
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseModeState(raw: string | null): ModeState {
  const r = asRecord(parseJson(raw));
  return isMode(r['mode']) && typeof r['since'] === 'number' && Number.isFinite(r['since']) ? { mode: r['mode'], since: r['since'] } : NO_MODE;
}

export const serializeModeState = (state: ModeState): string => JSON.stringify(state);

/** `notice` is a button on a desktop notification. */
export type ContextSource = 'tray' | 'companion' | 'world' | 'tool' | 'notice';
const SOURCES: Readonly<Record<ContextSource, true>> = { tray: true, companion: true, world: true, tool: true, notice: true };

export interface ModeEvent {
  readonly at: number;
  readonly level: 0;
  readonly kind: 'mode';
  readonly value: Mode | null;
  readonly source: ContextSource;
}
/** That a focus session began or ended, and from where. Never its length, and never a list of past sessions. */
export interface FocusEvent {
  readonly at: number;
  readonly level: 0;
  readonly kind: 'focus';
  readonly value: 'start' | 'end';
  readonly source: ContextSource;
}
export type ContextEvent = ModeEvent | FocusEvent;

export const CONTEXT_LOG_KEY = 'orca.context-log';
export const CONTEXT_LOG_MAX = 20;

function parseEvent(raw: unknown): ContextEvent | null {
  const r = asRecord(raw);
  const at = r['at'];
  const source = r['source'];
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof source !== 'string' || !Object.hasOwn(SOURCES, source)) return null;
  if (r['level'] !== 0) return null;
  if (r['kind'] === 'mode' && (r['value'] === null || isMode(r['value']))) return { at, level: 0, kind: 'mode', value: r['value'], source: source as ContextSource };
  if (r['kind'] === 'focus' && (r['value'] === 'start' || r['value'] === 'end')) return { at, level: 0, kind: 'focus', value: r['value'], source: source as ContextSource };
  return null;
}

export function parseContextLog(raw: string | null): ContextEvent[] {
  const parsed = parseJson(raw);
  return (Array.isArray(parsed) ? parsed : []).flatMap((e) => parseEvent(e) ?? []).slice(-CONTEXT_LOG_MAX);
}

export const withContextEvent = (log: readonly ContextEvent[], event: ContextEvent): ContextEvent[] => [...log, event].slice(-CONTEXT_LOG_MAX);

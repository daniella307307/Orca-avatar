export const MODES = ['coding', 'studying', 'working', 'relaxing'] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABELS: Readonly<Record<Mode, string>> = { coding: 'Coding', studying: 'Studying', working: 'Working', relaxing: 'Relaxing' };

export const isMode = (v: unknown): v is Mode => typeof v === 'string' && Object.hasOwn(MODE_LABELS, v);

export const MODE_KEY = 'orca.mode';

/** The kind of app in front of them, as the GNOME extension names it: the only thing that crosses from it. `none` is no focused app. */
export const APP_CATEGORIES = ['code', 'terminal', 'browser', 'documents', 'other', 'none'] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number];

/** A word that says something: every category but `none`. */
export type KnownApp = Exclude<AppCategory, 'none'>;

export const isAppCategory = (v: unknown): v is AppCategory => APP_CATEGORIES.includes(v as AppCategory);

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

/** `notice` is a button on a desktop notification; `gnome` and `vscode` are the two optional extensions. */
export type ContextSource = 'tray' | 'companion' | 'world' | 'tool' | 'notice' | 'gnome' | 'vscode';
const SOURCES: Readonly<Record<ContextSource, true>> = { tray: true, companion: true, world: true, tool: true, notice: true, gnome: true, vscode: true };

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
/** Level 1: the kind of app held for a minute, as the GNOME extension named it. Never an app id, and never `none`. */
export interface AppEvent {
  readonly at: number;
  readonly level: 1;
  readonly kind: 'app';
  readonly value: KnownApp;
  readonly source: 'gnome';
}
/** Level 2: text was handed over from VS Code. How many lines, and never what they said. */
export interface ShareEvent {
  readonly at: number;
  readonly level: 2;
  readonly kind: 'share';
  readonly value: number;
  readonly source: 'vscode';
}
export type ContextEvent = ModeEvent | FocusEvent | AppEvent | ShareEvent;

export const CONTEXT_LOG_KEY = 'orca.context-log';
export const CONTEXT_LOG_MAX = 20;

function parseEvent(raw: unknown): ContextEvent | null {
  const r = asRecord(raw);
  const at = r['at'];
  const source = r['source'];
  if (typeof at !== 'number' || !Number.isFinite(at) || typeof source !== 'string' || !Object.hasOwn(SOURCES, source)) return null;
  if (r['level'] === 1) return r['kind'] === 'app' && r['source'] === 'gnome' && isAppCategory(r['value']) && r['value'] !== 'none' ? { at, level: 1, kind: 'app', value: r['value'], source: 'gnome' } : null;
  if (r['level'] === 2) return r['kind'] === 'share' && r['source'] === 'vscode' && Number.isSafeInteger(r['value']) && (r['value'] as number) > 0 ? { at, level: 2, kind: 'share', value: r['value'] as number, source: 'vscode' } : null;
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

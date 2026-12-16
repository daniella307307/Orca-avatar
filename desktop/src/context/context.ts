import {
  CONTEXT_LOG_KEY,
  isMode,
  MODE_KEY,
  MODE_LABELS,
  NO_MODE,
  parseContextLog,
  parseModeState,
  serializeModeState,
  withContextEvent,
  type ChosenMode,
  type ContextEvent,
  type ContextSource,
  type KnownApp,
  type Mode,
  type ModeState,
} from '../../../src/context/model';
import {
  isPaused,
  PAUSE_FIELDS,
  PAUSE_SCOPES,
  parsePrivacy,
  pauseEnd,
  PRIVACY_KEY,
  readPrivacy,
  type PauseChoice,
  type PauseScope,
  type PrivacyFlag,
  type PrivacySettings,
} from '../../../src/context/privacy';
import type { SetModeResult } from '../../../src/platform/contract';
import type { Kv } from '../state/db';

export interface ContextDeps {
  readonly kv: Kv;
  readonly publish: (key: string, value: string) => void;
  readonly say?: (text: string) => void;
  readonly changed?: () => void;
  readonly recording?: (on: boolean) => void;
  readonly memoryPaused?: () => void;
  readonly clock?: () => number;
}

export interface Context {
  mode(): ModeState;
  noted(): ChosenMode | null;
  /** While context is paused, a change from the tray or a window is kept but not logged, and her tool is refused: nothing the person says is noted. */
  setMode(mode: Mode | null, source: ContextSource): SetModeResult;
  /** A focus session began or ended. Like a mode change, it is not logged while context is paused. The session itself is not the context's to pause. */
  recordFocus(value: 'start' | 'end', source: ContextSource): void;
  /** A category held long enough to be worth a line. Like a mode change, it is not logged while context is paused. */
  recordApp(word: KnownApp): void;
  /** Text arrived from VS Code: its length in lines, never its content. Not logged while context is paused (the socket refuses it then anyway). */
  recordShare(lines: number): void;
  log(): readonly ContextEvent[];
  clearLog(): void;
  privacy(): PrivacySettings;
  set(flag: PrivacyFlag, on: boolean): void;
  pause(scope: PauseScope, choice: PauseChoice): void;
  resume(scope: PauseScope): void;
  paused(scope: PauseScope): boolean;
  start(): void;
  /** A pause's timer stops while the computer sleeps, so main calls this on wake: it ends every pause that is over by the wall clock and refreshes the tray. */
  check(): void;
  stop(): void;
}

export const modeSaid = (mode: Mode | null): string => (mode === null ? 'Okay, no mode for now.' : `${MODE_LABELS[mode]} mode, got it ✦`);

export const modeLabel = (mode: Mode | null): string => (mode === null ? 'None' : MODE_LABELS[mode]);

/** A page's choice, or null when it is not one. */
export const parseModeInput = (raw: unknown): { readonly mode: Mode | null } | null => (raw === null || raw === 'none' ? { mode: null } : isMode(raw) ? { mode: raw } : null);

const MAX_TIMER = 2 ** 31 - 1;

export function createContext({ kv, publish, say = () => undefined, changed = () => undefined, recording = () => undefined, memoryPaused = () => undefined, clock = Date.now }: ContextDeps): Context {
  let mode = parseModeState(kv.get(MODE_KEY));
  let log = parseContextLog(kv.get(CONTEXT_LOG_KEY));
  let settings = parsePrivacy(kv.get(PRIVACY_KEY));
  let timer: ReturnType<typeof setTimeout> | undefined;

  const saveLog = (next: ContextEvent[]) => {
    log = next;
    publish(CONTEXT_LOG_KEY, JSON.stringify(log));
  };
  const saveMode = (next: ModeState) => {
    mode = next;
    publish(MODE_KEY, serializeModeState(mode));
  };
  const paused = (scope: PauseScope) => isPaused(settings[PAUSE_FIELDS[scope]], clock());
  const writing = () => settings.recording && !paused('recording');

  const watch = () => {
    clearTimeout(timer);
    const now = clock();
    const ends = PAUSE_SCOPES.flatMap((scope) => {
      const until = settings[PAUSE_FIELDS[scope]]?.until;
      return typeof until === 'number' && until > now ? [until] : [];
    });
    // setTimeout fires at once past 2^31-1 ms (24.8 days), so a clock set far back must not make this loop.
    if (ends.length > 0) timer = setTimeout(expire, Math.min(Math.min(...ends) - now, MAX_TIMER));
  };

  const save = (next: PrivacySettings, { memoryWasPaused = paused('memory') } = {}) => {
    settings = next;
    publish(PRIVACY_KEY, JSON.stringify(settings));
    recording(writing());
    watch();
    changed();
    if (!memoryWasPaused && paused('memory')) memoryPaused();
  };
  /** The person's own choice replaces the ones ORCA made for what it could not read. */
  const choose = (next: PrivacySettings) => save({ ...next, unreadable: false });

  /** isPaused already ignores an ended pause; clearing it through `save` is what tells the hub, the windows and the tray. */
  function expire() {
    const now = clock();
    let next = settings;
    for (const scope of PAUSE_SCOPES) {
      const field = PAUSE_FIELDS[scope];
      const pause = next[field];
      if (pause !== null && !isPaused(pause, now)) next = { ...next, [field]: null };
    }
    if (next !== settings) save(next);
    else watch();
  }

  return {
    mode: () => mode,
    noted: () => (mode.mode === null || !settings.modes || paused('context') ? null : mode),
    log: () => log,
    clearLog: () => saveLog([]),
    recordFocus(value, source) {
      if (!paused('context')) saveLog(withContextEvent(log, { at: clock(), level: 0, kind: 'focus', value, source }));
    },
    recordApp(value) {
      if (!paused('context')) saveLog(withContextEvent(log, { at: clock(), level: 1, kind: 'app', value, source: 'gnome' }));
    },
    recordShare(value) {
      if (!paused('context')) saveLog(withContextEvent(log, { at: clock(), level: 2, kind: 'share', value, source: 'vscode' }));
    },
    setMode(next, source) {
      if (!settings.modes) return { ok: false, error: 'off' };
      const isPausedNow = paused('context');
      if (isPausedNow && source === 'tool') return { ok: false, error: 'paused' };
      if (next !== mode.mode) {
        const at = clock();
        saveMode(next === null ? NO_MODE : { mode: next, since: at });
        if (!isPausedNow) saveLog(withContextEvent(log, { at, level: 0, kind: 'mode', value: next, source }));
        say(modeSaid(next));
        changed();
      }
      return { ok: true, state: mode };
    },
    privacy: () => settings,
    set(flag, on) {
      if (settings[flag] === on) return;
      choose({ ...settings, [flag]: on });
      if (flag === 'modes' && !on && mode.mode !== null) saveMode(NO_MODE);
    },
    pause(scope, choice) {
      choose({ ...settings, [PAUSE_FIELDS[scope]]: { until: pauseEnd(choice, clock()) } });
    },
    resume(scope) {
      if (settings[PAUSE_FIELDS[scope]] !== null) choose({ ...settings, [PAUSE_FIELDS[scope]]: null });
    },
    paused,
    start() {
      if (readPrivacy(kv.get(PRIVACY_KEY)).damaged) save(settings, { memoryWasPaused: false });
      expire();
      recording(writing());
    },
    check() {
      expire();
      changed();
    },
    stop: () => clearTimeout(timer),
  };
}

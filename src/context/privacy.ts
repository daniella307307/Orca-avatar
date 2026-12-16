export const PRIVACY_KEY = 'orca.privacy';

export interface Pause {
  readonly until: number | 'resumed';
}

export interface PrivacySettings {
  readonly modes: boolean;
  /** While paused, no context event is recorded and the note carries no context. */
  readonly contextPause: Pause | null;
  readonly recording: boolean;
  readonly recordingPause: Pause | null;
  /** While paused she neither saves nor uses memories. */
  readonly memoryPause: Pause | null;
  readonly guessMood: boolean;
  /** Level 1: read the kind of app in front of them from the GNOME extension they installed. Off until they turn it on. */
  readonly appCategory: boolean;
  /** Level 2: let the VS Code extension send selected text, which waits in the chat until they press Send. Off until they turn it on. */
  readonly vscode: boolean;
  /** ORCA could not read part of what was stored and chose the most private value for it. Kept until the person changes a setting, so the page can say so. */
  readonly unreadable: boolean;
}

/** Activity recording is opt-in, so it starts off. */
export const DEFAULT_PRIVACY: PrivacySettings = {
  modes: true,
  contextPause: null,
  recording: false,
  recordingPause: null,
  memoryPause: null,
  guessMood: true,
  appCategory: false,
  vscode: false,
  unreadable: false,
};

export const PAUSE_SCOPES = ['context', 'recording', 'memory'] as const;
export type PauseScope = (typeof PAUSE_SCOPES)[number];

export const PAUSE_CHOICES = ['hour', 'tomorrow', 'until-resumed'] as const;
export type PauseChoice = (typeof PAUSE_CHOICES)[number];

export const PRIVACY_FLAGS = ['modes', 'recording', 'guessMood', 'appCategory', 'vscode'] as const;
export type PrivacyFlag = (typeof PRIVACY_FLAGS)[number];

export const isPauseScope = (v: unknown): v is PauseScope => PAUSE_SCOPES.includes(v as PauseScope);
export const isPauseChoice = (v: unknown): v is PauseChoice => PAUSE_CHOICES.includes(v as PauseChoice);
export const isPrivacyFlag = (v: unknown): v is PrivacyFlag => PRIVACY_FLAGS.includes(v as PrivacyFlag);

export const PAUSE_FIELDS: Readonly<Record<PauseScope, 'contextPause' | 'recordingPause' | 'memoryPause'>> = {
  context: 'contextPause',
  recording: 'recordingPause',
  memory: 'memoryPause',
};

const MORNING_HOUR = 8;

/** The next day at 08:00, even just after midnight: what "until tomorrow morning" means everywhere in ORCA. */
export function tomorrowMorning(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, MORNING_HOUR).getTime();
}

export function pauseEnd(choice: PauseChoice, now: number): Pause['until'] {
  if (choice === 'hour') return now + 3_600_000;
  if (choice === 'tomorrow') return tomorrowMorning(now);
  return 'resumed';
}

export const isPaused = (pause: Pause | null, now: number): boolean => pause !== null && (pause.until === 'resumed' || now < pause.until);

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** A field that cannot be read fails closed: a switch is off, and a pause lasts until you resume. Damage must never turn anything on. `damaged` is true when this value had such a field. */
export function readPrivacy(raw: string | null): { readonly settings: PrivacySettings; readonly damaged: boolean } {
  if (raw === null) return { settings: DEFAULT_PRIVACY, damaged: false };
  let r: Record<string, unknown> = {};
  try {
    r = asRecord(JSON.parse(raw));
  } catch {}
  let damaged = false;
  const flag = (key: PrivacyFlag): boolean => {
    const value = r[key];
    if (typeof value === 'boolean') return value;
    damaged = true;
    return false;
  };
  /** A switch added after a release: settings stored before it simply lack it, and it starts off. */
  const added = (key: PrivacyFlag): boolean => {
    if (r[key] === undefined) return false;
    return flag(key);
  };
  const pause = (key: (typeof PAUSE_FIELDS)[PauseScope]): Pause | null => {
    const value = r[key];
    if (value === null) return null;
    const until = asRecord(value)['until'];
    if (until === 'resumed' || (typeof until === 'number' && Number.isFinite(until))) return { until };
    damaged = true;
    return { until: 'resumed' };
  };
  const settings = {
    modes: flag('modes'),
    contextPause: pause('contextPause'),
    recording: flag('recording'),
    recordingPause: pause('recordingPause'),
    memoryPause: pause('memoryPause'),
    guessMood: flag('guessMood'),
    appCategory: added('appCategory'),
    vscode: added('vscode'),
  };
  return { settings: { ...settings, unreadable: damaged || r['unreadable'] === true }, damaged };
}

export const parsePrivacy = (raw: string | null): PrivacySettings => readPrivacy(raw).settings;

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayAndClock = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

export function describePause(pause: Pause, now: number): string {
  if (pause.until === 'resumed') return 'until you resume';
  return `until ${(sameDay(pause.until, now) ? clock : dayAndClock).format(pause.until)}`;
}

export const PAUSE_NAMES: Readonly<Record<PauseScope, string>> = { context: 'Context', recording: 'Activity recording', memory: 'Memory' };

/**
 * The one typed contract between the Electron preload, the main process and the
 * renderer. It holds types and string constants only, so every side can import it.
 * Add a capability here first; the preload, main and web code then fail to compile
 * until they agree.
 */
import type { ActivityRecord } from '../activity/events';

export interface AppInfo {
  readonly name: string;
  readonly version: string;
  readonly electron: string;
  /** False when running from a source checkout (`npm run desktop`). */
  readonly packaged: boolean;
}

/** All shared values when a window starts, as zustand persist stores them: JSON text by storage key. */
export interface StateSnapshot {
  /** Main's write counter when the snapshot was taken. Broadcasts at or below it are already included. */
  readonly revision: number;
  readonly entries: Readonly<Record<string, string>>;
}

/** A window asks main to store (or, with `null`, delete) one value. */
export interface StateWrite {
  readonly key: string;
  readonly value: string | null;
}

/** A write main committed, sent to every window except the one that made it. */
export interface StateChange extends StateWrite {
  readonly revision: number;
}

/** Main's answer to a window's write. Every write gets one, in the order they were sent. */
export type StateAck =
  | { readonly key: string; readonly committed: true }
  /**
   * Main did not store it: the key or value was refused, or the database failed. `value` is what main
   * holds for the key, which the writer's copy takes; null for a key pages may not read.
   */
  | { readonly key: string; readonly committed: false; readonly value: string | null };

/** Whether the floating companion is on screen: 'true' or 'false'. Main sets it so the world window can hide its own corner avatar. */
export const COMPANION_SHOWN_KEY = 'orca.companion.shown';

/** Keys only the main process writes. Windows read them and follow its broadcasts. */
/** Keys only the main process writes. Windows read them and follow its broadcasts. */
export const MAIN_OWNED_KEYS: readonly string[] = ['orca.activity.v1', COMPANION_SHOWN_KEY];

/** Storage keys windows may use. Main refuses anything else, so a page cannot touch shell settings. */
export const SHARED_KEY = /^orca\.[a-z0-9][a-z0-9.-]{0,63}$/;

/** A reminder as windows see it: what to say and when. Only pending ones are listed. */
export interface Reminder {
  readonly id: string;
  readonly text: string;
  /** Epoch milliseconds. */
  readonly dueAt: number;
}

/** The longest reminder text main accepts, in characters. A notification body that still reads at a glance. */
export const REMINDER_TEXT_MAX = 200;

export interface NewReminder {
  readonly text: string;
  readonly dueAt: number;
}

/** Why main refused a new reminder. The page words each one. */
export type ReminderError = 'empty' | 'too-long' | 'bad-time' | 'past' | 'too-far' | 'too-many';

export type AddReminderResult = { readonly ok: true; readonly reminder: Reminder } | { readonly ok: false; readonly error: ReminderError };

/** The GNOME custom shortcut that runs `orca --toggle`, as main read it. */
export type ShortcutStatus =
  | { readonly available: false; readonly reason: string }
  | {
      readonly available: true;
      /** What the entry is called in GNOME Settings, Keyboard, Custom Shortcuts. */
      readonly name: string;
      /** The exact command line GNOME will run. */
      readonly command: string;
      /** The dconf path of the one entry ORCA writes. */
      readonly path: string;
      /** The keys bound now, or null when ORCA's entry is not set up. */
      readonly binding: string | null;
      /** What to offer when it is not set up. */
      readonly suggested: string;
    };

export type ShortcutError = 'unavailable' | 'bad-binding' | 'unreadable' | 'failed';

export type ShortcutResult = { readonly ok: true; readonly status: ShortcutStatus } | { readonly ok: false; readonly error: ShortcutError };

/** World pages main may open on its own: a notification click, a tray item. */
export type WorldRoute = '/inbox' | '/shortcut';

/** Side effects that must happen once per app, however many windows start at the same moment. */
export type OnceKey = 'welcome';
export const ONCE_KEYS: readonly OnceKey[] = ['welcome'];

/** Every IPC channel, named once. */
export const IPC = {
  appInfo: 'orca:app-info',
  stateSnapshot: 'orca:state-snapshot',
  stateWrite: 'orca:state-write',
  stateChanged: 'orca:state-changed',
  stateAck: 'orca:state-ack',
  activity: 'orca:activity',
  activityRelay: 'orca:activity-relay',
  historyClear: 'orca:history-clear',
  claimOnce: 'orca:claim-once',
  startupGreeting: 'orca:startup-greeting',
  heldActivity: 'orca:held-activity',
  remindersList: 'orca:reminders-list',
  remindersAdd: 'orca:reminders-add',
  remindersRemove: 'orca:reminders-remove',
  remindersChanged: 'orca:reminders-changed',
  shortcutStatus: 'orca:shortcut-status',
  shortcutInstall: 'orca:shortcut-install',
  shortcutRemove: 'orca:shortcut-remove',
  navigate: 'orca:navigate',
} as const;

/** Arguments and result of each `ipcRenderer.invoke` channel. */
export interface IpcInvokes {
  readonly [IPC.appInfo]: { readonly args: readonly []; readonly result: AppInfo };
  readonly [IPC.startupGreeting]: { readonly args: readonly []; readonly result: boolean };
  readonly [IPC.heldActivity]: { readonly args: readonly []; readonly result: readonly ActivityRecord[] };
  readonly [IPC.remindersList]: { readonly args: readonly []; readonly result: readonly Reminder[] };
  readonly [IPC.remindersAdd]: { readonly args: readonly [NewReminder]; readonly result: AddReminderResult };
  readonly [IPC.remindersRemove]: { readonly args: readonly [string]; readonly result: void };
  readonly [IPC.shortcutStatus]: { readonly args: readonly []; readonly result: ShortcutStatus };
  readonly [IPC.shortcutInstall]: { readonly args: readonly [string]; readonly result: ShortcutResult };
  readonly [IPC.shortcutRemove]: { readonly args: readonly []; readonly result: ShortcutResult };
}

/** Arguments and result of each `ipcRenderer.sendSync` channel. Only for what must be known before the page goes on. */
export interface IpcSyncCalls {
  /** Null when main could not read its values: the window then starts at defaults and saves nothing, so it cannot overwrite them. */
  readonly [IPC.stateSnapshot]: { readonly args: readonly []; readonly result: StateSnapshot | null };
  readonly [IPC.claimOnce]: { readonly args: readonly [OnceKey]; readonly result: boolean };
}

/** Fire-and-forget messages from a window to main, in send order. */
export interface IpcSends {
  readonly [IPC.stateWrite]: StateWrite;
  readonly [IPC.activity]: ActivityRecord;
  readonly [IPC.historyClear]: null;
}

/** Messages from main to a window. They arrive in the order main sent them. */
export interface IpcEvents {
  readonly [IPC.stateChanged]: StateChange;
  readonly [IPC.stateAck]: StateAck;
  readonly [IPC.activityRelay]: ActivityRecord;
  /** The pending reminders, after any change from any window or from main itself (fired, snoozed). */
  readonly [IPC.remindersChanged]: readonly Reminder[];
  readonly [IPC.navigate]: WorldRoute;
}

/** Synchronous storage over main's shared values. Same shape as zustand's `StateStorage`. */
export interface SharedStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Called with the key after another window's change has landed in this window's copy. */
  onChange(listener: (key: string) => void): () => void;
}

/** This window's side of the app-wide activity stream. */
export interface ActivityLink {
  /** A record this window produced. Main folds it into history and relays it to the other windows. */
  send(record: ActivityRecord): void;
  /** Records from the other windows, and the person's presence as main derives it from every window. */
  onRelay(listener: (record: ActivityRecord) => void): () => void;
  clearHistory(): void;
  /**
   * Records main raised while no ORCA window was on screen (a reminder that fired with every window
   * closed or hidden). A window asks at start and each time it comes back on screen; the first to ask
   * gets them, once, and plays them as if they were relayed.
   */
  takeHeld(): Promise<readonly ActivityRecord[]>;
}

/** Reminders live in main, which fires them with every window closed. */
export interface ReminderLink {
  list(): Promise<readonly Reminder[]>;
  add(reminder: NewReminder): Promise<AddReminderResult>;
  remove(id: string): Promise<void>;
  onChange(listener: (reminders: readonly Reminder[]) => void): () => void;
}

/** The opt-in GNOME custom shortcut for `orca --toggle`. Nothing is written until `install`. */
export interface ShortcutLink {
  status(): Promise<ShortcutStatus>;
  /** Writes ORCA's one entry with these keys (a GTK accelerator such as `<Super><Alt>o`) and adds it to the list. */
  install(binding: string): Promise<ShortcutResult>;
  /** Takes ORCA's entry out of the list and clears it. Every other shortcut is kept. */
  remove(): Promise<ShortcutResult>;
}

/** What the preload exposes as `window.orca`. Nothing else is exposed. */
export interface OrcaBridge {
  readonly appInfo: () => Promise<AppInfo>;
  readonly storage: SharedStorage;
  readonly activity: ActivityLink;
  /** True for exactly one caller per `key`, ever (it is persisted). */
  readonly claimOnce: (key: OnceKey) => boolean;
  /** True once per app start, in the companion, when it should greet. */
  readonly startupGreeting: () => Promise<boolean>;
  readonly reminders: ReminderLink;
  readonly shortcut: ShortcutLink;
  /** Main asks the world window to show one of its pages. */
  readonly onNavigate: (listener: (route: WorldRoute) => void) => () => void;
}

/** Runtime list of the bridge's keys; the type check below keeps it in step with `OrcaBridge`. */
export const ORCA_BRIDGE_KEYS = ['appInfo', 'storage', 'activity', 'claimOnce', 'startupGreeting', 'reminders', 'shortcut', 'onNavigate'] as const satisfies readonly (keyof OrcaBridge)[];
type MissingBridgeKeys = Exclude<keyof OrcaBridge, (typeof ORCA_BRIDGE_KEYS)[number]>;
export const bridgeKeysAreComplete: MissingBridgeKeys extends never ? true : never = true;

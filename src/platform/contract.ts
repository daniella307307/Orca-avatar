/**
 * The one typed contract between the Electron preload, the main process and the
 * renderer. It holds types and string constants only, so every side can import it.
 * Add a capability here first; the preload, main and web code then fail to compile
 * until they agree.
 */
import type { ActivityRecord } from '../activity/events';
import { EXTENSIONS_KEY } from '../context/extensions';
import { CONTEXT_LOG_KEY, MODE_KEY, type Mode, type ModeState } from '../context/model';
import { CHECK_INS_KEY, FOCUS_KEY, FOCUS_LINE_KEY, type CheckInPatch, type LineAction, type SnoozeChoice } from '../focus/model';
import type { Memory, MemoryError } from '../context/memory';
import type { Share } from '../context/share';
import { PRIVACY_KEY, type PauseChoice, type PauseScope, type PrivacyFlag } from '../context/privacy';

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
export const MAIN_OWNED_KEYS: readonly string[] = ['orca.activity.v1', COMPANION_SHOWN_KEY, MODE_KEY, CONTEXT_LOG_KEY, PRIVACY_KEY, FOCUS_KEY, CHECK_INS_KEY, FOCUS_LINE_KEY, EXTENSIONS_KEY];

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

/** World pages main may open on its own: a notification click, a tray item, her `open_world` tool. */
export const WORLD_ROUTES = ['/', '/diary', '/dreams', '/inbox', '/muse', '/shortcut', '/voice', '/privacy', '/memory', '/focus'] as const;
export type WorldRoute = (typeof WORLD_ROUTES)[number];

/** One line of the chat, as the companion shows it. Main derives these from what it stored; pages never see the API's content. */
export interface ChatEntry {
  readonly id: string;
  /** `action`: something she did with a tool, such as setting a reminder. */
  readonly kind: 'user' | 'reply' | 'action';
  readonly text: string;
  /** Only on a line that saved a memory, so it can offer Undo while that memory exists. */
  readonly memoryId?: number;
}

/** A turn while she answers it: their message, her finished lines and actions, and the reply she is writing. */
export interface ChatTurn {
  readonly lines: readonly ChatEntry[];
  readonly streaming: string;
}

/** The conversation the companion shows: the active one, or empty when the next message starts a new one. */
export interface ChatView {
  readonly entries: readonly ChatEntry[];
  /** The turn she is answering, or null when she is not. */
  readonly turn: ChatTurn | null;
  /** She forgot a memory in this conversation: it stays shown until the next message, which starts a new one. */
  readonly closed: boolean;
}

/** The view a window opens with. It holds every event up to number `seq`, so the window applies only later ones. */
export interface ChatSnapshot extends ChatView {
  readonly seq: number;
}

/** Why a turn ended without a normal reply. The page words each one, in character and plainly. */
export type ChatProblem =
  | 'no-credentials'
  /** OpenRouter is chosen but no model is picked yet. */
  | 'no-model'
  | 'auth'
  | 'offline'
  | 'rate-limit'
  | 'unavailable'
  | 'model'
  /** The OpenRouter model picked is no longer among the free ones, so nothing was sent to it. */
  | 'not-free'
  /** Anthropic refused the request as invalid (400): sending it again will not help, another model might. */
  | 'rejected'
  | 'refused'
  /** The model ended her reply with no words and no action, so nothing of hers showed. */
  | 'empty'
  | 'cut-short'
  | 'full'
  | 'tool-limit'
  | 'stopped'
  | 'failed';

export type OrcaWindow = 'companion' | 'world';

/** Their message, given back to the window it came from. A message said aloud comes from the window whose microphone started the listening. */
export interface ReturnedMessage {
  readonly text: string;
  readonly to: OrcaWindow;
}

export type ChatEventBody =
  /** She started on a turn: `entry` is the person's message, and `newChat` says the turn began a new conversation, so the chat shown starts over. */
  | { readonly type: 'thinking'; readonly entry: ChatEntry; readonly newChat: boolean }
  /** The reply she is writing now, whole each time (a retried request can take text back). A tool use ends it. */
  | { readonly type: 'streaming'; readonly text: string }
  | { readonly type: 'action'; readonly entry: ChatEntry }
  /**
   * The turn is over. `view` is what is stored now, or null when main could not read it: the page then keeps the
   * conversation it shows. `returned` is the person's message when the conversation does not show it (the turn
   * failed before she said anything, or could not be read), so the window it is for can put it back in the input.
   */
  | { readonly type: 'settled'; readonly view: ChatView | null; readonly problem: ChatProblem | null; readonly returned: ReturnedMessage | null }
  /** New chat, delete all, or a model change replaced the conversation shown. */
  | { readonly type: 'reset'; readonly view: ChatView };

/** An event as sent, numbered from 1 in the order main sends them. */
export type ChatEvent = ChatEventBody & { readonly seq: number };

/** The longest message main accepts from the chat input, in characters. */
export const CHAT_TEXT_MAX = 4000;

export type ChatSendError = 'busy' | 'empty' | 'too-long';
export type ChatSendResult = { readonly ok: true } | { readonly ok: false; readonly error: ChatSendError };
/** What a chat page is told: also `share-changed` when the text waiting from VS Code is not the one the person was looking at, so nothing was sent. */
export type ChatPageSendResult = ChatSendResult | { readonly ok: false; readonly error: 'share-changed' };

/**
 * Where main found credentials for Claude, in the order it looks: the environment (`ANTHROPIC_API_KEY`),
 * a key saved in chat settings, then an `ant auth login` profile. `scripted` is the offline test provider.
 */
export type CredentialSource = 'environment' | 'profile' | 'saved-key' | 'none' | 'scripted';

/**
 * The models chat offers. Each takes everything her request sends: adaptive thinking with its binding
 * controls, `output_config.effort`, server-side fallback on refusals, and system messages mid-conversation.
 * Main refuses any other id, and a stored id no longer offered falls back to the first, the default.
 */
export const CHAT_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2'] as const;
export type ChatModel = (typeof CHAT_MODELS)[number];

/** Days of conversation history main keeps. Whole conversations older than this are deleted. */
export const RETENTION_DAYS = [1, 7, 30, 90, 365] as const;
export type RetentionDays = (typeof RETENTION_DAYS)[number];

/** Who answers her chat. Claude is the default; OpenRouter is the person's choice, for its free models. */
export const CHAT_PROVIDERS = ['claude', 'openrouter'] as const;
export type ChatProvider = (typeof CHAT_PROVIDERS)[number];

/** A model on OpenRouter's free list that takes tools. */
export interface OpenRouterModel {
  readonly id: string;
  readonly name: string;
}

export interface OpenRouterStatus {
  readonly keySaved: boolean;
  /** The model the person picked, or null until they pick one. It is kept after it leaves OpenRouter's list. */
  readonly model: string | null;
}

/** Chat settings as pages see them. No key ever leaves main: only whether one is saved. */
export interface AssistantStatus {
  readonly provider: ChatProvider;
  readonly credentials: CredentialSource;
  readonly keySaved: boolean;
  /** False when the OS has no keyring for Electron's safeStorage, so main refuses to save a key. */
  readonly keyring: boolean;
  readonly retentionDays: RetentionDays;
  /** The Claude model, kept while OpenRouter is chosen. */
  readonly model: ChatModel;
  readonly openRouter: OpenRouterStatus;
}

export type OpenRouterModelsResult = { readonly ok: true; readonly models: readonly OpenRouterModel[] } | { readonly ok: false; readonly problem: 'offline' | 'unavailable' | 'failed' };

export type SaveKeyError = 'no-keyring' | 'bad-key';
export type SaveKeyResult = { readonly ok: true; readonly status: AssistantStatus } | { readonly ok: false; readonly error: SaveKeyError };
export type SetModelResult = { readonly ok: true; readonly status: AssistantStatus } | { readonly ok: false; readonly error: 'bad-model' };

/** What a speech model does. Voice needs exactly one of each. */
export type VoiceRole = 'vad' | 'stt' | 'tts' | 'wake';

export type VoiceModelState = 'absent' | 'downloading' | 'ready' | 'failed';

export type VoiceDownloadFailure = 'network' | 'checksum' | 'unpack' | 'disk';

export interface VoiceModel {
  readonly id: string;
  readonly role: VoiceRole;
  readonly name: string;
  readonly purpose: string;
  /** Everything one download fetches, in bytes. */
  readonly bytes: number;
  readonly licence: string;
  /** The host the download comes from, such as github.com. */
  readonly source: string;
  readonly state: VoiceModelState;
  /** Bytes fetched so far while `downloading`. */
  readonly received: number;
  /** Set while `failed`. */
  readonly failure: VoiceDownloadFailure | null;
  /** False when upstream publishes no checksum for it, so it cannot be downloaded. */
  readonly selectable: boolean;
}

/**
 * Where voice is, in one word. `off` is the default. `needs-models` means it is on but a model is missing.
 * She listens in `listening` (waiting for speech) and `hearing` (speech has begun). Whether the microphone is open is
 * `MicrophoneUse`, not the phase. `speaking` runs from when her turn starts until her last word has played.
 */
export type VoicePhase = 'off' | 'needs-models' | 'starting' | 'ready' | 'listening' | 'hearing' | 'transcribing' | 'speaking' | 'failed';

/**
 * What went wrong last, shown until the next command. `not-heard`, `busy`, `engine` (what was heard could not be
 * turned into text) and `too-long` end one try, leave voice `ready` and clear themselves. `microphone` leaves it
 * `ready` too, and clears once the microphone opens for anything; the others come with `failed` or `needs-models`.
 * A wake word failure is not one of these: it is `wake.failed`, which outlasts commands.
 */
export type VoiceProblem = 'microphone' | 'download' | 'models' | 'process' | 'not-heard' | 'busy' | 'engine' | 'too-long';

/** Why the wake word stopped by itself: its spotter could not start, or her page could not open the microphone for it. */
export type WakeFailure = 'spotter' | 'microphone';

/**
 * What the microphone is open for, which is what her page follows: it holds the microphone whenever this is not `none`.
 * `interrupt` and `wake-word` send frames to a detector only, `test` sends a level and nothing else.
 */
export type MicrophoneUse = 'none' | 'utterance' | 'interrupt' | 'wake-word' | 'test';

/** What opened a listen: the person's press, the wake word, or speaking over her. Only a press is the person's own request. */
export type ListenCause = 'press' | 'wake-word' | 'interrupt';

export interface VoiceDevice {
  readonly id: string;
  readonly label: string;
}

export interface VoiceUnsaved {
  readonly interrupt: boolean;
  readonly wake: boolean;
  readonly wakePaused: boolean;
}

/** Voice as every window sees it. Main owns it; windows follow `voiceChanged`. */
export interface VoiceStatus {
  readonly enabled: boolean;
  readonly phase: VoicePhase;
  readonly problem: VoiceProblem | null;
  /** The model chosen for each role. */
  readonly models: readonly VoiceModel[];
  /** Speaking speed, as a multiple of her normal pace. */
  readonly rate: number;
  /** Her voice is playing a reply. It holds between sentences and drops when she is done, so windows can show her talking. */
  readonly saying: boolean;
  readonly microphone: MicrophoneUse;
  /** What opened the listen the microphone is open for. Null unless `microphone` is `utterance`. */
  readonly startedBy: ListenCause | null;
  readonly interrupt: boolean;
  readonly wake: {
    readonly on: boolean;
    readonly paused: boolean;
    /** Pause context is running, which pauses this too. */
    readonly contextPaused: boolean;
    /** Set until the switch is turned off and on, voice is turned off and on, or the model changes. Presses leave it. */
    readonly failed: WakeFailure | null;
    readonly model: VoiceModel | null;
  };
  /** A switch or the wake word pause differs from what ORCA last saved, because saving the change failed, so it lasts only until ORCA quits. A later save clears it. */
  readonly unsaved: VoiceUnsaved;
  readonly input: {
    /** The device the person chose, remembered. Null is the system default. */
    readonly chosen: VoiceDevice | null;
    /** What her page saw the last time it held a microphone. Empty until then. */
    readonly devices: readonly VoiceDevice[];
  };
}

/** The microphone sends this many 16 kHz samples at a time, which is what the voice-activity model takes. */
export const VOICE_FRAME = 512;
export const VOICE_SAMPLE_RATE = 16_000;

export const VOICE_RATE = { min: 0.6, max: 1.6, normal: 1 } as const;

/** A piece of her spoken reply for the companion to play. An utterance is one sentence; `last` closes it. */
export interface VoiceSpeech {
  readonly utterance: number;
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly last: boolean;
}

/** Why main did not set a mode: modes are turned off, or context is paused and the change came from her. */
export type SetModeResult = { readonly ok: true; readonly state: ModeState } | { readonly ok: false; readonly error: 'off' | 'paused' };

export type MemoryEditResult = { readonly ok: true; readonly memory: Memory } | { readonly ok: false; readonly error: MemoryError };

/** Not an activity record, so a line she says never becomes history. */
export interface Said {
  readonly text: string;
}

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
  chatView: 'orca:chat-view',
  chatSend: 'orca:chat-send',
  chatStop: 'orca:chat-stop',
  chatNew: 'orca:chat-new',
  chatDeleteAll: 'orca:chat-delete-all',
  shareGet: 'orca:share-get',
  shareDiscard: 'orca:share-discard',
  shareChanged: 'orca:share-changed',
  chatEvent: 'orca:chat-event',
  assistantStatus: 'orca:assistant-status',
  assistantSaveKey: 'orca:assistant-save-key',
  assistantRemoveKey: 'orca:assistant-remove-key',
  assistantSetRetention: 'orca:assistant-set-retention',
  assistantSetModel: 'orca:assistant-set-model',
  assistantSetProvider: 'orca:assistant-set-provider',
  assistantSaveOpenRouterKey: 'orca:assistant-save-openrouter-key',
  assistantRemoveOpenRouterKey: 'orca:assistant-remove-openrouter-key',
  assistantOpenRouterModels: 'orca:assistant-openrouter-models',
  assistantSetOpenRouterModel: 'orca:assistant-set-openrouter-model',
  companionExpand: 'orca:companion-expand',
  companionOpenWorld: 'orca:companion-open-world',
  voiceStatus: 'orca:voice-status',
  voiceSetEnabled: 'orca:voice-set-enabled',
  voiceDownload: 'orca:voice-download',
  voiceCancelDownload: 'orca:voice-cancel-download',
  voiceListen: 'orca:voice-listen',
  voiceFinish: 'orca:voice-finish',
  voiceCancel: 'orca:voice-cancel',
  voiceMicrophoneFailed: 'orca:voice-microphone-failed',
  voiceSetRate: 'orca:voice-set-rate',
  voiceAudio: 'orca:voice-audio',
  voicePlayed: 'orca:voice-played',
  voiceChanged: 'orca:voice-changed',
  voiceSpeech: 'orca:voice-speech',
  voiceSetInterrupt: 'orca:voice-set-interrupt',
  voiceSetWake: 'orca:voice-set-wake',
  voicePauseWake: 'orca:voice-pause-wake',
  voiceDownloadWake: 'orca:voice-download-wake',
  voiceCancelWakeDownload: 'orca:voice-cancel-wake-download',
  voiceChooseInput: 'orca:voice-choose-input',
  voiceTest: 'orca:voice-test',
  voiceDevices: 'orca:voice-devices',
  voiceLevel: 'orca:voice-level',
  voiceLevelChanged: 'orca:voice-level-changed',
  contextSetMode: 'orca:context-set-mode',
  contextSet: 'orca:context-set',
  contextPause: 'orca:context-pause',
  contextResume: 'orca:context-resume',
  contextClearLog: 'orca:context-clear-log',
  memoryList: 'orca:memory-list',
  memoryEdit: 'orca:memory-edit',
  memoryRemove: 'orca:memory-remove',
  memoryUndo: 'orca:memory-undo',
  memoryForgetAll: 'orca:memory-forget-all',
  memoryChanged: 'orca:memory-changed',
  focusStart: 'orca:focus-start',
  focusEnd: 'orca:focus-end',
  focusRespond: 'orca:focus-respond',
  focusSetCheckIns: 'orca:focus-set-check-ins',
  focusSnooze: 'orca:focus-snooze',
  say: 'orca:say',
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
  readonly [IPC.chatView]: { readonly args: readonly []; readonly result: ChatSnapshot };
  readonly [IPC.chatSend]: { readonly args: readonly [string, number?]; readonly result: ChatPageSendResult };
  readonly [IPC.shareGet]: { readonly args: readonly []; readonly result: Share | null };
  readonly [IPC.shareDiscard]: { readonly args: readonly [number]; readonly result: void };
  readonly [IPC.chatStop]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.chatNew]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.chatDeleteAll]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.assistantStatus]: { readonly args: readonly []; readonly result: AssistantStatus };
  readonly [IPC.assistantSaveKey]: { readonly args: readonly [string]; readonly result: SaveKeyResult };
  readonly [IPC.assistantRemoveKey]: { readonly args: readonly []; readonly result: AssistantStatus };
  readonly [IPC.assistantSetRetention]: { readonly args: readonly [RetentionDays]; readonly result: AssistantStatus };
  readonly [IPC.assistantSetModel]: { readonly args: readonly [ChatModel]; readonly result: SetModelResult };
  readonly [IPC.assistantSetProvider]: { readonly args: readonly [ChatProvider]; readonly result: AssistantStatus };
  readonly [IPC.assistantSaveOpenRouterKey]: { readonly args: readonly [string]; readonly result: SaveKeyResult };
  readonly [IPC.assistantRemoveOpenRouterKey]: { readonly args: readonly []; readonly result: AssistantStatus };
  readonly [IPC.assistantOpenRouterModels]: { readonly args: readonly []; readonly result: OpenRouterModelsResult };
  readonly [IPC.assistantSetOpenRouterModel]: { readonly args: readonly [string]; readonly result: SetModelResult };
  readonly [IPC.companionExpand]: { readonly args: readonly [boolean]; readonly result: void };
  readonly [IPC.companionOpenWorld]: { readonly args: readonly [WorldRoute]; readonly result: void };
  readonly [IPC.voiceStatus]: { readonly args: readonly []; readonly result: VoiceStatus };
  readonly [IPC.voiceSetEnabled]: { readonly args: readonly [boolean]; readonly result: void };
  readonly [IPC.voiceDownload]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceCancelDownload]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceListen]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceFinish]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceCancel]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceMicrophoneFailed]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceSetRate]: { readonly args: readonly [number]; readonly result: void };
  readonly [IPC.voiceSetInterrupt]: { readonly args: readonly [boolean]; readonly result: void };
  readonly [IPC.voiceSetWake]: { readonly args: readonly [boolean]; readonly result: void };
  readonly [IPC.voicePauseWake]: { readonly args: readonly [boolean]; readonly result: void };
  readonly [IPC.voiceDownloadWake]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceCancelWakeDownload]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.voiceChooseInput]: { readonly args: readonly [VoiceDevice | null]; readonly result: void };
  readonly [IPC.voiceTest]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.contextSetMode]: { readonly args: readonly [Mode | null]; readonly result: SetModeResult };
  readonly [IPC.contextSet]: { readonly args: readonly [PrivacyFlag, boolean]; readonly result: void };
  readonly [IPC.contextPause]: { readonly args: readonly [PauseScope, PauseChoice]; readonly result: void };
  readonly [IPC.contextResume]: { readonly args: readonly [PauseScope]; readonly result: void };
  readonly [IPC.contextClearLog]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.memoryList]: { readonly args: readonly []; readonly result: readonly Memory[] };
  readonly [IPC.memoryEdit]: { readonly args: readonly [number, string]; readonly result: MemoryEditResult };
  readonly [IPC.memoryRemove]: { readonly args: readonly [number]; readonly result: void };
  readonly [IPC.memoryUndo]: { readonly args: readonly [number]; readonly result: void };
  readonly [IPC.memoryForgetAll]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.focusStart]: { readonly args: readonly [number | null]; readonly result: void };
  readonly [IPC.focusEnd]: { readonly args: readonly []; readonly result: void };
  readonly [IPC.focusRespond]: { readonly args: readonly [number, LineAction]; readonly result: void };
  readonly [IPC.focusSetCheckIns]: { readonly args: readonly [CheckInPatch]; readonly result: void };
  readonly [IPC.focusSnooze]: { readonly args: readonly [SnoozeChoice]; readonly result: void };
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
  /** One microphone frame of `VOICE_FRAME` samples, from the companion while the microphone is open. Main passes it on only for `utterance`, `interrupt` and `wake-word`, and drops it otherwise. */
  readonly [IPC.voiceAudio]: Float32Array;
  /** The companion finished playing this utterance, or main told it to drop the queue. */
  readonly [IPC.voicePlayed]: number;
  readonly [IPC.voiceDevices]: readonly VoiceDevice[];
  /** How loud the last frame was, 0 to 1, from her page while a microphone test runs. */
  readonly [IPC.voiceLevel]: number;
}

/** Messages from main to a window. They arrive in the order main sent them. */
export interface IpcEvents {
  readonly [IPC.stateChanged]: StateChange;
  readonly [IPC.stateAck]: StateAck;
  readonly [IPC.activityRelay]: ActivityRecord;
  /** The pending reminders, after any change from any window or from main itself (fired, snoozed). */
  readonly [IPC.remindersChanged]: readonly Reminder[];
  readonly [IPC.navigate]: WorldRoute;
  readonly [IPC.chatEvent]: ChatEvent;
  readonly [IPC.voiceChanged]: VoiceStatus;
  /** Only the companion receives these: it plays them. */
  readonly [IPC.voiceSpeech]: VoiceSpeech;
  /** The level main relays while a microphone test runs. A number only. */
  readonly [IPC.voiceLevelChanged]: number;
  readonly [IPC.say]: Said;
  /** The text waiting from VS Code, or null when none waits. */
  readonly [IPC.shareChanged]: Share | null;
  readonly [IPC.memoryChanged]: readonly Memory[];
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

/** Text chat with her. Main runs the conversation; pages send text and follow its events. */
export interface ChatLink {
  view(): Promise<ChatSnapshot>;
  /** `shareId` is the id of the text from VS Code the person saw waiting; it goes with this message, and only if it still waits. */
  send(text: string, shareId?: number): Promise<ChatPageSendResult>;
  stop(): Promise<void>;
  /** Starts an empty conversation. The old one stays stored until retention deletes it. */
  newChat(): Promise<void>;
  deleteAll(): Promise<void>;
  onEvent(listener: (event: ChatEvent) => void): () => void;
}

/** Text VS Code handed over, waiting for the person to send or discard it. It is held in main's memory and never stored. */
export interface ShareLink {
  pending(): Promise<Share | null>;
  discard(id: number): Promise<void>;
  onChange(listener: (pending: Share | null) => void): () => void;
}

/** Chat settings. A pasted key goes to main once, encrypted with the OS keyring, and is never sent back. */
export interface AssistantLink {
  status(): Promise<AssistantStatus>;
  saveKey(key: string): Promise<SaveKeyResult>;
  removeKey(): Promise<AssistantStatus>;
  setRetention(days: RetentionDays): Promise<AssistantStatus>;
  setModel(model: ChatModel): Promise<SetModelResult>;
  /** Switches who answers. A switch starts a new chat. */
  setProvider(provider: ChatProvider): Promise<AssistantStatus>;
  saveOpenRouterKey(key: string): Promise<SaveKeyResult>;
  removeOpenRouterKey(): Promise<AssistantStatus>;
  /** Asks OpenRouter for its free models that take tools. Main asks only when this is called. */
  openRouterModels(): Promise<OpenRouterModelsResult>;
  /** Picks a model from the list main last fetched; any other id is refused, so only a free model can be picked. */
  setOpenRouterModel(id: string): Promise<SetModelResult>;
}

/** The companion window's own controls. */
export interface CompanionLink {
  /** Grows her window into the chat, or back. Only her own page may ask. */
  setExpanded(expanded: boolean): Promise<void>;
  /** Brings the world window to one of its pages, as for "Set up voice". Only her own page may ask. */
  openWorld(route: WorldRoute): Promise<void>;
}

/**
 * Talking to her. Speech is turned into text and back on this computer by a process main runs; pages only
 * capture microphone frames while main's status says the microphone is open, and play the audio main sends. Main owns every state.
 */
export interface VoiceLink {
  status(): Promise<VoiceStatus>;
  /** Voice is off until this is called. Turning it on starts her speech process; turning it off ends it. */
  setEnabled(enabled: boolean): Promise<void>;
  /** Fetches every model still missing, one after another. */
  download(): Promise<void>;
  cancelDownload(): Promise<void>;
  /** The person's press: she listens for one utterance. */
  listen(): Promise<void>;
  /** Stops listening and transcribes what was heard now. */
  finish(): Promise<void>;
  /** Stops listening, speaking and the chat turn. */
  cancel(): Promise<void>;
  /** The page could not open the microphone. */
  microphoneFailed(): Promise<void>;
  setRate(rate: number): Promise<void>;
  /** Off until turned on. While on and she speaks, her page holds the microphone so speaking over her stops her. A change that cannot be saved still applies, until ORCA quits, and `unsaved.interrupt` says so. */
  setInterrupt(on: boolean): Promise<void>;
  /** Off until turned on. While on, voice is on, the model is installed and she is ready, her page holds the microphone for "Hey Orca". A change that cannot be saved still applies, until ORCA quits, and `unsaved.wake` says so. */
  setWake(on: boolean): Promise<void>;
  /** Pauses or resumes the wake word without turning its switch off. The pause lasts until resumed, across restarts, unless it cannot be saved, when it lasts until ORCA quits and `unsaved.wakePaused` says so. */
  pauseWake(paused: boolean): Promise<void>;
  /** Fetches the keyword spotter, which is a separate approval from the three speech models. */
  downloadWake(): Promise<void>;
  cancelWakeDownload(): Promise<void>;
  chooseInput(device: VoiceDevice | null): Promise<void>;
  /** Opens the microphone for a few seconds and reports its level. Keeps nothing. */
  testMicrophone(): Promise<void>;
  /** Her page only: the devices it saw, as ids and labels. */
  reportDevices(devices: readonly VoiceDevice[]): void;
  /** Her page only: how loud the last frame was, 0 to 1. Main relays it only while a test runs. */
  reportLevel(level: number): void;
  onLevel(listener: (level: number) => void): () => void;
  /** One frame of `VOICE_FRAME` samples at `VOICE_SAMPLE_RATE`. Main passes it on only for `utterance`, `interrupt` and `wake-word`, and drops it otherwise. */
  pushAudio(samples: Float32Array): void;
  /** The utterance finished playing, or its queue was dropped. */
  played(utterance: number): void;
  onChange(listener: (status: VoiceStatus) => void): () => void;
  onSpeech(listener: (speech: VoiceSpeech) => void): () => void;
}

/** Writes only: pages read the mode, the context log and the privacy settings as main-owned shared keys through `storage`. */
export interface ContextLink {
  /** The source is the window that asked, as main sees it: a page cannot name one. */
  setMode(mode: Mode | null): Promise<SetModeResult>;
  set(flag: PrivacyFlag, on: boolean): Promise<void>;
  pause(scope: PauseScope, choice: PauseChoice): Promise<void>;
  resume(scope: PauseScope): Promise<void>;
  clearLog(): Promise<void>;
}

/**
 * Writes only: pages read the session, the check-in settings and her waiting line as main-owned shared keys (`orca.focus`,
 * `orca.check-ins`, `orca.focus-line`) through `storage`. Main parses every argument, and a window can name no source.
 */
export interface FocusLink {
  /** Whole minutes from 5 to 180, or null for until-I-stop. Replaces a running session. */
  start(minutes: number | null): Promise<void>;
  end(): Promise<void>;
  /** A button on her line; `lineId` is the line's `id`, so an answer to a line that is gone does nothing. */
  respond(lineId: number, action: LineAction): Promise<void>;
  setCheckIns(patch: CheckInPatch): Promise<void>;
  snooze(choice: SnoozeChoice): Promise<void>;
}

/**
 * Main is the only writer, and only her `remember` tool adds a memory; pages see, edit and delete. Pausing memory and the mood-guess switch are on `ContextLink`.
 * `edit`, `remove` and `forgetAll` end the current conversation, whose notes may list the memory; `undo` keeps it.
 */
export interface MemoryLink {
  list(): Promise<readonly Memory[]>;
  /** Checked as a save is, so an edit cannot turn a memory into a secret or a health detail. */
  edit(id: number, text: string): Promise<MemoryEditResult>;
  remove(id: number): Promise<void>;
  /** Undo on her chat line, for a memory saved in the conversation still going. */
  undo(id: number): Promise<void>;
  forgetAll(): Promise<void>;
  onChange(listener: (memories: readonly Memory[]) => void): () => void;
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
  readonly chat: ChatLink;
  readonly assistant: AssistantLink;
  readonly companion: CompanionLink;
  readonly voice: VoiceLink;
  readonly context: ContextLink;
  readonly focus: FocusLink;
  readonly memory: MemoryLink;
  readonly share: ShareLink;
  readonly onSay: (listener: (said: Said) => void) => () => void;
}

/** Runtime list of the bridge's keys; the type check below keeps it in step with `OrcaBridge`. */
export const ORCA_BRIDGE_KEYS = ['appInfo', 'storage', 'activity', 'claimOnce', 'startupGreeting', 'reminders', 'shortcut', 'onNavigate', 'chat', 'assistant', 'companion', 'voice', 'context', 'focus', 'memory', 'share', 'onSay'] as const satisfies readonly (keyof OrcaBridge)[];
type MissingBridgeKeys = Exclude<keyof OrcaBridge, (typeof ORCA_BRIDGE_KEYS)[number]>;
export const bridgeKeysAreComplete: MissingBridgeKeys extends never ? true : never = true;

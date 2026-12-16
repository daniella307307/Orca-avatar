import type { ActivityLink, AppInfo, AssistantLink, ChatLink, CompanionLink, ContextLink, FocusLink, MemoryLink, OnceKey, ReminderLink, Said, ShareLink, SharedStorage, ShortcutLink, VoiceLink, WorldRoute } from './contract';

/** Capabilities that exist only inside the Electron shell. */
export interface DesktopCapabilities {
  appInfo(): Promise<AppInfo>;
  /** Persisted stores read and write here instead of localStorage; main is the single writer. */
  readonly storage: SharedStorage;
  /** This window's side of the activity stream every ORCA window shares. */
  readonly activity: ActivityLink;
  claimOnce(key: OnceKey): boolean;
  startupGreeting(): Promise<boolean>;
  /** Reminders main fires with every window closed. A browser tab cannot, so the web build has none. */
  readonly reminders: ReminderLink;
  /** The opt-in GNOME shortcut for `orca --toggle`. */
  readonly shortcut: ShortcutLink;
  onNavigate(listener: (route: WorldRoute) => void): () => void;
  /** Text chat with her. The conversation runs in main, which holds the API credential. */
  readonly chat: ChatLink;
  readonly assistant: AssistantLink;
  readonly companion: CompanionLink;
  /** Talking to her out loud. Speech is processed on this computer; only text goes to Claude, or to OpenRouter if chosen. */
  readonly voice: VoiceLink;
  readonly context: ContextLink;
  /** Focus sessions you start. The session and the check-in settings are shared keys; this only changes them. */
  readonly focus: FocusLink;
  readonly memory: MemoryLink;
  /** Text the VS Code extension handed over, waiting in the chat until the person presses Send. */
  readonly share: ShareLink;
  onSay(listener: (said: Said) => void): () => void;
}

/**
 * What the app can ask of its host. The web build has `kind: 'web'` and no
 * `desktop` member, so UI that needs one checks for it and hides itself.
 */
export type Platform = { readonly kind: 'web' } | { readonly kind: 'desktop'; readonly desktop: DesktopCapabilities };

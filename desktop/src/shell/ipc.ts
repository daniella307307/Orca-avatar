import { app, BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { IPC, WORLD_ROUTES, type IpcInvokes, type IpcSends, type IpcSyncCalls, type OrcaWindow, type WorldRoute } from '../../../src/platform/contract';
import type { Assistant } from '../assistant/assistant';
import type { Reminders } from '../reminders/scheduler';
import type { Peer, StateHub } from '../state/hub';
import type { Voice } from '../voice/controller';
import type { Companion } from './companion';
import type { Keybinding } from './keybinding';
import { isAppUrl } from './navigation';

/** Only our own pages may call in. Anything else is dropped (or, for invoke, gets an error). */
const trusted = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => event.senderFrame !== null && isAppUrl(event.senderFrame.url);

function handle<K extends keyof IpcInvokes>(
  channel: K,
  run: (sender: WebContents, ...args: IpcInvokes[K]['args']) => IpcInvokes[K]['result'] | Promise<IpcInvokes[K]['result']>,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!trusted(event)) throw new Error(`blocked IPC call to ${channel} from an untrusted frame`);
    return run(event.sender, ...(args as unknown as IpcInvokes[K]['args']));
  });
}

/** A synchronous call blocks the page until `returnValue` is set, so it is set on every path. */
function answer<K extends keyof IpcSyncCalls>(channel: K, fallback: IpcSyncCalls[K]['result'], run: (sender: WebContents, ...args: unknown[]) => IpcSyncCalls[K]['result']): void {
  ipcMain.on(channel, (event, ...args) => {
    try {
      event.returnValue = trusted(event) ? run(event.sender, ...args) : fallback;
    } catch (error) {
      console.error(`[orca] ${channel} failed`, error);
      event.returnValue = fallback;
    }
  });
}

/**
 * Payloads arrive as `unknown`: the hub parses them, because a page is outside main's trust boundary.
 * A failure (the database, say) is logged here: thrown out of an `ipcMain` listener it is an uncaught error in main.
 */
function receive<K extends keyof IpcSends>(channel: K, run: (sender: WebContents, payload: unknown) => void): void {
  ipcMain.on(channel, (event, payload: unknown) => {
    try {
      if (trusted(event)) run(event.sender, payload);
    } catch (error) {
      console.error(`[orca] ${channel} failed`, error);
    }
  });
}

export interface IpcDeps {
  readonly hub: StateHub;
  readonly reminders: Reminders;
  readonly keybinding: Keybinding;
  readonly assistant: Assistant;
  readonly companion: Pick<Companion, 'owns' | 'setExpanded' | 'setShown'>;
  readonly voice: Voice;
  readonly openWorld: (route: WorldRoute) => void;
  /** True once per app start, for the companion only. */
  readonly startupGreeting: (sender: WebContents) => boolean;
}

export function registerIpc({ hub, reminders, keybinding, assistant, companion, voice, openWorld, startupGreeting }: IpcDeps): void {
  const connected = new Set<number>();
  const peerOf = (contents: WebContents): Peer => ({
    id: contents.id,
    send: (channel, payload) => {
      if (!contents.isDestroyed()) contents.send(channel, payload);
    },
    shown: () => !contents.isDestroyed() && (BrowserWindow.fromWebContents(contents)?.isVisible() ?? false),
  });
  const windowOf = (sender: WebContents): OrcaWindow => (companion.owns(sender) ? 'companion' : 'world');

  handle(IPC.appInfo, () => ({ name: app.getName(), version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged }));
  handle(IPC.startupGreeting, (sender) => startupGreeting(sender));
  handle(IPC.heldActivity, () => hub.takeHeld());
  // Arguments are typed by the contract but come from a page: the scheduler parses them.
  handle(IPC.remindersList, () => reminders.list());
  handle(IPC.remindersAdd, (_sender, draft) => reminders.add(draft));
  handle(IPC.remindersRemove, (_sender, id) => reminders.remove(id));
  handle(IPC.shortcutStatus, () => keybinding.status());
  // Only the confirmation page calls this, after the person pressed its button.
  handle(IPC.shortcutInstall, (_sender, binding) => keybinding.install(binding));
  handle(IPC.shortcutRemove, () => keybinding.remove());

  // Chat. Answers carry chat views and settings only: no credential is ever part of one.
  handle(IPC.chatView, () => assistant.engine.view());
  handle(IPC.chatSend, (sender, text) => assistant.send(text, { spoken: false, from: windowOf(sender) }));
  handle(IPC.chatStop, () => assistant.engine.stop());
  handle(IPC.chatNew, () => assistant.engine.newChat());
  handle(IPC.chatDeleteAll, () => assistant.engine.deleteAll());
  handle(IPC.assistantStatus, () => assistant.status());
  // The pasted key arrives once and is never sent back: the answer says only whether it was saved.
  handle(IPC.assistantSaveKey, (_sender, key) => assistant.saveKey(key));
  handle(IPC.assistantRemoveKey, () => assistant.removeKey());
  handle(IPC.assistantSetRetention, (_sender, days) => assistant.setRetention(days));
  handle(IPC.assistantSetModel, (_sender, model) => assistant.setModel(model));
  // Only her own page may resize her.
  handle(IPC.companionExpand, (sender, expanded) => {
    if (companion.owns(sender) && typeof expanded === 'boolean') companion.setExpanded(expanded);
  });

  handle(IPC.companionOpenWorld, (sender, route) => {
    if (companion.owns(sender) && WORLD_ROUTES.includes(route)) openWorld(route);
  });

  handle(IPC.voiceStatus, () => voice.status());
  handle(IPC.voiceSetEnabled, (_sender, enabled) => {
    if (typeof enabled === 'boolean') voice.setEnabled(enabled);
  });
  handle(IPC.voiceDownload, () => voice.download());
  handle(IPC.voiceCancelDownload, () => voice.cancelDownload());
  handle(IPC.voiceSetRate, (_sender, rate) => voice.setRate(rate));
  // The world's chat drives the microphone too, but only her page captures it: asked from anywhere else, she is shown first.
  handle(IPC.voiceListen, (sender) => {
    const from = windowOf(sender);
    if (from === 'world') companion.setShown(true);
    voice.listen(from);
  });
  handle(IPC.voiceFinish, () => voice.finish());
  handle(IPC.voiceCancel, () => voice.cancel());
  handle(IPC.voiceMicrophoneFailed, (sender) => {
    if (companion.owns(sender)) voice.microphoneFailed();
  });

  // Null, not empty values: a window that started from empty values would save them over the real ones.
  answer(IPC.stateSnapshot, null, (sender) => {
    // A reload asks again: the hub treats it as the same window starting over.
    if (!connected.has(sender.id)) {
      connected.add(sender.id);
      const id = sender.id;
      sender.once('destroyed', () => {
        connected.delete(id);
        hub.disconnect(id);
      });
    }
    return hub.connect(peerOf(sender));
  });
  answer(IPC.claimOnce, false, (_sender, key) => hub.claimOnce(key));

  receive(IPC.stateWrite, (sender, payload) => hub.write(sender.id, payload));
  receive(IPC.activity, (sender, payload) => hub.activity(sender.id, payload));
  receive(IPC.historyClear, () => hub.clearHistory());
  receive(IPC.voiceAudio, (sender, frame) => {
    if (companion.owns(sender)) voice.audio(frame);
  });
  receive(IPC.voicePlayed, (sender, utterance) => {
    if (companion.owns(sender)) voice.played(utterance);
  });
}

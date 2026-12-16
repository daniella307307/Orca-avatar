import { app, BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { isPauseChoice, isPauseScope, isPrivacyFlag } from '../../../src/context/privacy';
import { IPC, WORLD_ROUTES, type IpcInvokes, type IpcSends, type IpcSyncCalls, type OrcaWindow, type WorldRoute } from '../../../src/platform/contract';
import { parseModeInput, type Context } from '../context/context';
import { isLineAction, isSnoozeChoice, parseCheckInPatch, parseFocusInput } from '../../../src/focus/model';
import type { Focus } from '../focus/focus';
import type { MemoryService } from '../context/memory';
import type { Assistant } from '../assistant/assistant';
import type { VscodeShare } from '../context/vscodeShare';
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
  readonly context: Context;
  readonly focus: Focus;
  readonly memory: MemoryService;
  readonly share: VscodeShare;
  readonly openWorld: (route: WorldRoute) => void;
  /** True once per app start, for the companion only. */
  readonly startupGreeting: (sender: WebContents) => boolean;
}

export function registerIpc({ hub, reminders, keybinding, assistant, companion, voice, context, focus, memory, share, openWorld, startupGreeting }: IpcDeps): void {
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
  // The text from VS Code goes only if its id is the one the page showed waiting; the id comes from a page, so it is checked here.
  handle(IPC.chatSend, (sender, text, shareId) =>
    shareId === undefined ? assistant.send(text, { spoken: false, from: windowOf(sender) }) : assistant.sendWithShare(text, { spoken: false, from: windowOf(sender) }, shareId),
  );
  handle(IPC.shareGet, () => share.pending());
  handle(IPC.shareDiscard, (_sender, id) => {
    if (Number.isSafeInteger(id)) share.discard(id);
  });
  handle(IPC.chatStop, () => assistant.engine.stop());
  handle(IPC.chatNew, () => assistant.engine.newChat());
  handle(IPC.chatDeleteAll, () => assistant.engine.deleteAll());
  handle(IPC.assistantStatus, () => assistant.status());
  // The pasted key arrives once and is never sent back: the answer says only whether it was saved.
  handle(IPC.assistantSaveKey, (_sender, key) => assistant.saveKey(key));
  handle(IPC.assistantRemoveKey, () => assistant.removeKey());
  handle(IPC.assistantSetRetention, (_sender, days) => assistant.setRetention(days));
  handle(IPC.assistantSetModel, (_sender, model) => assistant.setModel(model));
  handle(IPC.assistantSetProvider, (_sender, provider) => assistant.setProvider(provider));
  // Like the Claude key: it arrives once, and the answer says only whether it was saved.
  handle(IPC.assistantSaveOpenRouterKey, (_sender, key) => assistant.saveOpenRouterKey(key));
  handle(IPC.assistantRemoveOpenRouterKey, () => assistant.removeOpenRouterKey());
  handle(IPC.assistantOpenRouterModels, () => assistant.openRouterModels());
  handle(IPC.assistantSetOpenRouterModel, (_sender, id) => assistant.setOpenRouterModel(id));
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
  handle(IPC.voiceSetInterrupt, (_sender, on) => {
    if (typeof on === 'boolean') voice.setInterrupt(on);
  });
  handle(IPC.voiceSetWake, (_sender, on) => {
    if (typeof on === 'boolean') voice.setWake(on);
  });
  handle(IPC.voicePauseWake, (_sender, paused) => {
    if (typeof paused === 'boolean') voice.pauseWake(paused);
  });
  handle(IPC.voiceDownloadWake, () => voice.downloadWake());
  handle(IPC.voiceCancelWakeDownload, () => voice.cancelDownload());
  handle(IPC.voiceChooseInput, (_sender, device) => voice.chooseInput(device));
  handle(IPC.voiceTest, () => voice.test());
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

  // The window that asked is named by main from the sender, never by the page.
  handle(IPC.contextSetMode, (sender, mode) => {
    const parsed = parseModeInput(mode);
    return parsed === null ? { ok: true, state: context.mode() } : context.setMode(parsed.mode, companion.owns(sender) ? 'companion' : 'world');
  });

  // Arguments come from a page: anything that is not a known switch, scope or choice does nothing.
  handle(IPC.contextSet, (_sender, flag, on) => {
    if (isPrivacyFlag(flag) && typeof on === 'boolean') context.set(flag, on);
  });
  handle(IPC.contextPause, (_sender, scope, choice) => {
    if (isPauseScope(scope) && isPauseChoice(choice)) context.pause(scope, choice);
  });
  handle(IPC.contextResume, (_sender, scope) => {
    if (isPauseScope(scope)) context.resume(scope);
  });
  handle(IPC.contextClearLog, () => context.clearLog());

  // Arguments come from a page: a length that is not 5 to 180 whole minutes, a button that is not offered, or a setting that is
  // not one of the offered values does nothing. The window that asked is named by main from the sender.
  handle(IPC.focusStart, (sender, minutes) => {
    const parsed = parseFocusInput(minutes);
    if (parsed !== null) focus.start(parsed.minutes, windowOf(sender));
  });
  handle(IPC.focusEnd, (sender) => focus.end(windowOf(sender)));
  handle(IPC.focusRespond, (sender, lineId, action) => {
    if (Number.isSafeInteger(lineId) && isLineAction(action)) focus.respond(lineId, action, windowOf(sender));
  });
  handle(IPC.focusSetCheckIns, (_sender, patch) => focus.setCheckIns(parseCheckInPatch(patch)));
  handle(IPC.focusSnooze, (_sender, choice) => {
    if (isSnoozeChoice(choice)) focus.snooze(choice);
  });

  handle(IPC.memoryList, () => memory.list());
  handle(IPC.memoryEdit, (_sender, id, text) => (Number.isSafeInteger(id) && typeof text === 'string' ? memory.edit(id, text) : { ok: false, error: 'not-found' }));
  handle(IPC.memoryRemove, (_sender, id) => {
    if (Number.isSafeInteger(id)) memory.remove(id);
  });
  handle(IPC.memoryUndo, (_sender, id) => {
    if (Number.isSafeInteger(id)) memory.undo(id);
  });
  handle(IPC.memoryForgetAll, () => memory.forgetAll());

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
  receive(IPC.voiceDevices, (sender, devices) => {
    if (companion.owns(sender)) voice.devices(devices);
  });
  receive(IPC.voiceLevel, (sender, level) => {
    if (companion.owns(sender)) voice.level(level);
  });
  receive(IPC.voicePlayed, (sender, utterance) => {
    if (companion.owns(sender)) voice.played(utterance);
  });
}

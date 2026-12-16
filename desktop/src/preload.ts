import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type IpcEvents, type IpcInvokes, type IpcSends, type IpcSyncCalls, type OrcaBridge } from '../../src/platform/contract';
import { createReplica } from '../../src/platform/replica';

// A sandboxed preload may only require 'electron', so this file is bundled into one CommonJS file.
const invoke = <K extends keyof IpcInvokes>(channel: K, ...args: IpcInvokes[K]['args']): Promise<IpcInvokes[K]['result']> =>
  ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokes[K]['result']>;
const sendSync = <K extends keyof IpcSyncCalls>(channel: K, ...args: IpcSyncCalls[K]['args']): IpcSyncCalls[K]['result'] =>
  ipcRenderer.sendSync(channel, ...args) as IpcSyncCalls[K]['result'];
const send = <K extends keyof IpcSends>(channel: K, payload: IpcSends[K]): void => ipcRenderer.send(channel, payload);
const on = <K extends keyof IpcEvents>(channel: K, listener: (payload: IpcEvents[K]) => void): (() => void) => {
  const wrapped = (_event: Electron.IpcRendererEvent, payload: IpcEvents[K]) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => void ipcRenderer.removeListener(channel, wrapped);
};

// Taken before any page script runs, so the page's stores hydrate from it at import time, as they would from localStorage.
const replica = createReplica(sendSync(IPC.stateSnapshot), (write) => send(IPC.stateWrite, write));
on(IPC.stateChanged, (change) => replica.applyRemote(change));
on(IPC.stateAck, (ack) => replica.acknowledge(ack));

const bridge: OrcaBridge = {
  appInfo: () => invoke(IPC.appInfo),
  storage: {
    getItem: (key) => replica.getItem(key),
    setItem: (key, value) => replica.setItem(key, value),
    removeItem: (key) => replica.removeItem(key),
    onChange: (listener) => replica.onChange(listener),
  },
  activity: {
    send: (record) => send(IPC.activity, record),
    onRelay: (listener) => on(IPC.activityRelay, listener),
    clearHistory: () => send(IPC.historyClear, null),
    takeHeld: () => invoke(IPC.heldActivity),
  },
  claimOnce: (key) => sendSync(IPC.claimOnce, key),
  startupGreeting: () => invoke(IPC.startupGreeting),
  reminders: {
    list: () => invoke(IPC.remindersList),
    add: (reminder) => invoke(IPC.remindersAdd, reminder),
    remove: (id) => invoke(IPC.remindersRemove, id),
    onChange: (listener) => on(IPC.remindersChanged, listener),
  },
  shortcut: {
    status: () => invoke(IPC.shortcutStatus),
    install: (binding) => invoke(IPC.shortcutInstall, binding),
    remove: () => invoke(IPC.shortcutRemove),
  },
  onNavigate: (listener) => on(IPC.navigate, listener),
  chat: {
    view: () => invoke(IPC.chatView),
    send: (text, shareId) => invoke(IPC.chatSend, text, shareId),
    stop: () => invoke(IPC.chatStop),
    newChat: () => invoke(IPC.chatNew),
    deleteAll: () => invoke(IPC.chatDeleteAll),
    onEvent: (listener) => on(IPC.chatEvent, listener),
  },
  assistant: {
    status: () => invoke(IPC.assistantStatus),
    saveKey: (key) => invoke(IPC.assistantSaveKey, key),
    removeKey: () => invoke(IPC.assistantRemoveKey),
    setRetention: (days) => invoke(IPC.assistantSetRetention, days),
    setModel: (model) => invoke(IPC.assistantSetModel, model),
    setProvider: (provider) => invoke(IPC.assistantSetProvider, provider),
    saveOpenRouterKey: (key) => invoke(IPC.assistantSaveOpenRouterKey, key),
    removeOpenRouterKey: () => invoke(IPC.assistantRemoveOpenRouterKey),
    openRouterModels: () => invoke(IPC.assistantOpenRouterModels),
    setOpenRouterModel: (id) => invoke(IPC.assistantSetOpenRouterModel, id),
  },
  companion: {
    setExpanded: (expanded) => invoke(IPC.companionExpand, expanded),
    openWorld: (route) => invoke(IPC.companionOpenWorld, route),
  },
  voice: {
    status: () => invoke(IPC.voiceStatus),
    setEnabled: (enabled) => invoke(IPC.voiceSetEnabled, enabled),
    download: () => invoke(IPC.voiceDownload),
    cancelDownload: () => invoke(IPC.voiceCancelDownload),
    listen: () => invoke(IPC.voiceListen),
    finish: () => invoke(IPC.voiceFinish),
    cancel: () => invoke(IPC.voiceCancel),
    microphoneFailed: () => invoke(IPC.voiceMicrophoneFailed),
    setRate: (rate) => invoke(IPC.voiceSetRate, rate),
    setInterrupt: (on) => invoke(IPC.voiceSetInterrupt, on),
    setWake: (on) => invoke(IPC.voiceSetWake, on),
    pauseWake: (paused) => invoke(IPC.voicePauseWake, paused),
    downloadWake: () => invoke(IPC.voiceDownloadWake),
    cancelWakeDownload: () => invoke(IPC.voiceCancelWakeDownload),
    chooseInput: (device) => invoke(IPC.voiceChooseInput, device),
    testMicrophone: () => invoke(IPC.voiceTest),
    reportDevices: (devices) => send(IPC.voiceDevices, devices),
    reportLevel: (level) => send(IPC.voiceLevel, level),
    onLevel: (listener) => on(IPC.voiceLevelChanged, listener),
    pushAudio: (samples) => send(IPC.voiceAudio, samples),
    played: (utterance) => send(IPC.voicePlayed, utterance),
    onChange: (listener) => on(IPC.voiceChanged, listener),
    onSpeech: (listener) => on(IPC.voiceSpeech, listener),
  },
  context: {
    setMode: (mode) => invoke(IPC.contextSetMode, mode),
    set: (flag, on) => invoke(IPC.contextSet, flag, on),
    pause: (scope, choice) => invoke(IPC.contextPause, scope, choice),
    resume: (scope) => invoke(IPC.contextResume, scope),
    clearLog: () => invoke(IPC.contextClearLog),
  },
  focus: {
    start: (minutes) => invoke(IPC.focusStart, minutes),
    end: () => invoke(IPC.focusEnd),
    respond: (lineId, action) => invoke(IPC.focusRespond, lineId, action),
    setCheckIns: (patch) => invoke(IPC.focusSetCheckIns, patch),
    snooze: (choice) => invoke(IPC.focusSnooze, choice),
  },
  memory: {
    list: () => invoke(IPC.memoryList),
    edit: (id, text) => invoke(IPC.memoryEdit, id, text),
    remove: (id) => invoke(IPC.memoryRemove, id),
    undo: (id) => invoke(IPC.memoryUndo, id),
    forgetAll: () => invoke(IPC.memoryForgetAll),
    onChange: (listener) => on(IPC.memoryChanged, listener),
  },
  share: {
    pending: () => invoke(IPC.shareGet),
    discard: (id) => invoke(IPC.shareDiscard, id),
    onChange: (listener) => on(IPC.shareChanged, listener),
  },
  onSay: (listener) => on(IPC.say, listener),
};

contextBridge.exposeInMainWorld('orca', bridge);

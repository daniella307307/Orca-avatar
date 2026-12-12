import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type IpcInvokes, type OrcaBridge } from '../../src/platform/contract';

// A sandboxed preload may only require 'electron', so this file is bundled into one CommonJS file.
const invoke = <K extends keyof IpcInvokes>(channel: K, ...args: IpcInvokes[K]['args']): Promise<IpcInvokes[K]['result']> =>
  ipcRenderer.invoke(channel, ...args) as Promise<IpcInvokes[K]['result']>;

const bridge: OrcaBridge = {
  appInfo: () => invoke(IPC.appInfo),
};

contextBridge.exposeInMainWorld('orca', bridge);

import { app, ipcMain } from 'electron';
import { IPC, type IpcInvokes } from '../../../src/platform/contract';
import { isAppUrl } from './navigation';

/** Registers one typed channel. Only our own pages may call in; any other frame gets an error. */
function handle<K extends keyof IpcInvokes>(
  channel: K,
  run: (...args: IpcInvokes[K]['args']) => IpcInvokes[K]['result'] | Promise<IpcInvokes[K]['result']>,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (event.senderFrame === null || !isAppUrl(event.senderFrame.url)) throw new Error(`blocked IPC call to ${channel} from an untrusted frame`);
    return run(...(args as unknown as IpcInvokes[K]['args']));
  });
}

export function registerIpc(): void {
  handle(IPC.appInfo, () => ({ name: app.getName(), version: app.getVersion(), electron: process.versions.electron, packaged: app.isPackaged }));
}

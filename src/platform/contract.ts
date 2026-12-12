/**
 * The one typed contract between the Electron preload, the main process and the
 * renderer. It holds types and string constants only, so every side can import it.
 * Add a capability here first; the preload, main and web code then fail to compile
 * until they agree.
 */

export interface AppInfo {
  readonly name: string;
  readonly version: string;
  readonly electron: string;
  /** False when running from a source checkout (`npm run desktop`). */
  readonly packaged: boolean;
}

/** Every IPC channel, named once. */
export const IPC = {
  appInfo: 'orca:app-info',
} as const;

/** Arguments and result of each `ipcRenderer.invoke` channel. */
export interface IpcInvokes {
  readonly [IPC.appInfo]: { readonly args: readonly []; readonly result: AppInfo };
}

/** What the preload exposes as `window.orca`. Nothing else is exposed. */
export interface OrcaBridge {
  readonly appInfo: () => Promise<AppInfo>;
}

/** Runtime list of the bridge's keys; the type check below keeps it in step with `OrcaBridge`. */
export const ORCA_BRIDGE_KEYS = ['appInfo'] as const satisfies readonly (keyof OrcaBridge)[];
type MissingBridgeKeys = Exclude<keyof OrcaBridge, (typeof ORCA_BRIDGE_KEYS)[number]>;
export const bridgeKeysAreComplete: MissingBridgeKeys extends never ? true : never = true;

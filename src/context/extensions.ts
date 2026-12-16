/** Whether each optional extension is doing its job, as main tells the privacy page. Never what it carries. */
export const EXTENSIONS_KEY = 'orca.extensions';

/** `off`: the switch is off or context is paused. `missing`: the switch is on and nothing answers on the bus. */
export type AppExtensionState = 'off' | 'running' | 'missing';

/** `listening`: the socket is open. `failed`: it could not be opened. */
export type VscodeState = 'off' | 'listening' | 'failed';

export interface ExtensionStatus {
  readonly appCategory: AppExtensionState;
  readonly vscode: VscodeState;
}

export const NO_EXTENSIONS: ExtensionStatus = { appCategory: 'off', vscode: 'off' };

export function parseExtensionStatus(raw: string | null): ExtensionStatus {
  try {
    const r = (JSON.parse(raw ?? 'null') ?? {}) as { appCategory?: unknown; vscode?: unknown };
    return {
      appCategory: r.appCategory === 'running' || r.appCategory === 'missing' ? r.appCategory : 'off',
      vscode: r.vscode === 'listening' || r.vscode === 'failed' ? r.vscode : 'off',
    };
  } catch {
    return NO_EXTENSIONS;
  }
}

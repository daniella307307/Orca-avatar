import type { AppInfo } from './contract';

/** Capabilities that exist only inside the Electron shell. */
export interface DesktopCapabilities {
  appInfo(): Promise<AppInfo>;
}

/**
 * What the app can ask of its host. The web build has `kind: 'web'` and no
 * `desktop` member, so UI that needs one checks for it and hides itself.
 * Storage stays `safeLocalStorage` for now (see storage.ts).
 */
export type Platform = { readonly kind: 'web' } | { readonly kind: 'desktop'; readonly desktop: DesktopCapabilities };

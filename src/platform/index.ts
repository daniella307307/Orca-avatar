import type { OrcaBridge } from './contract';
import { desktopPlatform } from './desktop';
import type { Platform } from './platform';
import { webPlatform } from './web';

export type { AppInfo, OrcaBridge } from './contract';
export type { DesktopCapabilities, Platform } from './platform';

declare global {
  interface Window {
    /** Present only in the Electron shell (see desktop/src/preload.ts). */
    orca?: OrcaBridge;
  }
}

/** Picks the implementation by the presence of the preload bridge. */
export function detectPlatform(host: { readonly orca?: OrcaBridge }): Platform {
  return host.orca ? desktopPlatform(host.orca) : webPlatform;
}

export const platform: Platform = detectPlatform(window);

import type { OrcaBridge } from './contract';
import type { Platform } from './platform';

/** Wraps the preload's `window.orca` bridge. */
export function desktopPlatform(bridge: OrcaBridge): Platform {
  return { kind: 'desktop', desktop: { appInfo: () => bridge.appInfo() } };
}

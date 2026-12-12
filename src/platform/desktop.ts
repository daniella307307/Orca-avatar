import type { OrcaBridge } from './contract';
import type { Platform } from './platform';

/** The preload's `window.orca` bridge is the desktop platform. */
export function desktopPlatform(bridge: OrcaBridge): Platform {
  return { kind: 'desktop', desktop: bridge };
}

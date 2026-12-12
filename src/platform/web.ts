import type { Platform } from './platform';

/** The browser build. It has no desktop capabilities, so the platform object has none to offer. */
export const webPlatform: Platform = { kind: 'web' };

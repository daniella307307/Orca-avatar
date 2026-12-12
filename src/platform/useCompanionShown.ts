import { useSyncExternalStore } from 'react';
import { COMPANION_SHOWN_KEY } from './contract';
import { platform } from './index';

const never = () => () => undefined;
const no = () => false;

/** Whether the desktop companion is on screen, so the world does not show her twice. Always false on the web. */
export function useCompanionShown(): boolean {
  return useSyncExternalStore(
    platform.kind === 'desktop' ? subscribe : never,
    platform.kind === 'desktop' ? read : no,
  );
}

const subscribe = (notify: () => void): (() => void) =>
  platform.kind === 'desktop' ? platform.desktop.storage.onChange((key) => key === COMPANION_SHOWN_KEY && notify()) : never();
const read = (): boolean => platform.kind === 'desktop' && platform.desktop.storage.getItem(COMPANION_SHOWN_KEY) === 'true';

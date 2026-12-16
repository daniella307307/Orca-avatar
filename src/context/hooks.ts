import { useMemo } from 'react';
import { useSharedKey } from '../platform/useSharedKey';
import { CONTEXT_LOG_KEY, MODE_KEY, parseContextLog, parseModeState, type ContextEvent, type ModeState } from './model';
import { EXTENSIONS_KEY, parseExtensionStatus, type ExtensionStatus } from './extensions';
import { parsePrivacy, PRIVACY_KEY, type PrivacySettings } from './privacy';

export function useMode(): ModeState {
  const raw = useSharedKey(MODE_KEY);
  return useMemo(() => parseModeState(raw), [raw]);
}

export function useContextLog(): readonly ContextEvent[] {
  const raw = useSharedKey(CONTEXT_LOG_KEY);
  return useMemo(() => parseContextLog(raw), [raw]);
}

export function usePrivacy(): PrivacySettings {
  const raw = useSharedKey(PRIVACY_KEY);
  return useMemo(() => parsePrivacy(raw), [raw]);
}

export function useExtensionStatus(): ExtensionStatus {
  const raw = useSharedKey(EXTENSIONS_KEY);
  return useMemo(() => parseExtensionStatus(raw), [raw]);
}

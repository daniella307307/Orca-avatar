import { useEffect, useMemo, useState } from 'react';
import { useSharedKey } from '../platform/useSharedKey';
import { CHECK_INS_KEY, FOCUS_KEY, FOCUS_LINE_KEY, parseCheckIns, parseFocus, parseFocusLine, type CheckInSettings, type FocusLine, type FocusState } from './model';

export function useFocus(): FocusState {
  const raw = useSharedKey(FOCUS_KEY);
  return useMemo(() => parseFocus(raw), [raw]);
}

export function useCheckIns(): CheckInSettings {
  const raw = useSharedKey(CHECK_INS_KEY);
  return useMemo(() => parseCheckIns(raw), [raw]);
}

/** Her line while it waits for an answer, and only while the session it is about still runs. */
export function useFocusLine(): FocusLine | null {
  const raw = useSharedKey(FOCUS_LINE_KEY);
  const focus = useFocus();
  const line = useMemo(() => parseFocusLine(raw), [raw]);
  return line !== null && focus.state === 'on' && focus.startedAt === line.session ? line : null;
}

/** The clock, refreshed so "18 min left" stays true while a window is open. */
export function useNow(everyMs = 15_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

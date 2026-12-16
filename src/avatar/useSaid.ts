import { useEffect, useState } from 'react';
import { platform } from '../platform';

export const SAID_MS = 5000;

export function useSaid(): string | null {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (platform.kind !== 'desktop') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = platform.desktop.onSay(({ text }) => {
      setSaid(text);
      clearTimeout(timer);
      timer = setTimeout(() => setSaid(null), SAID_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, []);
  return said;
}

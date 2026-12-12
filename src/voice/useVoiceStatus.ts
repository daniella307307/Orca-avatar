import { useEffect, useState } from 'react';
import type { VoiceLink, VoiceStatus } from '../platform/contract';
import { followVoice } from './followVoice';

/** Voice as main says it is now. Null until the first answer, and with no link (the web build). */
export function useVoiceStatus(link: VoiceLink | null): VoiceStatus | null {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => (link ? followVoice(link, setStatus) : undefined), [link]);
  return status;
}

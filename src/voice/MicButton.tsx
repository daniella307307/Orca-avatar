import type { VoiceLink, VoiceStatus } from '../platform/contract';
import { micButton } from './labels';

export interface MicButtonProps {
  readonly voice: VoiceLink;
  readonly status: VoiceStatus | null;
  readonly twinName: string;
  readonly onSetup: () => void;
  readonly className?: string;
}

export function MicButton({ voice, status, twinName, onSetup, className }: MicButtonProps) {
  const mic = status && micButton(status.phase, twinName);
  if (!status || !mic) return null;
  const press = () => {
    if (mic.action === 'listen') void voice.listen();
    else if (mic.action === 'finish') void voice.finish();
    else if (mic.action === 'setup') onSetup();
  };
  return (
    <button type="button" className={className} aria-label={mic.label} title={mic.label} data-phase={status.phase} disabled={mic.action === null} onClick={press}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}

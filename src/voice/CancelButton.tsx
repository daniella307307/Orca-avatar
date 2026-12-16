import { useEffect } from 'react';
import type { VoiceLink, VoiceStatus } from '../platform/contract';
import { cancelButton } from './labels';

export interface CancelButtonProps {
  readonly voice: VoiceLink;
  readonly status: VoiceStatus | null;
  readonly className?: string;
}

function useEscapeAnywhereToCancel(voice: VoiceLink, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
      event.preventDefault();
      void voice.cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voice, active]);
}

export function CancelButton({ voice, status, className }: CancelButtonProps) {
  const control = status && cancelButton(status.phase);
  useEscapeAnywhereToCancel(voice, control !== null);
  if (!control) return null;
  return (
    <button type="button" className={className} aria-label={control.label} title={control.label} onClick={() => void voice.cancel()}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {control.kind === 'cancel' ? <path d="M7 7l10 10M17 7 7 17" /> : <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" />}
      </svg>
    </button>
  );
}

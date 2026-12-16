import type { VoiceStatus } from '../platform/contract';
import { openMicrophone } from './labels';
import m from './MicIndicator.module.css';

export interface MicIndicatorProps {
  readonly status: VoiceStatus | null;
  readonly detail?: boolean;
  readonly className?: string;
}

export function MicIndicator({ status, detail = false, className }: MicIndicatorProps) {
  const open = status && openMicrophone(status);
  if (!open) return null;
  return (
    <div className={`${m.indicator} ${className ?? ''}`} role="status" data-use={open.use} data-testid="microphone-open">
      <p className={m.line}>
        <span className={m.dot} aria-hidden="true" />
        {open.short}
      </p>
      {detail && <p className={m.detail}>{open.long}</p>}
    </div>
  );
}

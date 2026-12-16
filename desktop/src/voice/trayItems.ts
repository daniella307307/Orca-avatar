import type { VoiceStatus } from '../../../src/platform/contract';
import { openMicrophone, unsavedChange } from '../../../src/voice/labels';

export interface VoiceTrayActions {
  openSettings(): void;
  /** Shows her first if she is hidden, then starts listening. */
  startListening(): void;
  /** Stops listening without sending anything, or stops her talking and her reply. */
  cancel(): void;
  pauseWake(paused: boolean): void;
  turnOffWake(): void;
  turnOffInterrupt(): void;
}

export interface VoiceTrayItem {
  readonly label: string;
  readonly click: () => void;
  readonly enabled?: boolean;
}

export function voiceTrayItems(status: Pick<VoiceStatus, 'phase' | 'microphone' | 'startedBy' | 'interrupt' | 'wake' | 'unsaved'>, actions: VoiceTrayActions): readonly VoiceTrayItem[] {
  const { phase, microphone, startedBy, wake } = status;
  const none = () => undefined;
  const items: VoiceTrayItem[] = [{ label: 'Voice…', click: actions.openSettings }];
  const open = openMicrophone({ microphone, startedBy });
  if (open) items.push({ label: open.short, click: none, enabled: false });
  if (open?.use === 'wake-word' || open?.use === 'woken') items.push({ label: 'Pause wake word until I resume', click: () => actions.pauseWake(true) }, { label: 'Turn off wake word', click: actions.turnOffWake });
  if (open?.use === 'interrupt') items.push({ label: 'Turn off interrupting', click: actions.turnOffInterrupt });
  if (wake.on && wake.paused) items.push({ label: status.unsaved.wakePaused ? 'Wake word paused until you resume it or ORCA quits' : 'Wake word paused until you resume it', click: none, enabled: false }, { label: 'Resume wake word', click: () => actions.pauseWake(false) });
  else if (wake.on && wake.contextPaused) items.push({ label: 'Wake word paused with context', click: none, enabled: false });
  for (const setting of ['wake', 'wakePaused', 'interrupt'] as const) {
    const change = unsavedChange(setting, status);
    if (change && (setting !== 'wakePaused' || (wake.on && !wake.paused))) items.push({ label: change.short, click: none, enabled: false });
  }
  if (phase === 'ready') items.push({ label: 'Start listening', click: actions.startListening });
  else if (phase === 'listening' || phase === 'hearing') items.push({ label: 'Stop listening', click: actions.cancel });
  else if (phase === 'speaking') items.push({ label: 'Stop talking', click: actions.cancel });
  return items;
}

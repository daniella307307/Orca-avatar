import type { VoicePhase } from '../../../src/platform/contract';

export interface VoiceTrayActions {
  openSettings(): void;
  /** Shows her first if she is hidden, then starts listening. */
  startListening(): void;
  /** Stops listening without sending anything, or stops her talking and her reply. */
  cancel(): void;
}

export interface VoiceTrayItem {
  readonly label: string;
  readonly click: () => void;
}

export function voiceTrayItems(phase: VoicePhase, actions: VoiceTrayActions): readonly VoiceTrayItem[] {
  const items: VoiceTrayItem[] = [{ label: 'Voice…', click: actions.openSettings }];
  if (phase === 'ready') items.push({ label: 'Start listening', click: actions.startListening });
  else if (phase === 'listening' || phase === 'hearing') items.push({ label: 'Stop listening', click: actions.cancel });
  else if (phase === 'speaking') items.push({ label: 'Stop talking', click: actions.cancel });
  return items;
}

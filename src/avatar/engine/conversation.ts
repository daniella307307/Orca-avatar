import type { VoiceStatus } from '../../platform/contract';
import type { ConversationMode } from './states';

export interface ConversationInput {
  /** Voice as main says it is. Null before the first answer, and in a build with no voice. */
  readonly voice: Pick<VoiceStatus, 'phase' | 'saying'> | null;
  /** A chat turn runs: from `thinking` until `settled`. */
  readonly turnRunning: boolean;
}

/**
 * How she takes part in the conversation, from the two things main tells every window.
 * Her voice wins over everything: while she says a reply the turn is still running, but she is talking, not waiting.
 */
export function conversationMode({ voice, turnRunning }: ConversationInput): ConversationMode | null {
  if (voice?.saying) return 'talking';
  if (voice?.phase === 'listening' || voice?.phase === 'hearing') return 'listening';
  if (voice?.phase === 'transcribing' || turnRunning) return 'thinking';
  return null;
}

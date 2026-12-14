import type { VoiceLink } from '../platform/contract';
import { followVoice } from '../voice/followVoice';
import type { Mouth } from '../voice/lipsync';

/** Her mouth for this frame. `dt` is the seconds since the last one. */
export type MouthSource = (dt: number) => Mouth;

let source: MouthSource | null = null;

/**
 * Where her mouth comes from while she plays real audio. The window that plays her voice sets it for as long
 * as she speaks and clears it after. With none, her mouth comes from her pose.
 */
export const setMouthSource = (next: MouthSource | null): void => {
  source = next;
};

export const mouthSource = (): MouthSource | null => source;

/** Her mouth follows `lips` for as long as main says she is saying a reply. Returns what ends it. */
export function lipSyncWhileSaying(link: VoiceLink, lips: { sample: MouthSource }): () => void {
  const off = followVoice(link, (status) => setMouthSource(status.saying ? lips.sample : null));
  return () => {
    off();
    setMouthSource(null);
  };
}

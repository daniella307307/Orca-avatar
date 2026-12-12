import type { VoiceLink, VoiceStatus } from '../platform/contract';

/**
 * Calls `apply` with voice as main says it is: the status asked for now, then every change. A change that
 * arrives while the answer is on its way is newer than the answer, which is then dropped. Returns what ends it.
 */
export function followVoice(link: VoiceLink, apply: (status: VoiceStatus) => void): () => void {
  let live = true;
  let changed = false;
  const off = link.onChange((status) => {
    changed = true;
    apply(status);
  });
  void link.status().then((first) => {
    if (live && !changed) apply(first);
  });
  return () => {
    live = false;
    off();
  };
}

import type { VoiceLink, VoicePhase, VoiceStatus } from '../platform/contract';
import type { Capture } from './capture';
import { followVoice } from './followVoice';
import type { Playback } from './playback';

export interface SessionDeps {
  readonly link: VoiceLink;
  readonly capture: (push: (frame: Float32Array) => void) => Promise<Capture>;
  readonly playback: Playback;
}

type Microphone = { readonly state: 'closed' } | { readonly state: 'opening'; readonly attempt: number } | { readonly state: 'open'; readonly capture: Capture };

const listens = (phase: VoicePhase) => phase === 'listening' || phase === 'hearing';

export function startVoiceSession({ link, capture, playback }: SessionDeps): () => void {
  let phase: VoicePhase | null = null;
  let microphone: Microphone = { state: 'closed' };
  let attempts = 0;

  function open(): void {
    const attempt = ++attempts;
    microphone = { state: 'opening', attempt };
    capture((frame) => link.pushAudio(frame)).then(
      (opened) => {
        if (microphone.state === 'opening' && microphone.attempt === attempt) microphone = { state: 'open', capture: opened };
        else opened.stop();
      },
      () => {
        if (microphone.state !== 'opening' || microphone.attempt !== attempt) return;
        microphone = { state: 'closed' };
        void link.microphoneFailed();
      },
    );
  }

  function close(): void {
    if (microphone.state === 'open') microphone.capture.stop();
    microphone = { state: 'closed' };
  }

  function follow(status: VoiceStatus): void {
    phase = status.phase;
    if (!listens(status.phase)) close();
    else if (microphone.state === 'closed') open();
    if (status.phase !== 'speaking') playback.drop();
  }

  const offStatus = followVoice(link, follow);
  const offSpeech = link.onSpeech((speech) => {
    if (phase === 'speaking') playback.enqueue(speech);
  });

  return () => {
    offStatus();
    offSpeech();
    close();
    playback.drop();
  };
}

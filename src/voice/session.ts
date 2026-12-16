import type { MicrophoneUse, VoiceDevice, VoiceLink, VoiceStatus } from '../platform/contract';
import type { Capture } from './capture';
import { followVoice } from './followVoice';
import { frameLevel } from './frames';
import type { Playback } from './playback';

export interface CaptureOptions {
  readonly device: string | null;
  readonly devices: (list: readonly VoiceDevice[]) => void;
  readonly ended: () => void;
}

export interface SessionDeps {
  readonly link: VoiceLink;
  readonly capture: (push: (frame: Float32Array) => void, options: CaptureOptions) => Promise<Capture>;
  readonly playback: Playback;
}

type Microphone = { readonly state: 'closed' } | { readonly state: 'opening'; readonly attempt: number } | { readonly state: 'open'; readonly attempt: number; readonly capture: Capture };

/** A level about ten times a second, from frames that arrive about 31 times a second. */
const LEVEL_EVERY = 3;

/**
 * Follows main's status and decides nothing: the microphone is open exactly while the status says it is for something,
 * on the device the status names. What the frames are for is main's too: a test turns them into levels and drops them.
 */
export function startVoiceSession({ link, capture, playback }: SessionDeps): () => void {
  let use: MicrophoneUse = 'none';
  let device: string | null = null;
  let microphone: Microphone = { state: 'closed' };
  let attempts = 0;
  let frames = 0;
  let speaking = false;

  function route(frame: Float32Array): void {
    if (use !== 'test') return link.pushAudio(frame);
    if (frames++ % LEVEL_EVERY === 0) link.reportLevel(frameLevel(frame));
  }

  const current = (attempt: number): Capture | null => (microphone.state === 'open' && microphone.attempt === attempt ? microphone.capture : null);

  function fallBackOrFail(attempt: number): void {
    const lost = current(attempt);
    if (!lost) return;
    if (!lost.onDefault) return reopen(null);
    close();
    void link.microphoneFailed();
  }

  function reportAndReturnToChosen(attempt: number): (list: readonly VoiceDevice[]) => void {
    let seen: readonly VoiceDevice[] | null = null;
    return (list) => {
      link.reportDevices(list);
      const chosenCameBack = seen !== null && device !== null && !seen.some((d) => d.id === device) && list.some((d) => d.id === device);
      seen = list;
      if (chosenCameBack && current(attempt)?.onDefault) reopen(device);
    };
  }

  function open(target: string | null = device): void {
    const attempt = ++attempts;
    microphone = { state: 'opening', attempt };
    frames = 0;
    capture(route, { device: target, devices: reportAndReturnToChosen(attempt), ended: () => fallBackOrFail(attempt) }).then(
      (opened) => {
        if (microphone.state === 'opening' && microphone.attempt === attempt) microphone = { state: 'open', attempt, capture: opened };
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

  function reopen(target: string | null): void {
    close();
    open(target);
  }

  function follow(status: VoiceStatus): void {
    const wanted = status.input.chosen?.id ?? null;
    const moved = wanted !== device;
    use = status.microphone;
    device = wanted;
    speaking = status.phase === 'speaking';
    if (use === 'none') close();
    else if (microphone.state === 'closed') open();
    else if (moved) reopen(wanted);
    if (!speaking) playback.drop();
  }

  const offStatus = followVoice(link, follow);
  const offSpeech = link.onSpeech((speech) => {
    if (speaking) playback.enqueue(speech);
  });

  return () => {
    offStatus();
    offSpeech();
    close();
    playback.drop();
  };
}

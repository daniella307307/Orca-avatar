import { VOICE_SAMPLE_RATE, type VoiceDevice } from '../platform/contract';
import { CAPTURE_PROCESSOR } from './frames';

export interface CaptureDeps {
  readonly workletUrl: string;
  /** One 512-sample frame at 16 kHz. */
  readonly push: (frame: Float32Array) => void;
  readonly device?: string | null;
  readonly devices?: (list: readonly VoiceDevice[]) => void;
  readonly ended?: () => void;
  readonly media?: Pick<MediaDevices, 'getUserMedia'> & Partial<Pick<MediaDevices, 'enumerateDevices' | 'addEventListener' | 'removeEventListener'>>;
  readonly createContext?: (options: AudioContextOptions) => AudioContext;
}

export interface Capture {
  /** Closes the microphone: every track is stopped, so the system's indicator goes out. */
  stop(): void;
  readonly onDefault: boolean;
}

/**
 * Opens the microphone. Echo cancellation, noise suppression and gain control are asked
 * for, and the context is made at 16 kHz so Chromium does the resampling. Rejects when the microphone cannot
 * be opened (refused, or none there), having left nothing open.
 */
export async function startCapture({ workletUrl, push, device = null, devices, ended, media = navigator.mediaDevices, createContext = (o) => new AudioContext(o) }: CaptureDeps): Promise<Capture> {
  const processing = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  let onDefault = device === null;
  const stream = await (device === null
    ? media.getUserMedia({ audio: processing })
    : media.getUserMedia({ audio: { ...processing, deviceId: { exact: device } } }).catch((error: unknown) => {
        if (!(error instanceof DOMException && (error.name === 'OverconstrainedError' || error.name === 'NotFoundError'))) throw error;
        onDefault = true;
        return media.getUserMedia({ audio: processing });
      }));
  let context: AudioContext | null = null;
  let live = true;
  const lost = () => {
    if (!live) return;
    live = false;
    ended?.();
  };
  const report = () => {
    if (!devices || !media.enumerateDevices) return;
    void media.enumerateDevices().then(
      (all) => devices(all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications').map((d) => ({ id: d.deviceId, label: d.label || 'Microphone' }))),
      () => undefined,
    );
  };
  media.addEventListener?.('devicechange', report);
  for (const track of stream.getTracks()) track.addEventListener('ended', lost);
  stream.addEventListener('inactive', lost);
  const close = () => {
    live = false;
    media.removeEventListener?.('devicechange', report);
    stream.removeEventListener('inactive', lost);
    for (const track of stream.getTracks()) {
      track.removeEventListener('ended', lost);
      track.stop();
    }
    if (context && context.state !== 'closed') void context.close();
  };
  try {
    context = createContext({ sampleRate: VOICE_SAMPLE_RATE });
    await context.audioWorklet.addModule(workletUrl);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, CAPTURE_PROCESSOR, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => push(event.data);
    source.connect(node);
    report();
  } catch (error) {
    close();
    throw error;
  }
  return { stop: close, onDefault };
}

import { VOICE_SAMPLE_RATE } from '../platform/contract';
import { CAPTURE_PROCESSOR } from './frames';


export interface CaptureDeps {
  readonly workletUrl: string;
  /** One 512-sample frame at 16 kHz. */
  readonly push: (frame: Float32Array) => void;
  readonly media?: Pick<MediaDevices, 'getUserMedia'>;
  readonly createContext?: (options: AudioContextOptions) => AudioContext;
}

export interface Capture {
  /** Closes the microphone: every track is stopped, so the system's indicator goes out. */
  stop(): void;
}

/**
 * Opens the microphone for one utterance. Echo cancellation, noise suppression and gain control are asked
 * for, and the context is made at 16 kHz so Chromium does the resampling. Rejects when the microphone cannot
 * be opened (refused, or none there), having left nothing open.
 */
export async function startCapture({ workletUrl, push, media = navigator.mediaDevices, createContext = (o) => new AudioContext(o) }: CaptureDeps): Promise<Capture> {
  const stream = await media.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  let context: AudioContext | null = null;
  const close = () => {
    for (const track of stream.getTracks()) track.stop();
    if (context && context.state !== 'closed') void context.close();
  };
  try {
    context = createContext({ sampleRate: VOICE_SAMPLE_RATE });
    await context.audioWorklet.addModule(workletUrl);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, CAPTURE_PROCESSOR, { numberOfInputs: 1, numberOfOutputs: 0, channelCount: 1 });
    node.port.onmessage = (event: MessageEvent<Float32Array>) => push(event.data);
    source.connect(node);
  } catch (error) {
    close();
    throw error;
  }
  return { stop: close };
}

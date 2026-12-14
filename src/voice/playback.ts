import type { VoiceSpeech } from '../platform/contract';

/** A little ahead of now, so the first chunk of a reply is not late by the time it is scheduled. */
const LEAD_SECONDS = 0.05;

export interface PlaybackDeps {
  /** Made the first time speech needs it, so a page that never hears her never opens an audio output. */
  readonly createContext?: () => AudioContext;
  /** Called when the last chunk of an utterance has finished sounding. */
  readonly played: (utterance: number) => void;
}

export interface Playback {
  /** Queues a piece of her voice after what is already queued, with no gap. */
  enqueue(speech: VoiceSpeech): void;
  /** Stops what is sounding and forgets what is queued. Nothing is reported played. */
  drop(): void;
  analyser(): AnalyserNode;
}

interface Utterance {
  pending: number;
  closed: boolean;
}

export function createPlayback({ createContext = () => new AudioContext(), played }: PlaybackDeps): Playback {
  let audio: { readonly context: AudioContext; readonly analyser: AnalyserNode } | null = null;
  const sources = new Set<AudioBufferSourceNode>();
  const utterances = new Map<number, Utterance>();
  let until = 0;

  function output() {
    if (!audio) {
      const context = createContext();
      const analyser = context.createAnalyser();
      // A window long enough to hold a few cycles of a low voice, so the loudness is steady from frame to frame.
      analyser.fftSize = 1024;
      // The lip sync eases the vowel itself. The default 0.8 on top held a vowel's spectrum for about a syllable after its sound.
      analyser.smoothingTimeConstant = 0;
      analyser.connect(context.destination);
      audio = { context, analyser };
    }
    return audio;
  }

  function settle(utterance: number): void {
    const item = utterances.get(utterance);
    if (!item || !item.closed || item.pending > 0) return;
    utterances.delete(utterance);
    played(utterance);
  }

  return {
    enqueue({ utterance, samples, sampleRate, last }) {
      const { context, analyser } = output();
      const item = utterances.get(utterance) ?? { pending: 0, closed: false };
      utterances.set(utterance, item);
      if (context.state === 'suspended') void context.resume();
      if (samples.length > 0) {
        const buffer = context.createBuffer(1, samples.length, sampleRate);
        buffer.getChannelData(0).set(samples);
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(analyser);
        const at = Math.max(until, context.currentTime + LEAD_SECONDS);
        until = at + buffer.duration;
        item.pending++;
        sources.add(source);
        source.onended = () => {
          sources.delete(source);
          source.disconnect();
          item.pending--;
          settle(utterance);
        };
        source.start(at);
      }
      if (last) item.closed = true;
      settle(utterance);
    },
    drop() {
      for (const source of sources) {
        source.onended = null;
        source.stop();
        source.disconnect();
      }
      sources.clear();
      utterances.clear();
      until = 0;
    },
    analyser: () => output().analyser,
  };
}

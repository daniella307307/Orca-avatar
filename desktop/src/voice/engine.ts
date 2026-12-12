import type { EngineConfig } from './protocol';
import { createScriptedEngine } from './scripted';
import { createSherpaEngine } from './sherpa';

export { sherpaVersion } from './sherpa';

export interface EngineEvents {
  speechStart(): void;
  speechEnd(): void;
  /** One per listening session, empty when nothing was heard. */
  transcript(text: string): void;
  chunk(chunk: { readonly utterance: number; readonly samples: Float32Array; readonly sampleRate: number; readonly last: boolean }): void;
  /** The audio could not be turned into text. No transcript follows. */
  listenFailed(message: string): void;
  /** A sentence could not be made into speech. The queue goes on with the next. */
  speakFailed(utterance: number, message: string): void;
}

export interface SpeechEngine {
  /** Starts a listening session, forgetting audio from before. */
  listen(): void;
  /** One `VOICE_FRAME` of microphone audio. */
  accept(frame: Float32Array): void;
  /** Ends the session now. A transcript follows, empty if nothing was heard. */
  finish(): void;
  /** Ends the session and drops what was heard. No transcript follows. */
  abort(): void;
  /** Queues a sentence. Sentences are made one at a time, in the order given. */
  speak(utterance: number, text: string, speed: number): void;
  /** Stops the sentence being made and drops every one queued. */
  silence(): void;
}

export async function createSpeechEngine(config: EngineConfig, events: EngineEvents): Promise<SpeechEngine> {
  return config.kind === 'scripted' ? createScriptedEngine(config, events) : createSherpaEngine(config, events);
}

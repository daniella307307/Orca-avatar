import type { EngineConfig, WakeConfig, WatchUse } from './protocol';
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
  /** Speech lasted long enough while she talked. The engine has stopped watching. */
  bargeIn(): void;
  /** The wake word was heard. The engine has stopped watching. */
  wakeHeard(): void;
  /** The wake-word watch could not start, so nothing listens. */
  watchFailed(message: string): void;
}

export interface SpeechEngine {
  /** Starts a listening session, forgetting audio from before. With `carry`, it begins with the frames that interrupted her. */
  listen(carry: boolean): void;
  /** Frames go to the named detector and nothing else, or to nothing. Never keeps audio past the watch, except the few frames `carry` uses. */
  watch(use: WatchUse | null, wake: WakeConfig | null): void;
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

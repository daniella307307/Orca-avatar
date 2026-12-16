import type { EngineEvents, SpeechEngine } from './engine';
import type { EngineConfig, WatchUse } from './protocol';
import { createInterruptWatch } from './watch';

export const SPEECH_RMS = 0.02;
export const START_FRAMES = 3;
export const END_FRAMES = 12;
export const WAKE_FRAMES = 10;

export const SCRIPTED_RATE = 24_000;
export const MS_PER_CHARACTER = 30;
const TONE_HZ = 440;
const CHUNKS = 3;

const rms = (frame: Float32Array): number => Math.sqrt(frame.reduce((sum, x) => sum + x * x, 0) / (frame.length || 1));

function tone(length: number, from: number): Float32Array {
  const fade = Math.floor(SCRIPTED_RATE * 0.005);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const at = from + i;
    out[i] = 0.2 * Math.sin((2 * Math.PI * TONE_HZ * at) / SCRIPTED_RATE) * Math.min(1, i / fade, (length - i) / fade);
  }
  return out;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createScriptedEngine(config: Extract<EngineConfig, { kind: 'scripted' }>, events: EngineEvents): SpeechEngine {
  let listening = false;
  let loud = 0;
  let quiet = 0;
  let speaking = false;
  let told = 0;
  let speechRun = 0;
  let queue: Promise<void> = Promise.resolve();
  let watching: WatchUse | null = null;
  let wakeRun = 0;
  const interrupt = createInterruptWatch();
  let carried: readonly Float32Array[] = [];

  const said = () => config.transcripts[told++ % config.transcripts.length]!;

  function end(heard: boolean): void {
    listening = false;
    if (heard) events.speechEnd();
    events.transcript(heard ? said() : '');
  }

  function watched(frame: Float32Array): void {
    if (watching === 'interrupt') {
      if (interrupt.push(frame, (f) => rms(f) >= SPEECH_RMS)) {
        carried = interrupt.lastFrames();
        watching = null;
        events.bargeIn();
      }
      return;
    }
    wakeRun = rms(frame) >= SPEECH_RMS ? wakeRun + 1 : 0;
    if (wakeRun >= WAKE_FRAMES) {
      watching = null;
      events.wakeHeard();
    }
  }

  const engine: SpeechEngine = {
    listen(carry) {
      const frames = carry ? carried : [];
      watching = null;
      interrupt.clear();
      carried = [];
      listening = true;
      loud = 0;
      quiet = 0;
      speaking = false;
      for (const frame of frames) engine.accept(frame);
    },
    watch(use) {
      watching = use;
      wakeRun = 0;
      interrupt.clear();
      carried = [];
    },
    accept(frame) {
      if (!listening) return watching === null ? undefined : watched(frame);
      if (rms(frame) >= SPEECH_RMS) {
        quiet = 0;
        if (!speaking && ++loud >= START_FRAMES) {
          speaking = true;
          events.speechStart();
        }
      } else {
        loud = speaking ? loud : 0;
        if (speaking && ++quiet >= END_FRAMES) end(true);
      }
    },
    finish() {
      if (listening) end(speaking);
    },
    abort() {
      listening = false;
      speaking = false;
      carried = [];
    },
    speak(utterance, text, speed) {
      const mine = speechRun;
      queue = queue.then(async () => {
        if (mine !== speechRun) return;
        const total = Math.max(CHUNKS, Math.round((text.length * MS_PER_CHARACTER * SCRIPTED_RATE) / 1000 / speed));
        const size = Math.ceil(total / CHUNKS);
        for (let at = 0; at < total; at += size) {
          events.chunk({ utterance, samples: tone(Math.min(size, total - at), at), sampleRate: SCRIPTED_RATE, last: false });
          await pause(5);
          if (mine !== speechRun) return;
        }
        events.chunk({ utterance, samples: new Float32Array(0), sampleRate: SCRIPTED_RATE, last: true });
      });
    },
    silence() {
      speechRun++;
    },
  };
  return engine;
}

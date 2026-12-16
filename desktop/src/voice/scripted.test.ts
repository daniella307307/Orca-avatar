// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_FRAME } from '../../../src/platform/contract';
import { createSpeechEngine, type EngineEvents } from './engine';
import { END_FRAMES, MS_PER_CHARACTER, SCRIPTED_RATE, START_FRAMES, WAKE_FRAMES } from './scripted';
import { INTERRUPT_GRACE_FRAMES, INTERRUPT_MIN_FRAMES } from './watch';

type Seen = string;
function setup(transcripts: string[] = ['What should I wear today?']) {
  const seen: Seen[] = [];
  const chunks: { utterance: number; length: number; sampleRate: number; last: boolean }[] = [];
  const events: EngineEvents = {
    speechStart: () => void seen.push('start'),
    speechEnd: () => void seen.push('end'),
    transcript: (text) => void seen.push(`transcript:${text}`),
    chunk: (c) => void chunks.push({ utterance: c.utterance, length: c.samples.length, sampleRate: c.sampleRate, last: c.last }),
    listenFailed: (m) => void seen.push(`listen-failed:${m}`),
    speakFailed: (u, m) => void seen.push(`speak-failed:${u}:${m}`),
    bargeIn: () => void seen.push('barge-in'),
    wakeHeard: () => void seen.push('wake-heard'),
    watchFailed: (m) => void seen.push(`watch-failed:${m}`),
  };
  const engine = createSpeechEngine({ kind: 'scripted', transcripts }, events);
  return { engine, seen, chunks };
}

const loud = () => Float32Array.from({ length: VOICE_FRAME }, (_, i) => 0.3 * Math.sin(i / 3));
const quiet = () => new Float32Array(VOICE_FRAME);
const feed = (engine: Awaited<ReturnType<typeof createSpeechEngine>>, frames: Float32Array[]) => frames.forEach((f) => engine.accept(f));
const repeat = (make: () => Float32Array, n: number) => Array.from({ length: n }, make);
const settled = () => new Promise((resolve) => setTimeout(resolve, 60));

describe('the scripted engine hearing', () => {
  it('reports speech starting, then ending after a pause, then the next scripted transcript', async () => {
    const { engine: made, seen } = setup(['one', 'two']);
    const engine = await made;
    for (const expected of ['one', 'two']) {
      engine.listen(false);
      feed(engine, [...repeat(quiet, 5), ...repeat(loud, START_FRAMES + 10), ...repeat(quiet, END_FRAMES)]);
      expect(seen.splice(0)).toEqual(['start', 'end', `transcript:${expected}`]);
    }
    engine.listen(false);
    feed(engine, [...repeat(loud, START_FRAMES), ...repeat(quiet, END_FRAMES)]);
    expect(seen).toEqual(['start', 'end', 'transcript:one']);
  });

  it('does not take a click for speech, nor a short pause for its end', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.listen(false);
    feed(engine, [...repeat(loud, START_FRAMES - 1), ...repeat(quiet, 30)]);
    expect(seen).toEqual([]);
    feed(engine, [...repeat(loud, START_FRAMES), ...repeat(quiet, END_FRAMES - 1), ...repeat(loud, 4)]);
    expect(seen).toEqual(['start']);
    feed(engine, repeat(quiet, END_FRAMES));
    expect(seen).toEqual(['start', 'end', 'transcript:What should I wear today?']);
  });

  it('finishes on request: the words if speech began, an empty transcript if not', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.listen(false);
    feed(engine, repeat(loud, START_FRAMES + 2));
    engine.finish();
    expect(seen).toEqual(['start', 'end', 'transcript:What should I wear today?']);

    seen.length = 0;
    engine.listen(false);
    feed(engine, repeat(quiet, 10));
    engine.finish();
    expect(seen).toEqual(['transcript:']);
  });

  it('reports nothing after abort, and nothing for audio when not listening', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    feed(engine, repeat(loud, 20));
    engine.listen(false);
    feed(engine, repeat(loud, START_FRAMES + 1));
    engine.abort();
    feed(engine, repeat(quiet, END_FRAMES * 2));
    engine.finish();
    expect(seen).toEqual(['start']);
  });
});

describe('the scripted engine speaking', () => {
  it('makes about 30 ms of tone per character in three chunks, then closes the sentence', async () => {
    const { engine: made, chunks } = setup();
    const engine = await made;
    const text = 'You said: hello there.';
    engine.speak(7, text, 1);
    await settled();
    expect(chunks.map((c) => c.last)).toEqual([false, false, false, true]);
    expect(chunks.every((c) => c.utterance === 7 && c.sampleRate === SCRIPTED_RATE)).toBe(true);
    const seconds = chunks.reduce((sum, c) => sum + c.length, 0) / SCRIPTED_RATE;
    expect(seconds).toBeCloseTo((text.length * MS_PER_CHARACTER) / 1000, 1);
    expect(chunks.at(-1)!.length).toBe(0);
  });

  it('speaks faster and shorter at a higher rate', async () => {
    const { engine: made, chunks } = setup();
    const engine = await made;
    engine.speak(1, 'x'.repeat(40), 1);
    engine.speak(2, 'x'.repeat(40), 2);
    await settled();
    await settled();
    const length = (u: number) => chunks.filter((c) => c.utterance === u).reduce((sum, c) => sum + c.length, 0);
    expect(length(2)).toBeCloseTo(length(1) / 2, -2);
  });

  it('makes sentences one after another, in the order they were given', async () => {
    const { engine: made, chunks } = setup();
    const engine = await made;
    engine.speak(1, 'First one.', 1);
    engine.speak(2, 'Second one.', 1);
    await settled();
    await settled();
    expect(chunks.map((c) => c.utterance)).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it('stops mid-sentence and drops what was queued when told to be silent, and then speaks again', async () => {
    const { engine: made, chunks } = setup();
    const engine = await made;
    engine.speak(1, 'x'.repeat(100), 1);
    engine.speak(2, 'Second one.', 1);
    await new Promise((resolve) => setTimeout(resolve, 7));
    engine.silence();
    await settled();
    expect(chunks.some((c) => c.last)).toBe(false);
    expect(chunks.every((c) => c.utterance === 1)).toBe(true);
    const before = chunks.length;
    engine.speak(3, 'Back again.', 1);
    await settled();
    expect(chunks.slice(before).map((c) => c.utterance)).toEqual([3, 3, 3, 3]);
  });
});

describe('the scripted engine watching', () => {
  it('hears the wake word after a run of loud frames while it watches for it, once, and then stops watching', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.watch('wake-word', null);
    feed(engine, [...repeat(quiet, 5), ...repeat(loud, WAKE_FRAMES - 1), ...repeat(quiet, 3)]);
    expect(seen).toEqual([]);
    feed(engine, repeat(loud, WAKE_FRAMES + 5));
    expect(seen).toEqual(['wake-heard']);
  });

  it('hears nothing for the wake word when it is not watching for it, and keeps no transcript of it', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    feed(engine, repeat(loud, WAKE_FRAMES * 3));
    engine.watch('wake-word', null);
    engine.watch(null, null);
    feed(engine, repeat(loud, WAKE_FRAMES * 3));
    expect(seen).toEqual([]);
  });

  it('reports speech while she talks only after the grace and the minimum length, and starts no transcript', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.watch('interrupt', null);
    feed(engine, repeat(loud, INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES - 1));
    expect(seen).toEqual([]);
    feed(engine, repeat(loud, 1));
    expect(seen).toEqual(['barge-in']);
    feed(engine, [...repeat(loud, 40), ...repeat(quiet, END_FRAMES * 2)]);
    expect(seen).toEqual(['barge-in']);
  });

  it('carries the frames that interrupted her into the next listening session, so her words are not cut off at the front', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.watch('interrupt', null);
    feed(engine, repeat(loud, INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES));
    expect(seen).toEqual(['barge-in']);
    seen.length = 0;
    engine.listen(true);
    expect(seen).toEqual(['start']);
    feed(engine, repeat(quiet, END_FRAMES));
    expect(seen).toEqual(['start', 'end', 'transcript:What should I wear today?']);
  });

  it('carries nothing into a listening session that was not the answer to an interruption', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.watch('interrupt', null);
    feed(engine, repeat(loud, INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES));
    seen.length = 0;
    engine.listen(false);
    expect(seen).toEqual([]);
    engine.listen(true);
    expect(seen).toEqual([]);
  });

  it('drops what it held when the watch ends, when it is silenced into abort, and when a new watch starts', async () => {
    for (const end of ['watch-off', 'abort', 'rewatch'] as const) {
      const { engine: made, seen } = setup();
      const engine = await made;
      engine.watch('interrupt', null);
      feed(engine, repeat(loud, INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES));
      seen.length = 0;
      if (end === 'watch-off') engine.watch(null, null);
      else if (end === 'abort') engine.abort();
      else engine.watch('interrupt', null);
      engine.listen(true);
      expect(seen, end).toEqual([]);
    }
  });

  it('stops watching the moment a listening session starts, so the same frames are not heard twice', async () => {
    const { engine: made, seen } = setup();
    const engine = await made;
    engine.watch('wake-word', null);
    engine.listen(false);
    feed(engine, repeat(loud, WAKE_FRAMES + START_FRAMES));
    expect(seen).toEqual(['start']);
  });
});

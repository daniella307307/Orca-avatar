// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_FRAME } from '../../../src/platform/contract';
import { sherpaVersion } from './engine';
import type { FromWorker } from './protocol';
import { END_FRAMES, START_FRAMES, WAKE_FRAMES } from './scripted';
import { INTERRUPT_GRACE_FRAMES, INTERRUPT_MIN_FRAMES } from './watch';
import { createWorker, type WorkerDeps } from './worker';

function start(overrides: Partial<WorkerDeps> = {}) {
  const sent: FromWorker[] = [];
  const logged: string[] = [];
  const worker = createWorker({
    post: (m) => void sent.push(m),
    log: { error: (m: string) => void logged.push(m), info: (m: string) => void logged.push(m) },
    ...overrides,
  });
  return { worker, sent, logged };
}

const init = { type: 'init', engine: { kind: 'scripted', transcripts: ['What should I wear today?'] } };
const loud = Float32Array.from({ length: VOICE_FRAME }, (_, i) => 0.3 * Math.sin(i / 3));
const quiet = new Float32Array(VOICE_FRAME);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the speech process', () => {
  it('loads the native addon from the source tree, which is what the packaged app must also do', () => {
    expect(sherpaVersion()).toMatch(/^2\./);
  });

  it('says it is ready, with the addon version, and logs that version', async () => {
    const { worker, sent, logged } = start();
    await worker.receive(init);
    expect(sent).toEqual([{ type: 'ready', sherpa: sherpaVersion() }]);
    expect(logged.join('\n')).toContain(`sherpa-onnx ${sherpaVersion()}`);
  });

  it('hears speech frame by frame and reports what it heard, once', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'listen' });
    for (let i = 0; i < START_FRAMES + 3; i++) await worker.receive({ type: 'audio', samples: loud });
    for (let i = 0; i < END_FRAMES; i++) await worker.receive({ type: 'audio', samples: quiet });
    expect(sent).toEqual([{ type: 'speech-start' }, { type: 'speech-end' }, { type: 'transcript', text: 'What should I wear today?' }]);
  });

  it('finishes and aborts on command', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'listen' });
    await worker.receive({ type: 'finish' });
    expect(sent).toEqual([{ type: 'transcript', text: '' }]);
    sent.length = 0;
    await worker.receive({ type: 'listen' });
    for (let i = 0; i < START_FRAMES; i++) await worker.receive({ type: 'audio', samples: loud });
    await worker.receive({ type: 'abort' });
    await worker.receive({ type: 'finish' });
    expect(sent).toEqual([{ type: 'speech-start' }]);
  });

  it('speaks sentences and stops on silence', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'speak', utterance: 1, text: 'Hello there.', speed: 1 });
    await wait(60);
    expect(sent.map((m) => (m.type === 'chunk' ? `${m.utterance}${m.last ? '!' : ''}` : m.type))).toEqual(['1', '1', '1', '1!']);

    sent.length = 0;
    await worker.receive({ type: 'speak', utterance: 2, text: 'x'.repeat(200), speed: 1 });
    await worker.receive({ type: 'silence' });
    await wait(60);
    expect(sent.some((m) => m.type === 'chunk' && m.last)).toBe(false);
  });

  it('drops a message that does not parse, says why, and carries on', async () => {
    const { worker, sent, logged } = start();
    await worker.receive(init);
    sent.length = 0;
    for (const bad of [null, 'listen', { type: 'audio', samples: new Float32Array(3) }, { type: 'speak', utterance: -1, text: 'a', speed: 1 }, { type: 'download', url: 'https://example.com' }]) {
      await worker.receive(bad);
    }
    expect(logged.filter((l) => l.startsWith('[voice] dropped a message'))).toHaveLength(5);
    expect(sent).toEqual([]);
    await worker.receive({ type: 'finish' });
    await worker.receive({ type: 'listen' });
    await worker.receive({ type: 'finish' });
    expect(sent).toEqual([{ type: 'transcript', text: '' }]);
  });

  it('answers a sentence it refuses to speak as failed, so main is not left waiting for it', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'speak', utterance: 4, text: 'x'.repeat(4_001), speed: 1 });
    await worker.receive({ type: 'speak', utterance: 5, text: 'Hello.', speed: Number.NaN });
    await worker.receive({ type: 'speak', utterance: 6, text: '', speed: 1 });
    expect(sent.map((m) => m.type === 'error' && m.stage === 'speak' && m.utterance)).toEqual([4, 5, 6]);
  });

  it('tells main when speech lasts long enough while she talks, and then hears the new words from the carried frames', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'watch', use: 'interrupt' });
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES; i++) await worker.receive({ type: 'audio', samples: loud });
    expect(sent).toEqual([{ type: 'barge-in' }]);
    await worker.receive({ type: 'listen', carry: true });
    for (let i = 0; i < END_FRAMES; i++) await worker.receive({ type: 'audio', samples: quiet });
    expect(sent).toEqual([{ type: 'barge-in' }, { type: 'speech-start' }, { type: 'speech-end' }, { type: 'transcript', text: 'What should I wear today?' }]);
  });

  it('tells main when it hears the wake word, from the frames it is given, and sends nothing else', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    const wake = { model: { family: 'kws', files: { encoder: '/m/e', decoder: '/m/d', joiner: '/m/j', tokens: '/m/t', keywords: '/m/k' } }, threads: 1 };
    await worker.receive({ type: 'watch', use: 'wake-word', wake });
    for (let i = 0; i < WAKE_FRAMES + 20; i++) await worker.receive({ type: 'audio', samples: loud });
    expect(sent).toEqual([{ type: 'wake-heard' }]);
  });

  it('hears nothing once the watch is off', async () => {
    const { worker, sent } = start();
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'watch', use: 'interrupt' });
    await worker.receive({ type: 'watch', use: null });
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + INTERRUPT_MIN_FRAMES + 5; i++) await worker.receive({ type: 'audio', samples: loud });
    expect(sent).toEqual([]);
  });

  it('reports a watch that could not start, as a watch error', async () => {
    const { worker, sent } = start({
      create: async (_config, events) => ({
        listen: () => undefined,
        accept: () => undefined,
        finish: () => undefined,
        abort: () => undefined,
        speak: () => undefined,
        silence: () => undefined,
        watch: () => events.watchFailed('no such token'),
      }),
    });
    await worker.receive(init);
    sent.length = 0;
    await worker.receive({ type: 'watch', use: 'interrupt' });
    expect(sent).toEqual([{ type: 'error', stage: 'watch', message: 'no such token' }]);
  });

  it('ignores commands that arrive before it is ready, and a second init', async () => {
    const { worker, sent, logged } = start();
    await worker.receive({ type: 'listen' });
    await worker.receive({ type: 'speak', utterance: 1, text: 'a', speed: 1 });
    expect(sent).toEqual([]);
    await worker.receive(init);
    await worker.receive(init);
    expect(sent).toEqual([{ type: 'ready', sherpa: sherpaVersion() }]);
    expect(logged.some((l) => l.includes('init sent twice'))).toBe(true);
  });

  it('reports a failure to build the engine and stays usable for a retry', async () => {
    let attempts = 0;
    const { worker, sent } = start({
      create: async (config, events) => {
        if (++attempts === 1) throw new Error('the model file is damaged');
        const { createSpeechEngine } = await import('./engine');
        return createSpeechEngine(config, events);
      },
    });
    await worker.receive(init);
    expect(sent).toEqual([{ type: 'error', stage: 'init', message: 'the model file is damaged' }]);
    await worker.receive(init);
    expect(sent.at(-1)).toEqual({ type: 'ready', sherpa: sherpaVersion() });
  });
});

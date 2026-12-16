// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_FRAME } from '../../../src/platform/contract';
import { parseFromWorker, parseToWorker, ProtocolError } from './protocol';

const frame = () => new Float32Array(VOICE_FRAME);
const sherpa = {
  kind: 'sherpa',
  threads: 2,
  vad: { family: 'silero', files: { model: '/m/vad.onnx' } },
  stt: { family: 'moonshine', files: { encoder: '/m/e.ort', mergedDecoder: '/m/d.ort', tokens: '/m/t.txt' } },
  tts: { family: 'kokoro', files: { model: '/m/k.onnx', voices: '/m/v.bin', tokens: '/m/t.txt', lexicon: '/m/l.txt' }, speaker: 3 },
};

const wake = { model: { family: 'kws', files: { encoder: '/m/e.onnx', decoder: '/m/d.onnx', joiner: '/m/j.onnx', tokens: '/m/t.txt', keywords: '/m/k.txt' } }, threads: 1 };

describe('watching and carrying, as the process accepts them', () => {
  it('takes a watch for interruption with no model, and a watch for the wake word with its files', () => {
    expect(parseToWorker({ type: 'watch', use: 'interrupt' })).toEqual({ type: 'watch', use: 'interrupt', wake: null });
    expect(parseToWorker({ type: 'watch', use: null })).toEqual({ type: 'watch', use: null, wake: null });
    expect(parseToWorker({ type: 'watch', use: 'wake-word', wake })).toEqual({ type: 'watch', use: 'wake-word', wake });
  });

  it('drops a model that comes with an interruption watch, and refuses a wake-word watch without one, or with a bad one', () => {
    expect(parseToWorker({ type: 'watch', use: 'interrupt', wake })).toEqual({ type: 'watch', use: 'interrupt', wake: null });
    expect(() => parseToWorker({ type: 'watch', use: 'wake-word' })).toThrow(ProtocolError);
    expect(() => parseToWorker({ type: 'watch', use: 'wake-word', wake: { ...wake, threads: 0 } })).toThrow(/threads/);
    expect(() => parseToWorker({ type: 'watch', use: 'wake-word', wake: { ...wake, model: { family: 'kws', files: { ...wake.model.files, joiner: 'relative' } } } })).toThrow(/absolute/);
    expect(() => parseToWorker({ type: 'watch', use: 'wake-word', wake: { ...wake, model: { family: 'kws', files: { encoder: '/m/e' } } } })).toThrow(/files must name exactly/);
    expect(() => parseToWorker({ type: 'watch', use: 'wake-word', wake: { ...wake, model: { family: 'silero', files: { model: '/m/v' } } } })).toThrow(/family/);
    expect(() => parseToWorker({ type: 'watch', use: 'everything' })).toThrow(ProtocolError);
    expect(() => parseToWorker({ type: 'watch' })).toThrow(ProtocolError);
  });

  it('carries only for an exact true', () => {
    expect(parseToWorker({ type: 'listen', carry: true })).toEqual({ type: 'listen', carry: true });
    for (const odd of ['true', 1, {}, null]) expect(parseToWorker({ type: 'listen', carry: odd })).toEqual({ type: 'listen', carry: false });
  });

  it('reads what the process says about them, and no URL, text or audio rides along', () => {
    expect(parseFromWorker({ type: 'barge-in', samples: new Float32Array(3) })).toEqual({ type: 'barge-in' });
    expect(parseFromWorker({ type: 'wake-heard', text: 'hey orca' })).toEqual({ type: 'wake-heard' });
    expect(parseFromWorker({ type: 'error', stage: 'watch', message: 'no token' })).toEqual({ type: 'error', stage: 'watch', message: 'no token' });
    expect(() => parseFromWorker({ type: 'error', stage: 'elsewhere', message: 'x' })).toThrow(ProtocolError);
  });
});

describe('what the speech process accepts from main', () => {
  it('takes every command in its right shape', () => {
    expect(parseToWorker({ type: 'listen' })).toEqual({ type: 'listen', carry: false });
    expect(parseToWorker({ type: 'finish' })).toEqual({ type: 'finish' });
    expect(parseToWorker({ type: 'abort' })).toEqual({ type: 'abort' });
    expect(parseToWorker({ type: 'silence' })).toEqual({ type: 'silence' });
    const samples = frame();
    expect(parseToWorker({ type: 'audio', samples })).toEqual({ type: 'audio', samples });
    expect(parseToWorker({ type: 'speak', utterance: 4, text: 'Hello there.', speed: 1.25 })).toEqual({ type: 'speak', utterance: 4, text: 'Hello there.', speed: 1.25 });
    expect(parseToWorker({ type: 'init', engine: { kind: 'scripted', transcripts: ['hi'] } })).toEqual({ type: 'init', engine: { kind: 'scripted', transcripts: ['hi'] } });
    expect(parseToWorker({ type: 'init', engine: sherpa })).toEqual({ type: 'init', engine: sherpa });
  });

  it('keeps only the fields it knows, so an extra one cannot ride along', () => {
    expect(parseToWorker({ type: 'listen', exec: 'rm -rf /' })).toEqual({ type: 'listen', carry: false });
    expect(parseToWorker({ type: 'speak', utterance: 1, text: 'a', speed: 1, url: 'http://x' })).toEqual({ type: 'speak', utterance: 1, text: 'a', speed: 1 });
  });

  it.each([
    ['not an object', 'listen'],
    ['null', null],
    ['an array', [{ type: 'listen' }]],
    ['no type', {}],
    ['an unknown type', { type: 'download' }],
    ['audio that is not a Float32Array', { type: 'audio', samples: [0, 0, 0] }],
    ['audio as a Float64Array', { type: 'audio', samples: new Float64Array(VOICE_FRAME) }],
    ['audio of the wrong length', { type: 'audio', samples: new Float32Array(100) }],
    ['audio far too long', { type: 'audio', samples: new Float32Array(VOICE_FRAME * 8) }],
    ['speech with no text', { type: 'speak', utterance: 1, text: '', speed: 1 }],
    ['speech text that is not text', { type: 'speak', utterance: 1, text: 5, speed: 1 }],
    ['speech of absurd length', { type: 'speak', utterance: 1, text: 'a'.repeat(5_000), speed: 1 }],
    ['a speed of NaN', { type: 'speak', utterance: 1, text: 'a', speed: Number.NaN }],
    ['a speed of zero', { type: 'speak', utterance: 1, text: 'a', speed: 0 }],
    ['a fractional utterance number', { type: 'speak', utterance: 1.5, text: 'a', speed: 1 }],
    ['a negative utterance number', { type: 'speak', utterance: -1, text: 'a', speed: 1 }],
    ['an engine of another kind', { type: 'init', engine: { kind: 'cloud', url: 'https://x' } }],
    ['no transcripts for the scripted engine', { type: 'init', engine: { kind: 'scripted', transcripts: [] } }],
    ['a relative model path', { type: 'init', engine: { ...sherpa, vad: { family: 'silero', files: { model: 'vad.onnx' } } } }],
    ['a model of the wrong kind for its job', { type: 'init', engine: { ...sherpa, stt: sherpa.tts } }],
    ['a model with a file missing', { type: 'init', engine: { ...sherpa, stt: { family: 'moonshine', files: { encoder: '/e', mergedDecoder: '/d' } } } }],
    ['a model with an extra file', { type: 'init', engine: { ...sherpa, vad: { family: 'silero', files: { model: '/v', extra: '/x' } } } }],
    ['zero threads', { type: 'init', engine: { ...sherpa, threads: 0 } }],
  ])('refuses %s', (_what, raw) => {
    expect(() => parseToWorker(raw)).toThrow(ProtocolError);
  });
});

describe('what main accepts from the speech process', () => {
  it('takes every report in its right shape', () => {
    expect(parseFromWorker({ type: 'ready', sherpa: '2.0.3' })).toEqual({ type: 'ready', sherpa: '2.0.3' });
    expect(parseFromWorker({ type: 'ready', sherpa: null })).toEqual({ type: 'ready', sherpa: null });
    expect(parseFromWorker({ type: 'speech-start' })).toEqual({ type: 'speech-start' });
    expect(parseFromWorker({ type: 'speech-end' })).toEqual({ type: 'speech-end' });
    expect(parseFromWorker({ type: 'transcript', text: '' })).toEqual({ type: 'transcript', text: '' });
    const samples = new Float32Array(10);
    expect(parseFromWorker({ type: 'chunk', utterance: 2, samples, sampleRate: 24_000, last: false })).toEqual({ type: 'chunk', utterance: 2, samples, sampleRate: 24_000, last: false });
    expect(parseFromWorker({ type: 'error', stage: 'init', message: 'boom' })).toEqual({ type: 'error', stage: 'init', message: 'boom' });
    expect(parseFromWorker({ type: 'error', stage: 'speak', utterance: 3, message: 'boom' })).toEqual({ type: 'error', stage: 'speak', utterance: 3, message: 'boom' });
  });

  it.each([
    ['an unknown report', { type: 'hello' }],
    ['a transcript that is not text', { type: 'transcript', text: 42 }],
    ['a chunk with plain-array samples', { type: 'chunk', utterance: 0, samples: [1, 2], sampleRate: 24_000, last: true }],
    ['a chunk with a sample rate of zero', { type: 'chunk', utterance: 0, samples: new Float32Array(1), sampleRate: 0, last: true }],
    ['a chunk with no last flag', { type: 'chunk', utterance: 0, samples: new Float32Array(1), sampleRate: 24_000 }],
    ['an error without a stage', { type: 'error', message: 'x' }],
    ['a speak error without its utterance', { type: 'error', stage: 'speak', message: 'x' }],
  ])('refuses %s', (_what, raw) => {
    expect(() => parseFromWorker(raw)).toThrow(ProtocolError);
  });
});

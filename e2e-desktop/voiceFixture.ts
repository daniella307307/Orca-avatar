import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');

export const RECORDING_SECONDS = 4.5;

function archive(dir: string, name: string, files: Readonly<Record<string, Buffer | string>>): Buffer {
  const release = path.join(dir, `${name}-src`, 'release-1.0');
  mkdirSync(release, { recursive: true });
  for (const [file, data] of Object.entries(files)) writeFileSync(path.join(release, file), data);
  const out = path.join(dir, `${name}.tar.bz2`);
  execFileSync('tar', ['-cjf', out, '-C', path.join(dir, `${name}-src`), 'release-1.0']);
  return readFileSync(out);
}

export interface Tone {
  /** Seconds into the recording where the voiced burst begins and ends. */
  readonly from: number;
  readonly to: number;
}

/**
 * What Chromium's fake microphone plays: silence, a tone burst that wavers like a voice (a steady tone is what a noise
 * suppressor removes), then silence long enough for the pause that ends speech. 16-bit mono at 16 kHz, played once.
 */
export function microphoneWav(file: string, tones: Tone | readonly Tone[] = { from: 1.0, to: 2.6 }, seconds = RECORDING_SECONDS): void {
  const bursts = 'from' in tones ? [tones] : tones;
  const rate = 16_000;
  const samples = new Int16Array(Math.round(rate * seconds));
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    if (!bursts.some(({ from, to }) => t >= from && t <= to)) continue;
    const pitch = 220 + 80 * Math.sin(2 * Math.PI * 3 * t);
    const wobble = 0.65 + 0.35 * Math.sin(2 * Math.PI * 4 * t);
    samples[i] = Math.round(12_000 * wobble * (Math.sin(2 * Math.PI * pitch * t) + 0.5 * Math.sin(2 * Math.PI * 2 * pitch * t)));
  }
  const data = Buffer.from(samples.buffer);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([header, data]));
}

export interface Fixture {
  readonly catalogue: string;
  readonly microphone: string;
  readonly sizes: readonly [number, number, number];
  readonly wakeBytes: number | null;
  garbleVad: boolean;
  readonly requests: string[];
  close(): void;
}

export interface FixtureOptions {
  readonly wake?: boolean;
  readonly tone?: Tone | readonly Tone[];
  readonly seconds?: number;
}

export async function createFixture({ wake = false, tone, seconds }: FixtureOptions = {}): Promise<Fixture> {
  const work = mkdtempSync(path.join(os.tmpdir(), 'orca-voice-e2e-'));
  const vad = randomBytes(1_200_000);
  const stt = archive(work, 'stt', { 'encoder_model.ort': randomBytes(2_000_000), 'decoder_model_merged.ort': 'dec', 'tokens.txt': 'tok' });
  const tts = archive(work, 'tts', { 'model.int8.onnx': randomBytes(1_500_000), 'voices.bin': 'v', 'tokens.txt': 't', 'lexicon-us-en.txt': 'l' });
  const kws = archive(work, 'kws', { 'enc.onnx': randomBytes(900_000), 'dec.onnx': 'd', 'join.onnx': 'j', 'tokens.txt': 't' });
  const requests: string[] = [];
  const state: Fixture = {
    catalogue: path.join(work, 'catalogue.json'),
    microphone: path.join(work, 'microphone.wav'),
    sizes: [vad.length, stt.length, tts.length],
    wakeBytes: wake ? kws.length : null,
    garbleVad: false,
    requests,
    close() {
      server.closeAllConnections();
      server.close();
      rmSync(work, { recursive: true, force: true });
    },
  };

  const bodies: Record<string, Buffer> = { '/vad.onnx': vad, '/stt.tar.bz2': stt, '/tts.tar.bz2': tts, '/kws.tar.bz2': kws };
  const server: Server = createServer((req, res) => {
    requests.push(req.url ?? '');
    const real = bodies[req.url ?? ''];
    if (!real) return void res.writeHead(404).end();
    const body = state.garbleVad && req.url === '/vad.onnx' ? randomBytes(real.length) : real;
    res.writeHead(200, { 'content-length': String(body.length) });
    let at = 0;
    const send = () => {
      if (res.destroyed || at >= body.length) return void res.end();
      res.write(body.subarray(at, at + 65_536));
      at += 65_536;
      setTimeout(send, 20);
    };
    send();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const entry = (id: string, family: string, name: string, purpose: string, file: string, body: Buffer, archive: 'file' | 'tar.bz2', files: object, licence: string, extra: object = {}) => ({
    id, family, name, purpose, url: `${base}/${file}`, bytes: body.length, sha256: sha(body), licence, archive, files, ...extra,
  });
  writeFileSync(
    state.catalogue,
    JSON.stringify({
      models: [
        entry('test-vad', 'silero', 'Test VAD', 'Hears you start and stop', 'vad.onnx', vad, 'file', { model: 'vad.onnx' }, 'MIT'),
        entry('test-stt', 'moonshine', 'Test STT', 'Turns speech into text', 'stt.tar.bz2', stt, 'tar.bz2', { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'tokens.txt' }, 'MIT'),
        entry('test-tts', 'kokoro', 'Test TTS', 'Her voice', 'tts.tar.bz2', tts, 'tar.bz2', { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: 'lexicon-us-en.txt' }, 'Apache-2.0'),
        ...(wake
          ? [entry('test-kws', 'kws', 'Test keyword spotter', 'Hears the phrase', 'kws.tar.bz2', kws, 'tar.bz2', { encoder: 'enc.onnx', decoder: 'dec.onnx', joiner: 'join.onnx', tokens: 'tokens.txt', keywords: 'keywords.txt' }, 'Apache-2.0', { keywords: '▁HE Y ▁OR CA @HEY_ORCA\n' })]
          : []),
      ],
      selection: { vad: 'test-vad', stt: 'test-stt', tts: 'test-tts', ...(wake ? { wake: 'test-kws' } : {}) },
    }),
  );
  microphoneWav(state.microphone, tone, seconds);
  return state;
}

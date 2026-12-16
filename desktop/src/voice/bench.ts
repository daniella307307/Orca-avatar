import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VOICE_FRAME, VOICE_SAMPLE_RATE, type VoiceRole } from '../../../src/platform/contract';
import { MODELS, resolveModel, roleOf, type ModelEntry, type ResolvedModels } from './catalog';
import { createSpeechEngine } from './engine';
import { loadSherpa, recognizerConfig, ttsConfig, vadConfig, VAD_BUFFER_SECONDS } from './sherpa';

export interface Options {
  readonly models: string | null;
  readonly dryRun: boolean;
  readonly runs: number;
  readonly out: string;
}

export function parseArgs(argv: readonly string[]): Options | string {
  const take = (flag: string): string | undefined => {
    const at = argv.indexOf(flag);
    return at === -1 ? undefined : argv[at + 1];
  };
  for (const arg of argv) if (arg.startsWith('--') && !['--models', '--dry-run', '--runs', '--out'].includes(arg)) return `unknown option ${arg}`;
  const dryRun = argv.includes('--dry-run');
  const models = take('--models') ?? null;
  if (!dryRun && models === null) return 'give --models <dir>: a folder holding one folder per model, as ORCA’s voice store does, or --dry-run';
  const runs = Number(take('--runs') ?? 3);
  if (!Number.isInteger(runs) || runs < 1 || runs > 50) return '--runs must be a whole number from 1 to 50';
  return { models, dryRun, runs, out: take('--out') ?? 'voice-bench.json' };
}

export interface Stat {
  readonly median: number;
  readonly p95: number;
  readonly min: number;
  readonly max: number;
  readonly runs: number;
}

export function stat(values: readonly number[]): Stat {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? Number.NaN;
  return { median: at(0.5), p95: at(0.95), min: sorted[0] ?? Number.NaN, max: sorted.at(-1) ?? Number.NaN, runs: sorted.length };
}

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

export function wordErrorRate(reference: string, hypothesis: string): number {
  const ref = words(reference);
  const hyp = words(hypothesis);
  if (ref.length === 0) return hyp.length === 0 ? 0 : 1;
  let row = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i++) {
    const next = [i];
    for (let j = 1; j <= hyp.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (ref[i - 1] === hyp[j - 1] ? 0 : 1));
    row = next;
  }
  return row[hyp.length]! / ref.length;
}

export const SENTENCES = {
  short: 'Sure, I can do that.',
  medium: 'I set a reminder for nine tomorrow morning, and it will show up in your Inbox.',
  long: 'There are a few things worth knowing about tides: the moon pulls on the sea, the sun adds a smaller pull of its own, and the shape of each bay changes what you see from the shore.',
} as const;

export interface Stages {
  /** Milliseconds to take one microphone frame. */
  window(frame: Float32Array): number;
  decode(samples: Float32Array, sampleRate: number): Promise<string>;
  speak(text: string): Promise<{ readonly firstChunkMs: number; readonly totalMs: number; readonly audioSeconds: number }>;
}

export interface Clip {
  readonly name: string;
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly transcript: string | null;
}

export interface Subject {
  readonly id: string;
  readonly role: VoiceRole;
  /** Builds the stages, loading the model. `threads` is for speech and recognition. */
  readonly load: (threads: number) => Promise<Stages>;
  readonly clips: () => readonly Clip[];
}

const rssMiB = (): number => Math.round(process.memoryUsage().rss / 1048576);
const now = (): number => Number(process.hrtime.bigint()) / 1e6;

async function timed<T>(work: () => Promise<T> | T): Promise<{ value: T; ms: number }> {
  const start = now();
  const value = await work();
  return { value, ms: now() - start };
}

export interface LoadReport {
  readonly loadMs: number;
  readonly rssBeforeMiB: number;
  readonly rssAfterMiB: number;
}

export type CandidateReport =
  | (LoadReport & { readonly id: string; readonly role: 'vad'; readonly windowMs: Stat; readonly windowBudgetMs: number })
  | (LoadReport & {
      readonly id: string;
      readonly role: 'stt';
      readonly wer: number | null;
      readonly realTimeFactor: number;
      readonly clips: readonly { readonly name: string; readonly seconds: number; readonly decodeMs: Stat; readonly realTimeFactor: number; readonly wer: number | null; readonly text: string }[];
    })
  | {
      readonly id: string;
      readonly role: 'tts';
      readonly byThreads: readonly (LoadReport & {
        readonly threads: number;
        readonly sentences: readonly { readonly name: string; readonly characters: number; readonly firstChunkMs: Stat; readonly realTimeFactor: number; readonly audioSeconds: number }[];
      })[];
    };

async function loaded(subject: Subject, threads: number): Promise<{ stages: Stages; report: LoadReport }> {
  const rssBeforeMiB = rssMiB();
  const { value: stages, ms } = await timed(() => subject.load(threads));
  return { stages, report: { loadMs: Math.round(ms), rssBeforeMiB, rssAfterMiB: rssMiB() } };
}

export async function measure(subject: Subject, { runs, threads }: { runs: number; threads: readonly number[] }): Promise<CandidateReport> {
  if (subject.role === 'vad') {
    const { stages, report } = await loaded(subject, 1);
    const clip = subject.clips()[0];
    const frames: Float32Array[] = [];
    for (const wave of clip ? [clip.samples] : [new Float32Array(VOICE_SAMPLE_RATE * 5)]) for (let at = 0; at + VOICE_FRAME <= wave.length; at += VOICE_FRAME) frames.push(wave.subarray(at, at + VOICE_FRAME));
    stages.window(frames[0] ?? new Float32Array(VOICE_FRAME));
    return { id: subject.id, role: 'vad', ...report, windowMs: stat(frames.map((f) => stages.window(f))), windowBudgetMs: (VOICE_FRAME / VOICE_SAMPLE_RATE) * 1000 };
  }
  if (subject.role === 'stt') {
    const { stages, report } = await loaded(subject, threads[0] ?? 2);
    const clips = [];
    for (const clip of subject.clips()) {
      await stages.decode(clip.samples, clip.sampleRate);
      const times: number[] = [];
      let text = '';
      for (let i = 0; i < runs; i++) {
        const { value, ms } = await timed(() => stages.decode(clip.samples, clip.sampleRate));
        times.push(ms);
        text = value;
      }
      const seconds = clip.samples.length / clip.sampleRate;
      const decodeMs = stat(times);
      clips.push({ name: clip.name, seconds, decodeMs, realTimeFactor: decodeMs.median / 1000 / seconds, wer: clip.transcript === null ? null : wordErrorRate(clip.transcript, text), text });
    }
    const scored = clips.filter((c) => c.wer !== null);
    const total = clips.reduce((sum, c) => sum + c.seconds, 0);
    return {
      id: subject.id,
      role: 'stt',
      ...report,
      wer: scored.length === 0 ? null : scored.reduce((sum, c) => sum + c.wer!, 0) / scored.length,
      realTimeFactor: total === 0 ? Number.NaN : clips.reduce((sum, c) => sum + c.decodeMs.median / 1000, 0) / total,
      clips,
    };
  }
  const byThreads = [];
  for (const count of threads) {
    const { stages, report } = await loaded(subject, count);
    await stages.speak(SENTENCES.short);
    const sentences = [];
    for (const [name, text] of Object.entries(SENTENCES)) {
      const firsts: number[] = [];
      let factor = 0;
      let seconds = 0;
      for (let i = 0; i < runs; i++) {
        const made = await stages.speak(text);
        firsts.push(made.firstChunkMs);
        seconds = made.audioSeconds;
        factor = made.totalMs / 1000 / made.audioSeconds;
      }
      sentences.push({ name, characters: text.length, firstChunkMs: stat(firsts), realTimeFactor: factor, audioSeconds: seconds });
    }
    byThreads.push({ threads: count, ...report, sentences });
  }
  return { id: subject.id, role: 'tts', byThreads };
}

export function scriptedSubjects(): Subject[] {
  const tone = (seconds: number) => Float32Array.from({ length: Math.round(seconds * VOICE_SAMPLE_RATE) }, (_, i) => 0.3 * Math.sin(i / 3));
  const clips: Clip[] = [
    { name: 'scripted-1.wav', samples: tone(1.5), sampleRate: VOICE_SAMPLE_RATE, transcript: 'What should I wear today?' },
    { name: 'scripted-2.wav', samples: tone(2.5), sampleRate: VOICE_SAMPLE_RATE, transcript: 'What should I wear today?' },
  ];
  const load = async (): Promise<Stages> => {
    let sink: { transcript?: string; first?: number; audio: number } = { audio: 0 };
    let waiting: (() => void) | null = null;
    const engine = await createSpeechEngine(
      { kind: 'scripted', transcripts: ['What should I wear today?'] },
      {
        speechStart: () => undefined,
        speechEnd: () => undefined,
        transcript: (text) => {
          sink.transcript = text;
          waiting?.();
        },
        chunk: (c) => {
          sink.first ??= now();
          sink.audio += c.samples.length / c.sampleRate;
          if (c.last) waiting?.();
        },
        listenFailed: () => undefined,
        speakFailed: () => undefined,
        bargeIn: () => undefined,
        wakeHeard: () => undefined,
        watchFailed: () => undefined,
      },
    );
    return {
      window(frame) {
        engine.listen(false);
        return timedSync(() => engine.accept(frame));
      },
      async decode(samples) {
        sink = { audio: 0 };
        engine.listen(false);
        const done = new Promise<void>((resolve) => (waiting = resolve));
        for (let at = 0; at + VOICE_FRAME <= samples.length; at += VOICE_FRAME) engine.accept(samples.subarray(at, at + VOICE_FRAME));
        engine.accept(new Float32Array(VOICE_FRAME * 16));
        engine.finish();
        await done;
        return sink.transcript ?? '';
      },
      async speak(text) {
        sink = { audio: 0 };
        const start = now();
        const done = new Promise<void>((resolve) => (waiting = resolve));
        engine.speak(1, text, 1);
        await done;
        return { firstChunkMs: (sink.first ?? now()) - start, totalMs: now() - start, audioSeconds: sink.audio };
      },
    };
  };
  const subject = (id: string, role: VoiceRole): Subject => ({ id, role, load, clips: () => clips });
  return [subject('scripted-vad', 'vad'), subject('scripted-stt', 'stt'), subject('scripted-tts', 'tts')];
}

const timedSync = (work: () => void): number => {
  const start = now();
  work();
  return now() - start;
};

export function realSubjects(dir: string): { subjects: Subject[]; missing: string[] } {
  const subjects: Subject[] = [];
  const missing: string[] = [];
  for (const entry of MODELS) {
    const home = path.join(dir, entry.id);
    const complete = Object.values(entry.files).every((file) => {
      try {
        return statSync(path.join(home, file)).isFile();
      } catch {
        return false;
      }
    });
    if (!complete) missing.push(entry.id);
    else subjects.push(realSubject(entry, home));
  }
  return { subjects, missing };
}

function archiveClips(home: string): Clip[] {
  const lib = loadSherpa();
  const folder = path.join(home, 'test_wavs');
  let names: string[];
  try {
    names = readdirSync(folder).filter((n) => n.endsWith('.wav')).sort();
  } catch {
    return [];
  }
  const transcripts = new Map<string, string>();
  try {
    for (const line of readFileSync(path.join(folder, 'trans.txt'), 'utf8').split('\n')) {
      const [name, ...rest] = line.trim().split(/\s+/);
      if (name && rest.length > 0) transcripts.set(name, rest.join(' '));
    }
  } catch {
    // Not every archive has them; the word error rate is then left out.
  }
  return names.map((name) => ({ name, ...lib.readWave(path.join(folder, name)), transcript: transcripts.get(name) ?? null }));
}

function realSubject(entry: ModelEntry, home: string): Subject {
  const role = roleOf(entry);
  const resolved = resolveModel(entry, home);
  return {
    id: entry.id,
    role,
    clips: () => (role === 'stt' ? archiveClips(home) : []),
    async load(threads) {
      const lib = loadSherpa();
      if (role === 'vad') {
        const vad = new lib.Vad(vadConfig({ vad: resolved as ResolvedModels['vad'] }), VAD_BUFFER_SECONDS);
        return { window: (frame) => timedSync(() => vad.acceptWaveform(frame)), decode: async () => '', speak: async () => ({ firstChunkMs: 0, totalMs: 0, audioSeconds: 0 }) };
      }
      if (role === 'stt') {
        const recognizer = await lib.OfflineRecognizer.createAsync(recognizerConfig({ stt: resolved as ResolvedModels['stt'], threads }));
        return {
          window: () => 0,
          async decode(samples, sampleRate) {
            const stream = recognizer.createStream();
            stream.acceptWaveform({ samples, sampleRate });
            return (await recognizer.decodeAsync(stream)).text;
          },
          speak: async () => ({ firstChunkMs: 0, totalMs: 0, audioSeconds: 0 }),
        };
      }
      const tts = await lib.OfflineTts.createAsync(ttsConfig({ tts: resolved as ResolvedModels['tts'], threads }));
      const speaker = resolved.speaker ?? 0;
      return {
        window: () => 0,
        decode: async () => '',
        async speak(text) {
          const start = now();
          let first: number | null = null;
          const audio = await tts.generateAsync({
            text,
            sid: speaker,
            speed: 1,
            enableExternalBuffer: false,
            generationConfig: new lib.GenerationConfig({ sid: speaker, speed: 1, silenceScale: 0.2 }),
            onProgress: () => {
              first ??= now();
              return 1;
            },
          });
          return { firstChunkMs: (first ?? now()) - start, totalMs: now() - start, audioSeconds: audio.samples.length / audio.sampleRate };
        },
      };
    },
  };
}

export interface Report {
  readonly when: string;
  readonly mode: 'dry-run' | 'models';
  readonly models: string | null;
  readonly node: string;
  readonly electron: string | null;
  readonly cpu: string;
  readonly cores: number;
  readonly missing: readonly string[];
  readonly candidates: readonly CandidateReport[];
}

const f = (n: number, digits = 1): string => (Number.isFinite(n) ? n.toFixed(digits) : 'n/a');

export function table(report: Report): string {
  const lines: string[] = [`ORCA voice bench (${report.mode}) on ${report.cpu}, ${report.cores} cores, node ${report.node}${report.electron ? `, electron ${report.electron}` : ''}`, ''];
  for (const c of report.candidates) {
    if (c.role === 'vad') lines.push(`${c.id} (vad)  load ${c.loadMs} ms  rss ${c.rssBeforeMiB} -> ${c.rssAfterMiB} MiB  per window ${f(c.windowMs.median, 3)} ms (p95 ${f(c.windowMs.p95, 3)}; a window is ${f(c.windowBudgetMs, 0)} ms of audio)`);
    else if (c.role === 'stt') {
      lines.push(`${c.id} (stt)  load ${c.loadMs} ms  rss ${c.rssBeforeMiB} -> ${c.rssAfterMiB} MiB  real-time factor ${f(c.realTimeFactor, 3)}  word error rate ${c.wer === null ? 'n/a' : `${f(c.wer * 100)}%`}`);
      for (const clip of c.clips) lines.push(`    ${clip.name.padEnd(14)} ${f(clip.seconds)} s  decode ${f(clip.decodeMs.median, 0)} ms  rtf ${f(clip.realTimeFactor, 3)}  wer ${clip.wer === null ? 'n/a' : `${f(clip.wer * 100)}%`}`);
    } else {
      lines.push(`${c.id} (tts)`);
      for (const t of c.byThreads) {
        lines.push(`    ${t.threads} thread(s)  load ${t.loadMs} ms  rss ${t.rssBeforeMiB} -> ${t.rssAfterMiB} MiB`);
        for (const s of t.sentences) lines.push(`        ${s.name.padEnd(7)} ${String(s.characters).padStart(3)} chars  first audio ${f(s.firstChunkMs.median, 0)} ms (p95 ${f(s.firstChunkMs.p95, 0)})  rtf ${f(s.realTimeFactor, 3)}  ${f(s.audioSeconds)} s of speech`);
      }
    }
  }
  if (report.missing.length > 0) lines.push('', `Not found under ${report.models}: ${report.missing.join(', ')}`);
  return lines.join('\n');
}

export async function run(options: Options): Promise<Report> {
  const { subjects, missing } = options.dryRun ? { subjects: scriptedSubjects(), missing: [] } : realSubjects(options.models!);
  const candidates: CandidateReport[] = [];
  for (const subject of subjects) candidates.push(await measure(subject, { runs: options.runs, threads: subject.role === 'tts' ? [1, 2, 4] : [2] }));
  const report: Report = {
    when: new Date().toISOString(),
    mode: options.dryRun ? 'dry-run' : 'models',
    models: options.models,
    node: process.versions.node,
    electron: process.versions.electron ?? null,
    cpu: os.cpus()[0]?.model ?? 'unknown cpu',
    cores: os.availableParallelism(),
    missing,
    candidates,
  };
  writeFileSync(options.out, `${JSON.stringify(report, null, 2)}\n`);
  return report;
}

/** Entry for the launcher: returns the process exit code. */
export async function main(argv: readonly string[]): Promise<number> {
  const options = parseArgs(argv);
  if (typeof options === 'string') {
    console.error(`voice bench: ${options}`);
    return 2;
  }
  const report = await run(options);
  console.log(table(report));
  console.log(`\nWrote ${options.out}`);
  if (report.candidates.length === 0) {
    console.error('\nNo model found there. Nothing was downloaded: the bench only reads what is already on disk.');
    return 1;
  }
  return 0;
}

// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MODELS } from './catalog';
import { main, parseArgs, realSubjects, run, stat, table, wordErrorRate } from './bench';

const dirs: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-bench-'));
  dirs.push(dir);
  return dir;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('the bench’s arguments', () => {
  it('needs a models folder or a dry run, and nothing it does not know', () => {
    expect(parseArgs(['--dry-run'])).toEqual({ models: null, dryRun: true, runs: 3, out: 'voice-bench.json' });
    expect(parseArgs(['--models', '/m', '--runs', '5', '--out', 'x.json'])).toEqual({ models: '/m', dryRun: false, runs: 5, out: 'x.json' });
    expect(parseArgs([])).toMatch(/--models <dir>/);
    expect(parseArgs(['--download'])).toBe('unknown option --download');
    expect(parseArgs(['--dry-run', '--runs', '0'])).toMatch(/--runs/);
    expect(parseArgs(['--dry-run', '--runs', 'many'])).toMatch(/--runs/);
  });
});

describe('the numbers', () => {
  it('takes the median and the 95th percentile of what was measured', () => {
    expect(stat([5, 1, 3])).toEqual({ median: 3, p95: 5, min: 1, max: 5, runs: 3 });
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(stat(hundred)).toMatchObject({ median: 51, p95: 96, min: 1, max: 100 });
  });

  it('counts word errors against the reference, ignoring case and punctuation', () => {
    expect(wordErrorRate('What should I wear today?', 'what should i wear today')).toBe(0);
    expect(wordErrorRate('the cat sat', 'the cat sat down')).toBeCloseTo(1 / 3);
    expect(wordErrorRate('the cat sat', 'a cat')).toBeCloseTo(2 / 3);
    expect(wordErrorRate('one two', '')).toBe(1);
    expect(wordErrorRate('', '')).toBe(0);
    expect(wordErrorRate('', 'something')).toBe(1);
  });
});

describe('the dry run, against the scripted engine', () => {
  it('measures all three stages, writes the report, and prints a table', async () => {
    const out = path.join(tmp(), 'report.json');
    const report = await run({ models: null, dryRun: true, runs: 2, out });
    expect(report.mode).toBe('dry-run');
    expect(report.candidates.map((c) => c.role)).toEqual(['vad', 'stt', 'tts']);

    const [vad, stt, tts] = report.candidates;
    expect(vad).toMatchObject({ role: 'vad', windowBudgetMs: 32 });
    expect(stt).toMatchObject({ role: 'stt', wer: 0 });
    if (stt?.role !== 'stt' || tts?.role !== 'tts') throw new Error('unreachable');
    expect(stt.clips.map((c) => c.text)).toEqual(['What should I wear today?', 'What should I wear today?']);
    expect(stt.clips.map((c) => c.decodeMs.runs)).toEqual([2, 2]);
    expect(tts.byThreads.map((t) => t.threads)).toEqual([1, 2, 4]);
    expect(tts.byThreads[0]!.sentences.map((s) => s.name)).toEqual(['short', 'medium', 'long']);
    const sentence = tts.byThreads[0]!.sentences[2]!;
    expect(sentence.audioSeconds).toBeCloseTo((sentence.characters * 30) / 1000, 0);
    expect(sentence.firstChunkMs.median).toBeGreaterThanOrEqual(0);

    expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ mode: 'dry-run', candidates: [{ role: 'vad' }, { role: 'stt' }, { role: 'tts' }] });
    const text = table(report);
    expect(text).toContain('scripted-tts (tts)');
    expect(text).toContain('4 thread(s)');
    expect(text).toContain('word error rate 0.0%');
  });

  it('exits 0 when it ran, and 2 for arguments it cannot use', async () => {
    const out = path.join(tmp(), 'report.json');
    const log = console.log;
    console.log = () => undefined;
    try {
      expect(await main(['--dry-run', '--runs', '1', '--out', out])).toBe(0);
    } finally {
      console.log = log;
    }
    const error = console.error;
    console.error = () => undefined;
    try {
      expect(await main(['--bogus'])).toBe(2);
    } finally {
      console.error = error;
    }
  });
});

describe('looking for real models', () => {
  it('finds nothing in an empty folder, names every model as missing, and reads nothing from the network', async () => {
    const { subjects, missing } = realSubjects(tmp());
    expect(subjects).toEqual([]);
    expect(missing).toEqual(MODELS.map((m) => m.id));
    const out = path.join(tmp(), 'r.json');
    const error = console.error;
    const log = console.log;
    console.error = () => undefined;
    console.log = () => undefined;
    try {
      expect(await main(['--models', tmp(), '--out', out])).toBe(1);
    } finally {
      console.error = error;
      console.log = log;
    }
    expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ mode: 'models', candidates: [] });
  });

  it('counts a model as there only when every file the engine needs is', () => {
    const dir = tmp();
    const silero = MODELS.find((m) => m.id === 'silero-vad')!;
    mkdirSync(path.join(dir, silero.id));
    expect(realSubjects(dir).subjects).toEqual([]);
    writeFileSync(path.join(dir, silero.id, Object.values<string>(silero.files)[0]!), 'x');
    const found = realSubjects(dir);
    expect(found.subjects.map((s) => [s.id, s.role])).toEqual([['silero-vad', 'vad']]);
    expect(found.missing).not.toContain('silero-vad');
  });
});

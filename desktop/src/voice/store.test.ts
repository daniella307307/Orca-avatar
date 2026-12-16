// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATALOG, type Catalog, type ModelEntry } from './catalog';
import { createModelStore, extractWithTar, PROGRESS_EVERY_MS, runUntilExit, STALL_MS, type StoreDeps } from './store';

const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

const dirs: string[] = [];
const tmp = (what: string) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), `orca-voice-${what}-`));
  dirs.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function archive(files: Readonly<Record<string, string>>): Buffer {
  const work = tmp('archive');
  const release = path.join(work, 'release-1.0');
  mkdirSync(path.join(release, 'test_wavs'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(release, name), text);
  execFileSync('tar', ['-cjf', path.join(work, 'a.tar.bz2'), '-C', work, 'release-1.0']);
  return readFileSync(path.join(work, 'a.tar.bz2'));
}

const VAD_BYTES = Buffer.from('silero-model-bytes');
const STT_FILES = { 'encoder_model.ort': 'enc', 'decoder_model_merged.ort': 'dec', 'tokens.txt': 'tok' };
const STT = archive(STT_FILES);
const TTS = archive({ 'model.int8.onnx': 'm', 'voices.bin': 'v', 'tokens.txt': 't', 'lexicon-us-en.txt': 'l' });
const LEXICON = Buffer.from('hello h ə l oʊ');

let server: Server;
let base: string;
let requests: string[] = [];
let stalled: Promise<void> | null = null;
let onStall: () => void = () => undefined;

const routes: Record<string, Buffer> = { '/vad.onnx': VAD_BYTES, '/stt.tar.bz2': STT, '/tts.tar.bz2': TTS, '/lexicon.txt': LEXICON, '/oversize.bin': Buffer.alloc(64, 1) };

beforeAll(async () => {
  server = createServer((req, res: ServerResponse) => {
    requests.push(req.url ?? '');
    if (req.url === '/silent.bin') return;
    if (req.url === '/stall.bin') {
      res.writeHead(200, { 'content-length': String(VAD_BYTES.length) });
      res.write(VAD_BYTES.subarray(0, 4));
      onStall();
      return;
    }
    const body = routes[req.url ?? ''];
    if (!body) return void res.writeHead(404).end();
    res.writeHead(200, { 'content-length': String(body.length) });
    res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
afterEach(() => {
  requests = [];
  stalled = null;
  onStall = () => undefined;
});

type Patch = Readonly<Record<string, unknown>>;

const vad = (patch: Patch = {}): ModelEntry =>
  ({
  id: 'silero-vad',
  family: 'silero',
  name: 'Silero',
  purpose: 'Hears speech',
  url: `${base}/vad.onnx`,
  bytes: VAD_BYTES.length,
  sha256: sha(VAD_BYTES),
  licence: 'MIT',
  archive: 'file',
  companions: [],
  files: { model: 'vad.onnx' },
  ...patch,
  }) as ModelEntry;
const stt = (patch: Patch = {}): ModelEntry =>
  ({
  id: 'moonshine-tiny-en',
  family: 'moonshine',
  name: 'Moonshine',
  purpose: 'Hears words',
  url: `${base}/stt.tar.bz2`,
  bytes: STT.length,
  sha256: sha(STT),
  licence: 'MIT',
  archive: 'tar.bz2',
  companions: [],
  files: { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'tokens.txt' },
  ...patch,
  }) as ModelEntry;
const tts = (patch: Patch = {}): ModelEntry =>
  ({
  id: 'kokoro-en',
  family: 'kokoro',
  name: 'Kokoro',
  purpose: 'Her voice',
  url: `${base}/tts.tar.bz2`,
  bytes: TTS.length,
  sha256: sha(TTS),
  licence: 'Apache-2.0',
  archive: 'tar.bz2',
  companions: [],
  files: { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: 'lexicon-us-en.txt' },
  speaker: 3,
  ...patch,
  }) as ModelEntry;

const catalog = (...models: ModelEntry[]): Catalog => ({ models, selection: { vad: models[0]!.id, stt: models[1]!.id, tts: models[2]!.id } });

function open(models: ModelEntry[] = [vad(), stt(), tts()], deps: Partial<StoreDeps> = {}) {
  const root = path.join(tmp('store'), 'orca', 'voice');
  const store = createModelStore({ root, catalog: catalog(...models), fetch, ...deps });
  return { store, root };
}
const listing = (root: string) => readdirSync(root).sort();
const states = (store: ReturnType<typeof open>['store']) => store.models().map((m) => `${m.id}:${m.state}`);

const KEYWORDS = '▁HE Y ▁OR CA :1.0 #0.25 @HEY_ORCA\n';
const KWS = archive({ 'enc.onnx': 'e', 'dec.onnx': 'd', 'join.onnx': 'j', 'tokens.txt': 't' });
routes['/kws.tar.bz2'] = KWS;
const kws = (patch: Patch = {}): ModelEntry =>
  ({
    id: 'kws-test',
    family: 'kws',
    name: 'Spotter',
    purpose: 'Hears the phrase',
    url: `${base}/kws.tar.bz2`,
    bytes: KWS.length,
    sha256: sha(KWS),
    licence: 'Apache-2.0',
    archive: 'tar.bz2',
    companions: [],
    files: { encoder: 'enc.onnx', decoder: 'dec.onnx', joiner: 'join.onnx', tokens: 'tokens.txt', keywords: 'orca-keywords.txt' },
    keywords: KEYWORDS,
    ...patch,
  }) as ModelEntry;
const withWake = (wake: ModelEntry, models: ModelEntry[] = [vad(), stt(), tts()]): Catalog => ({ ...catalog(...models), models: [...models, wake], selection: { ...catalog(...models).selection, wake: wake.id } });

describe('the keyword spotter, apart from the three models', () => {
  it('is listed with its size, source and licence, and is not part of the three-model download', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const store = createModelStore({ root, catalog: withWake(kws()), fetch });
    await store.open();
    expect(store.wakeModel()).toMatchObject({ id: 'kws-test', role: 'wake', bytes: KWS.length, licence: 'Apache-2.0', source: '127.0.0.1:' + new URL(base).port, state: 'absent', selectable: true });
    expect(store.models().map((m) => m.id)).toEqual(['silero-vad', 'moonshine-tiny-en', 'kokoro-en']);
    await store.download();
    expect(requests).not.toContain('/kws.tar.bz2');
    expect(store.wakeModel()?.state).toBe('absent');
    expect(store.resolvedWake()).toBeNull();
  });

  it('downloads only when asked, checks it, writes its keywords file beside the model, and resolves to absolute paths', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const store = createModelStore({ root, catalog: withWake(kws()), fetch });
    await store.open();
    expect(await store.downloadWake()).toEqual({ kind: 'done' });
    expect(requests).toEqual(['/kws.tar.bz2']);
    expect(readFileSync(path.join(root, 'kws-test', 'orca-keywords.txt'), 'utf8')).toBe(KEYWORDS);
    expect(store.wakeModel()).toMatchObject({ state: 'ready', received: KWS.length });
    expect(store.resolvedWake()).toEqual({
      family: 'kws',
      files: Object.fromEntries(['encoder', 'decoder', 'joiner', 'tokens', 'keywords'].map((k) => [k, path.join(root, 'kws-test', { encoder: 'enc.onnx', decoder: 'dec.onnx', joiner: 'join.onnx', tokens: 'tokens.txt', keywords: 'orca-keywords.txt' }[k]!)])),
    });
    expect(store.resolved()).toBeNull();
  });

  it('finds an installed spotter again after a restart, and drops it if its keywords file is gone', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const first = createModelStore({ root, catalog: withWake(kws()), fetch });
    await first.open();
    await first.downloadWake();
    const second = createModelStore({ root, catalog: withWake(kws()), fetch });
    await second.open();
    expect(second.wakeModel()?.state).toBe('ready');
    rmSync(path.join(root, 'kws-test', 'orca-keywords.txt'));
    await second.open();
    expect(second.wakeModel()?.state).toBe('absent');
  });

  it('offers the real spotter from the default catalogue for download, at its size, from its own press and its own URL only', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const asked: string[] = [];
    const offline = (async (url: string) => {
      asked.push(String(url));
      throw new Error('no network in tests');
    }) as unknown as typeof fetch;
    const store = createModelStore({ root, catalog: DEFAULT_CATALOG, fetch: offline });
    await store.open();
    expect(store.wakeModel()).toMatchObject({ id: 'kws-gigaspeech-en', bytes: 15_667_804, source: 'github.com', licence: 'Apache-2.0', state: 'absent', selectable: true });
    expect(asked).toEqual([]);
    expect(await store.downloadWake()).toEqual({ kind: 'failed', failure: 'network' });
    expect(asked).toEqual(['https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01-mobile.tar.bz2']);
    expect(listing(root)).toEqual([]);
  });

  it('refuses to download a spotter whose digest is not published, fetching nothing', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const store = createModelStore({ root, catalog: withWake(kws({ sha256: null })), fetch });
    await store.open();
    expect(store.wakeModel()).toMatchObject({ selectable: false, state: 'absent' });
    expect(await store.downloadWake()).toEqual({ kind: 'cancelled' });
    expect(requests).toEqual([]);
  });

  it('deletes a spotter that does not match its checksum, and reports it as failed', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const store = createModelStore({ root, catalog: withWake(kws({ sha256: 'f'.repeat(64) })), fetch });
    await store.open();
    expect(await store.downloadWake()).toEqual({ kind: 'failed', failure: 'checksum' });
    expect(store.wakeModel()).toMatchObject({ state: 'failed', failure: 'checksum' });
    expect(listing(root)).toEqual([]);
  });

  it('has no spotter when the catalogue names none', async () => {
    const { store } = open();
    await store.open();
    expect(store.wakeModel()).toBeNull();
    expect(store.resolvedWake()).toBeNull();
    expect(await store.downloadWake()).toEqual({ kind: 'cancelled' });
  });

  it('will not start the one download while the other runs', async () => {
    const root = path.join(tmp('wake'), 'orca', 'voice');
    const store = createModelStore({ root, catalog: withWake(kws()), fetch });
    await store.open();
    const speech = store.download();
    expect(await store.downloadWake()).toEqual({ kind: 'cancelled' });
    expect(await speech).toEqual({ kind: 'done' });
    expect(requests).not.toContain('/kws.tar.bz2');
  });
});

describe('downloading the three models', () => {
  it('installs each one after another, checks the hash, unpacks the archives and lists only whole model folders', async () => {
    const { store, root } = open();
    await store.open();
    expect(states(store)).toEqual(['silero-vad:absent', 'moonshine-tiny-en:absent', 'kokoro-en:absent']);
    expect(store.resolved()).toBeNull();

    expect(await store.download()).toEqual({ kind: 'done' });

    expect(requests).toEqual(['/vad.onnx', '/stt.tar.bz2', '/tts.tar.bz2']);
    expect(states(store)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:ready', 'kokoro-en:ready']);
    expect(listing(root)).toEqual(['kokoro-en', 'moonshine-tiny-en', 'silero-vad']);
    expect(readFileSync(path.join(root, 'silero-vad', 'vad.onnx'))).toEqual(VAD_BYTES);
    expect(readFileSync(path.join(root, 'moonshine-tiny-en', 'tokens.txt'), 'utf8')).toBe('tok');
    expect(listing(path.join(root, 'kokoro-en'))).toEqual(['lexicon-us-en.txt', 'model.int8.onnx', 'test_wavs', 'tokens.txt', 'voices.bin']);

    const resolved = store.resolved()!;
    expect(resolved.vad).toEqual({ family: 'silero', files: { model: path.join(root, 'silero-vad', 'vad.onnx') } });
    expect(resolved.stt.files).toMatchObject({ tokens: path.join(root, 'moonshine-tiny-en', 'tokens.txt') });
    expect(resolved.tts).toMatchObject({ family: 'kokoro', speaker: 3 });
  });

  it('shows what each model is, what a download costs and where it comes from', async () => {
    const { store } = open();
    await store.open();
    expect(store.models()[1]).toMatchObject({ id: 'moonshine-tiny-en', role: 'stt', name: 'Moonshine', purpose: 'Hears words', bytes: STT.length, licence: 'MIT', source: '127.0.0.1:' + new URL(base).port, state: 'absent', received: 0, failure: null });
  });

  it('fetches a companion file with its model and counts it in the size', async () => {
    const companion = { file: 'lexicon-en-us.txt', url: `${base}/lexicon.txt`, bytes: LEXICON.length, sha256: sha(LEXICON), licence: 'unknown' };
    const withLexicon = tts({ id: 'kitten', family: 'kitten', archive: 'tar.bz2', companions: [companion], files: { model: 'model.int8.onnx', voices: 'voices.bin', tokens: 'tokens.txt', lexicon: 'lexicon-en-us.txt' } });
    const { store, root } = open([vad(), stt(), withLexicon]);
    await store.open();
    expect(store.models()[2]).toMatchObject({ bytes: TTS.length + LEXICON.length, licence: 'Apache-2.0; lexicon-en-us.txt: unknown' });
    expect(await store.download()).toEqual({ kind: 'done' });
    expect(readFileSync(path.join(root, 'kitten', 'lexicon-en-us.txt'))).toEqual(LEXICON);
  });

  it('skips a model that is already installed, including after a restart', async () => {
    const { store, root } = open();
    await store.open();
    await store.download();
    requests = [];
    const again = createModelStore({ root, catalog: catalog(vad(), stt(), tts()), fetch });
    await again.open();
    expect(states(again)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:ready', 'kokoro-en:ready']);
    expect(await again.download()).toEqual({ kind: 'done' });
    expect(requests).toEqual([]);
  });

  it('shares one transfer between callers that ask while it runs', async () => {
    const { store } = open();
    await store.open();
    const [a, b] = await Promise.all([store.download(), store.download()]);
    expect(a).toEqual({ kind: 'done' });
    expect(b).toBe(a);
    expect(requests).toEqual(['/vad.onnx', '/stt.tar.bz2', '/tts.tar.bz2']);
  });
});

describe('a download that cannot be trusted', () => {
  it('deletes a file with the wrong hash, reports it failed, and leaves nothing in the store', async () => {
    const { store, root } = open([vad(), stt({ sha256: sha('something else') }), tts()]);
    await store.open();
    expect(await store.download()).toEqual({ kind: 'failed', failure: 'checksum' });
    expect(states(store)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:failed', 'kokoro-en:absent']);
    expect(store.models()[1]).toMatchObject({ failure: 'checksum', received: 0 });
    expect(listing(root)).toEqual(['silero-vad']);
    expect(requests).toEqual(['/vad.onnx', '/stt.tar.bz2']);
    expect(store.resolved()).toBeNull();
  });

  it('retries a failed model on the next download', async () => {
    const { store } = open([vad(), stt({ sha256: sha('x') }), tts()]);
    await store.open();
    await store.download();
    const { store: fixed } = open([vad(), stt(), tts()]);
    await fixed.open();
    expect(await fixed.download()).toEqual({ kind: 'done' });
  });

  it('will not even open over a model with no published digest, unless the catalogue is a test one', async () => {
    expect(() => open([vad({ sha256: null }), stt(), tts()])).toThrow(/no published digest/);
    const test = open([vad({ sha256: null }), stt(), tts()], { allowUnverified: true });
    await test.store.open();
    expect(await test.store.download()).toEqual({ kind: 'done' });
  });

  it('stops a body bigger than the catalogue says, rather than fill the disk', async () => {
    const { store, root } = open([vad({ url: `${base}/oversize.bin`, sha256: null, bytes: 8 }), stt(), tts()], { allowUnverified: true });
    await store.open();
    expect(await store.download()).toEqual({ kind: 'failed', failure: 'checksum' });
    expect(listing(root)).toEqual([]);
  });

  it('fails a model whose archive lacks a listed file, by name, and installs nothing of it', async () => {
    const { store, root } = open([vad(), stt({ files: { encoder: 'encoder_model.ort', mergedDecoder: 'decoder_model_merged.ort', tokens: 'not-in-the-archive.txt' } }), tts()]);
    await store.open();
    expect(await store.download()).toEqual({ kind: 'failed', failure: 'unpack' });
    expect(listing(root)).toEqual(['silero-vad']);
    expect(states(store)[1]).toBe('moonshine-tiny-en:failed');
  });

  it('fails a file that is not an archive at all', async () => {
    const { store, root } = open([vad(), stt({ url: `${base}/vad.onnx`, bytes: VAD_BYTES.length, sha256: sha(VAD_BYTES) }), tts()]);
    await store.open();
    expect(await store.download()).toEqual({ kind: 'failed', failure: 'unpack' });
    expect(listing(root)).toEqual(['silero-vad']);
  });

  it.each(['/silent.bin', '/stall.bin'])('calls a transfer that goes quiet (%s) a network failure, and keeps nothing', async (route) => {
    const { store, root } = open([vad({ url: `${base}${route}` }), stt(), tts()], { stallMs: 200 });
    await store.open();
    expect(await store.download()).toEqual({ kind: 'failed', failure: 'network' });
    expect(store.models()[0]).toMatchObject({ state: 'failed', failure: 'network' });
    expect(listing(root)).toEqual([]);
  });

  it('gives a quiet transfer thirty seconds before it calls it stalled', () => {
    expect(STALL_MS).toBe(30_000);
  });

  it('calls a missing file or an unreachable server a network failure', async () => {
    const missing = open([vad({ url: `${base}/nope.onnx` }), stt(), tts()]);
    await missing.store.open();
    expect(await missing.store.download()).toEqual({ kind: 'failed', failure: 'network' });

    const down = open([vad({ url: 'http://127.0.0.1:1/vad.onnx' }), stt(), tts()]);
    await down.store.open();
    expect(await down.store.download()).toEqual({ kind: 'failed', failure: 'network' });
    expect(listing(down.root)).toEqual([]);
  });
});

describe('cancelling', () => {
  it('stops the transfer, removes the partial file, and puts the model back to absent', async () => {
    const { store, root } = open([vad({ url: `${base}/stall.bin` }), stt(), tts()]);
    await store.open();
    stalled = new Promise<void>((resolve) => (onStall = resolve));
    const download = store.download();
    await stalled;
    await waitUntil(() => listing(root).includes('silero-vad.0.part'));
    expect(store.models()[0]!.state).toBe('downloading');
    store.cancel();
    expect(await download).toEqual({ kind: 'cancelled' });
    expect(listing(root)).toEqual([]);
    expect(store.models()[0]).toMatchObject({ state: 'absent', received: 0, failure: null });
    expect(requests).toEqual(['/stall.bin']);
  });

  it('stops tar when cancelled while it unpacks, and installs nothing of that model', async () => {
    let tar: Promise<void> | undefined;
    let unpacking = () => undefined as void;
    const started = new Promise<void>((resolve) => (unpacking = resolve));
    const { store, root } = open([vad(), stt(), tts()], {
      extract: (archive, into, signal) => {
        tar = extractWithTar(archive, into, signal);
        unpacking();
        return tar;
      },
    });
    await store.open();
    const download = store.download();
    await started;
    store.cancel();
    expect(await download).toEqual({ kind: 'cancelled' });
    await expect(tar).rejects.toThrow();
    expect(listing(root)).toEqual(['silero-vad']);
    expect(states(store)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:absent', 'kokoro-en:absent']);
  });

  it('installs nothing when the cancel comes just after unpacking', async () => {
    const { store, root } = open([vad(), stt(), tts()], {
      extract: async (archive, into, signal) => {
        await extractWithTar(archive, into, signal);
        store.cancel();
      },
    });
    await store.open();
    expect(await store.download()).toEqual({ kind: 'cancelled' });
    expect(listing(root)).toEqual(['silero-vad']);
  });

  it('does nothing when no download is running', async () => {
    const { store } = open();
    await store.open();
    store.cancel();
    expect(await store.download()).toEqual({ kind: 'done' });
  });

  it('waits for a cancelled unpacker to exit, so nothing still writes into the folder it then removes', async () => {
    const dir = tmp('exit');
    const [ready, exited] = [path.join(dir, 'ready'), path.join(dir, 'exited')];
    const controller = new AbortController();
    const unpacker = `trap 'sleep 0.3; touch "$0"; exit 1' TERM; touch "$1"; while :; do sleep 0.05; done`;
    const run = runUntilExit('sh', ['-c', unpacker, exited, ready], controller.signal);
    await vi.waitFor(() => expect(existsSync(ready)).toBe(true));
    controller.abort();
    await expect(run).rejects.toThrow();
    expect(existsSync(exited)).toBe(true);
  });
});

describe('after a crash', () => {
  it('deletes the leftover part and stage files when it opens, and keeps the models that are whole', async () => {
    const { store, root } = open();
    await store.open();
    await store.download();
    rmSync(path.join(root, 'kokoro-en'), { recursive: true });
    mkdirSync(path.join(root, 'kokoro-en.tmp', 'unpacked'), { recursive: true });
    writeFileSync(path.join(root, 'kokoro-en.tmp', 'unpacked', 'half'), 'x');
    writeFileSync(path.join(root, 'kokoro-en.0.part'), 'partial');
    rmSync(path.join(root, 'moonshine-tiny-en', 'tokens.txt'));

    const restarted = createModelStore({ root, catalog: catalog(vad(), stt(), tts()), fetch });
    await restarted.open();
    await restarted.open();
    expect(listing(root)).toEqual(['moonshine-tiny-en', 'silero-vad']);
    expect(states(restarted)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:absent', 'kokoro-en:absent']);
    expect(await restarted.download()).toEqual({ kind: 'done' });
    expect(states(restarted)).toEqual(['silero-vad:ready', 'moonshine-tiny-en:ready', 'kokoro-en:ready']);
  });
});

describe('progress', () => {
  const chunked = (count: number): { fetch: typeof fetch; body: Buffer } => {
    const body = Buffer.alloc(count * 1024, 7);
    const answer = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (let i = 0; i < count; i++) controller.enqueue(body.subarray(i * 1024, (i + 1) * 1024));
            controller.close();
          },
        }),
        { status: 200 },
      );
    return { fetch: (async () => answer()) as typeof fetch, body };
  };

  async function run(count: number, clock: () => number) {
    const { fetch: quick, body } = chunked(count);
    const { store } = open([vad({ bytes: body.length, sha256: sha(body) }), stt(), tts()], { fetch: quick, clock });
    await store.open();
    const received: number[] = [];
    store.onChange(() => {
      const now = store.models()[0]!.received;
      if (received.at(-1) !== now) received.push(now);
    });
    await store.download();
    return { received, size: body.length };
  }

  it('reaches the pages about four times a second, however fast the bytes come', async () => {
    const { received, size } = await run(200, () => 1_000);
    expect(received).toEqual([0, size]);
    const slow = await run(60, ((now) => () => (now += 1_000))(0));
    expect(slow.received.length).toBeGreaterThanOrEqual(60);
  });

  it('reports bytes received while it runs, rising, and the whole size when ready', async () => {
    const { received, size } = await run(40, ((now) => () => (now += PROGRESS_EVERY_MS))(0));
    const climbing = received.filter((n) => n > 0 && n < size);
    expect(climbing.length).toBeGreaterThan(10);
    expect([...climbing].sort((a, b) => a - b)).toEqual(climbing);
    expect(received.at(-1)).toBe(size);
  });
});

async function waitUntil(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timed out waiting');
}

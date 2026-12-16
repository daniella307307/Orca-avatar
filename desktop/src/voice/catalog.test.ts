// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATALOG, DEFAULT_SELECTION, downloadBytes, FILE_KEYS, licenceOf, loadCatalog, MODELS, parseCatalog, ROLE_OF, roleOf, selected, selectedWake, sourceHost, type Catalog } from './catalog';

const entry = (id: string) => MODELS.find((m) => m.id === id)!;

describe('the default catalogue', () => {
  it('chooses one verified model for each role', () => {
    const chosen = selected(DEFAULT_CATALOG);
    expect(chosen.map(roleOf)).toEqual(['vad', 'stt', 'tts']);
    expect(chosen.map((m) => m.id)).toEqual([DEFAULT_SELECTION.vad, DEFAULT_SELECTION.stt, DEFAULT_SELECTION.tts]);
    for (const model of chosen) expect(model.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('lists every model by https from GitHub, with each file a relative path of the kind its family needs', () => {
    for (const model of MODELS) {
      expect(sourceHost(model)).toBe('github.com');
      expect(new URL(model.url).protocol).toBe('https:');
      expect(Object.keys(model.files).sort()).toEqual([...FILE_KEYS[model.family]].sort());
      for (const file of Object.values<string>(model.files)) expect(file.startsWith('/') || file.includes('..')).toBe(false);
      expect(ROLE_OF[model.family]).toBe(roleOf(model));
    }
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
  });

  it('counts a companion file in what one download costs, and names its licence as unknown', () => {
    const kitten = entry('kitten-nano-en');
    expect(downloadBytes(kitten)).toBe(31_220_690 + 6_305_773);
    expect(licenceOf(kitten)).toBe('Apache-2.0; lexicon-en-us.txt: unknown');
    expect(downloadBytes(entry('moonshine-tiny-en'))).toBe(29_858_559);
  });

  it('refuses a model with no published digest as a choice, and a model that cannot do the job', () => {
    const choose = (patch: Partial<Catalog['selection']>): Catalog => ({ ...DEFAULT_CATALOG, selection: { ...DEFAULT_SELECTION, ...patch } });
    expect(() => selected(choose({ stt: 'whisper-tiny-en' }))).toThrow(/no published digest/);
    expect(selected(choose({ stt: 'whisper-tiny-en' }), { allowUnverified: true })).toHaveLength(3);
    expect(() => selected(choose({ stt: 'kokoro-en' }))).toThrow(/does not do stt/);
    expect(() => selected(choose({ tts: 'nothing' }))).toThrow(/not in the catalogue/);
    const unsure = { ...entry('kitten-nano-en'), companions: [{ ...entry('kitten-nano-en').companions[0]!, sha256: null }] };
    expect(() => selected({ models: [...MODELS.filter((m) => m.id !== 'kitten-nano-en'), unsure], selection: { ...DEFAULT_SELECTION, tts: 'kitten-nano-en' } })).toThrow(/no published digest/);
  });
});

describe('the keyword spotter in the default catalogue', () => {
  const wake = entry('kws-gigaspeech-en');

  it('is a separate entry of the keyword family, apart from the three models', () => {
    expect(roleOf(wake)).toBe('wake');
    expect(DEFAULT_SELECTION.wake).toBe('kws-gigaspeech-en');
    expect(selected(DEFAULT_CATALOG).map((m) => m.id)).not.toContain('kws-gigaspeech-en');
    expect(Object.keys(wake.files).sort()).toEqual(['decoder', 'encoder', 'joiner', 'keywords', 'tokens']);
  });

  it('has the size the release lists, from the sherpa-onnx kws-models release, and a licence', () => {
    expect(wake.bytes).toBe(15_667_804);
    expect(downloadBytes(wake)).toBe(15_667_804);
    expect(wake.url).toBe('https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01-mobile.tar.bz2');
    expect(sourceHost(wake)).toBe('github.com');
    expect(wake.licence).toBe('Apache-2.0');
  });

  it('is selectable, with the digest the release publishes in its checksum.txt', () => {
    expect(wake.sha256).toBe('2e6ac2577310bfa2f4b6b5fab0478b868c9d0b2cb2c51b3e13b50581b588864d');
    expect(selectedWake(DEFAULT_CATALOG)).toMatchObject({ selectable: true, entry: { id: 'kws-gigaspeech-en' } });
  });

  it('writes “hey orca” as an open-vocabulary keyword, in the model’s own tokens, with no training', () => {
    expect(wake.keywords).toMatch(/^▁HE Y ▁OR CA .*@HEY_ORCA\n$/);
  });

  it('is not a choice for any of the three jobs, and a catalogue may name none', () => {
    expect(() => selected({ ...DEFAULT_CATALOG, selection: { ...DEFAULT_SELECTION, stt: 'kws-gigaspeech-en' } }, { allowUnverified: true })).toThrow(/does not do stt/);
    expect(selectedWake({ ...DEFAULT_CATALOG, selection: { vad: 'silero-vad', stt: 'moonshine-tiny-en', tts: 'kokoro-en' } })).toBeNull();
    expect(() => selectedWake({ ...DEFAULT_CATALOG, selection: { ...DEFAULT_SELECTION, wake: 'kokoro-en' } })).toThrow(/not a keyword spotter/);
    expect(() => selectedWake({ ...DEFAULT_CATALOG, selection: { ...DEFAULT_SELECTION, wake: 'nothing' } })).toThrow(/not in the catalogue/);
  });
});

interface Raw {
  models: { [key: string]: unknown; files: Record<string, string> }[];
  selection: Record<string, string>;
}

const good = (): Raw => ({
  models: [
    { id: 'v', family: 'silero', name: 'V', purpose: 'p', url: 'http://127.0.0.1:1/v.onnx', bytes: 3, sha256: null, licence: 'MIT', archive: 'file', files: { model: 'v.onnx' } },
    { id: 's', family: 'moonshine', name: 'S', purpose: 'p', url: 'http://127.0.0.1:1/s.tar.bz2', bytes: 4, sha256: 'a'.repeat(64), licence: 'MIT', archive: 'tar.bz2', files: { encoder: 'e', mergedDecoder: 'd', tokens: 't' } },
    { id: 't', family: 'kokoro', name: 'T', purpose: 'p', url: 'http://127.0.0.1:1/t.tar.bz2', bytes: 5, sha256: null, licence: 'MIT', archive: 'tar.bz2', files: { model: 'm', voices: 'v', tokens: 't', lexicon: 'l' }, speaker: 2 },
  ],
  selection: { vad: 'v', stt: 's', tts: 't' },
});

describe('a catalogue read from a file', () => {
  it('accepts a well-formed one, with digests optional', () => {
    const catalog = parseCatalog(good());
    expect(catalog.models.map((m) => m.id)).toEqual(['v', 's', 't']);
    expect(catalog.models[2]).toMatchObject({ family: 'kokoro', speaker: 2, companions: [] });
  });

  it.each([
    ['an unknown family', (c: Raw) => void (c.models[0]!['family'] = 'bark'), /family/],
    ['a missing file key', (c: Raw) => void delete c.models[1]!.files['tokens'], /files must name exactly/],
    ['an extra file key', (c: Raw) => void (c.models[0]!.files['extra'] = 'x'), /files must name exactly/],
    ['a path that climbs out', (c: Raw) => void (c.models[0]!.files['model'] = '../../etc/passwd'), /inside the model's folder/],
    ['an absolute path', (c: Raw) => void (c.models[0]!.files['model'] = '/etc/passwd'), /inside the model's folder/],
    ['a malformed digest', (c: Raw) => void (c.models[1]!['sha256'] = 'abc'), /hex digits/],
    ['a file: address', (c: Raw) => void (c.models[0]!['url'] = 'file:///etc/passwd'), /http\(s\)/],
    ['a negative size', (c: Raw) => void (c.models[0]!['bytes'] = -1), /bytes/],
    ['a selection of the wrong kind', (c: Raw) => void (c.selection['vad'] = 's'), /does not do vad/],
  ])('refuses %s', (_what, break_, message) => {
    const catalog = good();
    break_(catalog);
    expect(() => parseCatalog(catalog)).toThrow(message);
  });

  it('reads a keyword spotter with its keywords, and refuses one without', () => {
    const spotter = { id: 'k', family: 'kws', name: 'K', purpose: 'p', url: 'http://127.0.0.1:1/k.tar.bz2', bytes: 5, sha256: null, licence: 'Apache-2.0', archive: 'tar.bz2', files: { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't', keywords: 'k.txt' }, keywords: '▁HE Y @HEY' };
    const withWake = (m: object): Raw => ({ ...good(), models: [...good().models, m as Raw['models'][number]], selection: { ...good().selection, wake: 'k' } });
    expect(parseCatalog(withWake(spotter)).models.at(-1)).toMatchObject({ family: 'kws', keywords: '▁HE Y @HEY' });
    expect(selectedWake(parseCatalog(withWake(spotter)), { allowUnverified: true })?.entry.id).toBe('k');
    expect(() => parseCatalog(withWake({ ...spotter, keywords: undefined }))).toThrow(/keywords/);
    expect(() => parseCatalog({ ...withWake(spotter), selection: { ...good().selection, wake: 's' } })).toThrow(/not a keyword spotter/);
  });

  it('refuses what is not a catalogue at all', () => {
    expect(() => parseCatalog(null)).toThrow(/models/);
    expect(() => parseCatalog({ models: [] })).toThrow(/models/);
  });
});

describe('choosing the catalogue', () => {
  const files = { '/tmp/c.json': JSON.stringify(good()) };
  const read = (file: string) => files[file as keyof typeof files];

  it('uses the built-in one, strictly, unless a scripted test run names another file', () => {
    expect(loadCatalog({}, read)).toEqual({ catalog: DEFAULT_CATALOG, allowUnverified: false });
    expect(loadCatalog({ ORCA_E2E_VOICE_CATALOG: '/tmp/c.json' }, read).catalog).toBe(DEFAULT_CATALOG);
    expect(loadCatalog({ ORCA_E2E_VOICE: 'on', ORCA_E2E_VOICE_CATALOG: '/tmp/c.json' }, read).catalog).toBe(DEFAULT_CATALOG);
    const test = loadCatalog({ ORCA_E2E_VOICE: 'scripted', ORCA_E2E_VOICE_CATALOG: '/tmp/c.json' }, read);
    expect(test.allowUnverified).toBe(true);
    expect(test.catalog.models.map((m) => m.id)).toEqual(['v', 's', 't']);
  });
});

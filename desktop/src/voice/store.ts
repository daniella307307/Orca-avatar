import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { VoiceDownloadFailure, VoiceModel, VoiceModelState } from '../../../src/platform/contract';
import { downloadBytes, licenceOf, resolveModel, roleOf, selected, selectedWake, sourceHost, type Catalog, type ModelEntry, type ResolvedModels, type ResolvedWake } from './catalog';

/** Settles on 'close', because on abort Node rejects as soon as it sends the kill, while the program may still be writing. */
export const runUntilExit = (file: string, args: readonly string[], signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    let failure: Error | null = null;
    execFile(file, args, { signal }, (error) => {
      failure = error;
    }).once('close', () => (failure ? reject(failure) : resolve()));
  });

export const extractWithTar = (archive: string, into: string, signal: AbortSignal): Promise<void> =>
  runUntilExit('tar', ['-xjf', archive, '-C', into, '--no-same-owner'], signal);

export const PROGRESS_EVERY_MS = 250;

export const STALL_MS = 30_000;

export interface StoreDeps {
  readonly root: string;
  readonly catalog: Catalog;
  readonly fetch: typeof fetch;
  readonly extract?: (archive: string, into: string, signal: AbortSignal) => Promise<void>;
  readonly allowUnverified?: boolean;
  readonly stallMs?: number;
  readonly clock?: () => number;
  readonly log?: Pick<Console, 'error'>;
}

export type DownloadOutcome = { readonly kind: 'done' } | { readonly kind: 'cancelled' } | { readonly kind: 'failed'; readonly failure: VoiceDownloadFailure };

export interface ModelStore {
  /** Clears what a crashed run left behind, then reads what is installed. Safe to call again. */
  open(): Promise<void>;
  models(): readonly VoiceModel[];
  /** Absolute paths for the engine, or null while any model is missing. */
  resolved(): ResolvedModels | null;
  /** Fetches every model still missing, one after another, stopping at the first that fails. */
  download(): Promise<DownloadOutcome>;
  wakeModel(): VoiceModel | null;
  resolvedWake(): ResolvedWake | null;
  /** Fetches the spotter alone. Refused, as `cancelled`, while the other download runs or when it has no published digest. */
  downloadWake(): Promise<DownloadOutcome>;
  cancel(): void;
  onChange(listener: () => void): () => void;
}

interface Progress {
  readonly state: VoiceModelState;
  readonly received: number;
  readonly failure: VoiceDownloadFailure | null;
}

const ABSENT: Progress = { state: 'absent', received: 0, failure: null };

class Failed extends Error {
  constructor(readonly failure: VoiceDownloadFailure) {
    super(failure);
  }
}

export function createModelStore(deps: StoreDeps): ModelStore {
  const { root, fetch: get, extract = extractWithTar, allowUnverified = false, stallMs = STALL_MS, clock = Date.now, log = console } = deps;
  const entries = selected(deps.catalog, { allowUnverified });
  const wake = selectedWake(deps.catalog, { allowUnverified });
  const progress = new Map<string, Progress>([...entries, ...(wake ? [wake.entry] : [])].map((e) => [e.id, ABSENT]));
  const listeners = new Set<() => void>();
  let running: { readonly kind: 'speech' | 'wake'; readonly promise: Promise<DownloadOutcome>; readonly controller: AbortController } | null = null;
  let lastEmit = 0;

  const folder = (entry: ModelEntry) => path.join(root, entry.id);

  function emit(): void {
    lastEmit = clock();
    for (const listener of [...listeners]) listener();
  }
  function set(entry: ModelEntry, next: Progress, { throttled = false }: { throttled?: boolean } = {}): void {
    progress.set(entry.id, next);
    if (!throttled || clock() - lastEmit >= PROGRESS_EVERY_MS) emit();
  }

  async function complete(entry: ModelEntry, dir: string): Promise<boolean> {
    try {
      const found = await Promise.all(Object.values(entry.files).map((file) => stat(path.join(dir, file))));
      return found.every((s) => s.isFile());
    } catch {
      return false;
    }
  }

  async function fetchTo(source: { url: string; bytes: number; sha256: string | null }, file: string, cancelled: AbortSignal, onBytes: (received: number) => void): Promise<void> {
    const stalled = new AbortController();
    const watchdog = setTimeout(() => stalled.abort(), stallMs);
    try {
      let response: Response;
      try {
        response = await get(source.url, { signal: AbortSignal.any([cancelled, stalled.signal]) });
      } catch (error) {
        if (cancelled.aborted) throw error;
        throw new Failed('network');
      }
      if (!response.ok || !response.body) throw new Failed('network');
      watchdog.refresh();
      const hash = createHash('sha256');
      let received = 0;
      const out = await open(file, 'w', 0o600).catch(() => {
        throw new Failed('disk');
      });
      try {
        const reader = response.body.getReader();
        for (;;) {
          const chunk = await reader.read().catch((error: unknown) => {
            if (cancelled.aborted) throw error;
            throw new Failed('network');
          });
          if (chunk.done) break;
          watchdog.refresh();
          received += chunk.value.length;
          if (received > source.bytes) {
            await reader.cancel().catch(() => undefined);
            throw new Failed('checksum');
          }
          hash.update(chunk.value);
          await out.write(chunk.value).catch(() => {
            throw new Failed('disk');
          });
          onBytes(received);
        }
      } finally {
        await out.close();
      }
      if (received !== source.bytes || (source.sha256 !== null && hash.digest('hex') !== source.sha256)) throw new Failed('checksum');
    } finally {
      clearTimeout(watchdog);
    }
  }

  async function install(entry: ModelEntry, signal: AbortSignal): Promise<void> {
    const stage = path.join(root, `${entry.id}.tmp`);
    const parts = [{ url: entry.url, bytes: entry.bytes, sha256: entry.sha256, file: path.basename(new URL(entry.url).pathname) }, ...entry.companions.map((c) => ({ url: c.url, bytes: c.bytes, sha256: c.sha256, file: c.file }))];
    const partFiles = parts.map((_, i) => path.join(root, `${entry.id}.${i}.part`));
    const sizes = parts.map(() => 0);
    try {
      await rm(stage, { recursive: true, force: true });
      await mkdir(path.join(stage, 'downloads'), { recursive: true });
      for (const [i, part] of parts.entries()) {
        await fetchTo(part, partFiles[i]!, signal, (received) => {
          sizes[i] = received;
          set(entry, { state: 'downloading', received: sizes.reduce((a, b) => a + b, 0), failure: null }, { throttled: true });
        });
        await rename(partFiles[i]!, path.join(stage, 'downloads', part.file));
      }
      let model = path.join(stage, 'model');
      const [main, ...companions] = parts;
      if (entry.archive === 'file') {
        await mkdir(model);
        await rename(path.join(stage, 'downloads', main!.file), path.join(model, main!.file));
      } else {
        const unpacked = path.join(stage, 'unpacked');
        await mkdir(unpacked);
        await extract(path.join(stage, 'downloads', main!.file), unpacked, signal).catch((error: unknown) => {
          if (signal.aborted) throw error;
          throw new Failed('unpack');
        });
        // An archive holds one folder named for the release; its contents are the model.
        const top = await readdir(unpacked, { withFileTypes: true });
        model = top.length === 1 && top[0]!.isDirectory() ? path.join(unpacked, top[0]!.name) : unpacked;
      }
      for (const companion of companions) await rename(path.join(stage, 'downloads', companion.file), path.join(model, companion.file));
      if (entry.keywords !== undefined) await writeFile(path.join(model, (entry.files as Readonly<Record<string, string>>)['keywords']!), entry.keywords, { mode: 0o600 });
      if (!(await complete(entry, model))) throw new Failed('unpack');
      signal.throwIfAborted();
      await rm(folder(entry), { recursive: true, force: true });
      await rename(model, folder(entry));
    } finally {
      await rm(stage, { recursive: true, force: true });
      await Promise.all(partFiles.map((file) => rm(file, { force: true })));
    }
  }

  async function downloadAll(list: readonly ModelEntry[], signal: AbortSignal): Promise<DownloadOutcome> {
    await mkdir(root, { recursive: true, mode: 0o700 });
    for (const entry of list) {
      if (progress.get(entry.id)?.state === 'ready') continue;
      set(entry, { state: 'downloading', received: 0, failure: null });
      try {
        await install(entry, signal);
        set(entry, { state: 'ready', received: downloadBytes(entry), failure: null });
      } catch (error) {
        if (signal.aborted) {
          set(entry, ABSENT);
          return { kind: 'cancelled' };
        }
        const failure = error instanceof Failed ? error.failure : 'disk';
        if (!(error instanceof Failed)) log.error(`[orca] installing the voice model ${entry.id} failed`, error);
        set(entry, { state: 'failed', received: 0, failure });
        return { kind: 'failed', failure };
      }
    }
    return { kind: 'done' };
  }

  function describe(entry: ModelEntry, selectable = true): VoiceModel {
    const { state, received, failure } = progress.get(entry.id) ?? ABSENT;
    return {
      id: entry.id,
      role: roleOf(entry),
      name: entry.name,
      purpose: entry.purpose,
      bytes: downloadBytes(entry),
      licence: licenceOf(entry),
      source: sourceHost(entry),
      state,
      received,
      failure,
      selectable,
    };
  }

  function begin(kind: 'speech' | 'wake', list: readonly ModelEntry[]): Promise<DownloadOutcome> {
    if (running) return kind === running.kind ? running.promise : Promise.resolve({ kind: 'cancelled' });
    if (list.length === 0) return Promise.resolve({ kind: 'cancelled' });
    const controller = new AbortController();
    const promise = downloadAll(list, controller.signal).finally(() => {
      running = null;
    });
    running = { kind, promise, controller };
    return promise;
  }

  return {
    async open() {
      await mkdir(root, { recursive: true, mode: 0o700 });
      for (const name of await readdir(root)) {
        if (name.endsWith('.part') || name.endsWith('.tmp')) await rm(path.join(root, name), { recursive: true, force: true });
      }
      for (const entry of [...entries, ...(wake ? [wake.entry] : [])]) {
        if (running && progress.get(entry.id)?.state === 'downloading') continue;
        progress.set(entry.id, (await complete(entry, folder(entry))) ? { state: 'ready', received: downloadBytes(entry), failure: null } : ABSENT);
      }
      emit();
    },
    models: () => entries.map((entry) => describe(entry)),
    wakeModel: () => (wake ? describe(wake.entry, wake.selectable) : null),
    resolvedWake: () => (wake && progress.get(wake.entry.id)?.state === 'ready' ? (resolveModel(wake.entry, folder(wake.entry)) as ResolvedWake) : null),
    resolved() {
      if (entries.some((e) => progress.get(e.id)?.state !== 'ready')) return null;
      const [vad, stt, tts] = entries.map((e) => resolveModel(e, folder(e)));
      return { vad, stt, tts } as ResolvedModels;
    },
    download: () => begin('speech', entries),
    downloadWake: () => begin('wake', wake?.selectable ? [wake.entry] : []),
    cancel: () => running?.controller.abort(),
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

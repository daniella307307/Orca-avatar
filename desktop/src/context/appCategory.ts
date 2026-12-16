import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isAppCategory, type AppCategory, type KnownApp } from '../../../src/context/model';
import WATCH_SCRIPT from './appCategoryWatch.js?raw';

/** Whether the GNOME extension is doing its job while the switch is on. `missing` means the switch is on and nothing answers. */
export type ExtensionState = 'off' | 'running' | 'missing';

export type Watch = (onLine: (line: string) => void, onEnd: () => void) => { end(): void };

export const RENEW_SECONDS = 30;
export const RETRY_MS = 60_000;
export const HOLD_MS = 60_000;

/**
 * The watch as ORCA runs it: `appCategoryWatch.js` in gjs, which GNOME Shell itself depends on, and no D-Bus library.
 * Its stdin is a pipe that only ORCA holds, so it ends when ORCA ends the watch, and also when ORCA dies, SIGKILL included.
 */
export function systemWatch(env: NodeJS.ProcessEnv, renewSeconds = RENEW_SECONDS): Watch {
  return (onLine, onEnd) => {
    const child = spawn('gjs', ['-c', WATCH_SCRIPT, String(renewSeconds)], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    let ended = false;
    const end = () => {
      if (!ended) {
        ended = true;
        onEnd();
      }
    };
    createInterface({ input: child.stdout }).on('line', onLine);
    child.on('error', end);
    child.on('close', end);
    return { end: () => void child.stdin.end() };
  };
}

export function parseWord(line: string): AppCategory | null {
  const word = line.trim();
  return isAppCategory(word) ? word : null;
}

export function parseHoldMs(raw: string | undefined): number {
  const ms = Number(raw);
  return raw !== undefined && Number.isInteger(ms) && ms >= 1 && ms <= HOLD_MS ? ms : HOLD_MS;
}

export interface AppCategoryDeps {
  readonly watch: Watch;
  /** The switch is on and context is not paused. */
  readonly wanted: () => boolean;
  /** The extension is running, or missing, or the reader is off: for the privacy page. */
  readonly state: (state: ExtensionState) => void;
  /** A category has held for `holdMs`. Switching windows does not reach here. */
  readonly held: (word: KnownApp) => void;
  readonly holdMs?: number;
  readonly retryMs?: number;
}

export interface AppCategoryReader {
  current(): KnownApp | null;
  state(): ExtensionState;
  /** Looks again at whether it should be running: after a switch or pause changed, and when the computer wakes. */
  sync(): void;
  stop(): void;
}

export function createAppCategory({ watch, wanted, state: report, held, holdMs = HOLD_MS, retryMs = RETRY_MS }: AppCategoryDeps): AppCategoryReader {
  let state: ExtensionState = 'off';
  let word: AppCategory = 'none';
  let generation = 0;
  let watcher: { end(): void } | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let hold: ReturnType<typeof setTimeout> | undefined;

  const setState = (next: ExtensionState) => {
    if (next === state) return;
    state = next;
    report(state);
  };

  const release = () => {
    generation++;
    watcher?.end();
    watcher = null;
    clearTimeout(retry);
    clearTimeout(hold);
    word = 'none';
  };

  function see(next: AppCategory) {
    if (next === word) return;
    word = next;
    clearTimeout(hold);
    if (next !== 'none') hold = setTimeout(() => held(next), holdMs);
  }

  function markMissing() {
    release();
    setState('missing');
    retry = setTimeout(sync, retryMs);
  }

  function begin() {
    const mine = ++generation;
    const started = watch(
      (line) => {
        const next = parseWord(line);
        if (mine !== generation || next === null) return;
        setState('running');
        see(next);
      },
      () => mine === generation && markMissing(),
    );
    if (mine === generation) watcher = started;
  }

  function end() {
    release();
    setState('off');
  }

  function sync() {
    if (wanted()) {
      if (watcher === null) begin();
    } else if (watcher !== null || state !== 'off') end();
  }

  return {
    current: () => (word === 'none' ? null : word),
    state: () => state,
    sync,
    stop: end,
  };
}

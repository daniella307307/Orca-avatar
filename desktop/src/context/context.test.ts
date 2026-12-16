import { describe, expect, it, vi } from 'vitest';
import { CONTEXT_LOG_KEY, MODE_KEY } from '../../../src/context/model';
import { PRIVACY_KEY } from '../../../src/context/privacy';
import { openDatabase } from '../state/db';
import { createContext, parseModeInput } from './context';

const START = Date.parse('2026-12-13T14:03:00Z');

function setup() {
  const db = openDatabase(':memory:');
  const publish = vi.fn((key: string, value: string) => db.kv.set(key, value));
  let now = START;
  const context = createContext({ kv: db.kv, publish, clock: () => now });
  const state = () => context.mode();
  return { db, publish, context, state, tick: (ms: number) => (now += ms) };
}

describe('the mode', () => {
  it('starts with none', () => {
    expect(setup().state()).toEqual({ mode: null });
  });

  it('is set, published once, and remembered with the time it began', () => {
    const { context, publish } = setup();
    expect(context.setMode('coding', 'tray')).toEqual({ ok: true, state: { mode: 'coding', since: START } });
    expect(publish).toHaveBeenCalledWith(MODE_KEY, JSON.stringify({ mode: 'coding', since: START }));
  });

  it('keeps its start time when the same mode is chosen again', () => {
    const { context, publish, tick, state } = setup();
    context.setMode('studying', 'tray');
    tick(60_000);
    context.setMode('studying', 'world');
    expect(state()).toEqual({ mode: 'studying', since: START });
    expect(publish.mock.calls.filter(([key]) => key === MODE_KEY)).toHaveLength(1);
  });

  it('can be cleared', () => {
    const { context, state } = setup();
    context.setMode('working', 'tray');
    context.setMode(null, 'tray');
    expect(state()).toEqual({ mode: null });
  });

  it('survives a restart', () => {
    const first = setup();
    first.context.setMode('relaxing', 'tray');
    expect(createContext({ kv: first.db.kv, publish: vi.fn() }).mode().mode).toBe('relaxing');
  });

  it('reads a damaged stored value as none', () => {
    const { db } = setup();
    db.kv.set(MODE_KEY, '{"mode":"flying","since":"yesterday"}');
    expect(createContext({ kv: db.kv, publish: vi.fn() }).mode().mode).toBeNull();
  });
});

describe('a mode a page asks for', () => {
  it('is a mode, no mode, or no choice at all', () => {
    expect(parseModeInput('coding')).toEqual({ mode: 'coding' });
    expect(parseModeInput(null)).toEqual({ mode: null });
    expect(parseModeInput('none')).toEqual({ mode: null });
    expect(parseModeInput('flying')).toBeNull();
    expect(parseModeInput(undefined)).toBeNull();
  });
});

describe('the context log', () => {
  it('records each change with when, what and where it was made', () => {
    const { context, tick } = setup();
    context.setMode('coding', 'tray');
    tick(5_000);
    context.setMode(null, 'tool');
    expect(context.log()).toEqual([
      { at: START, level: 0, kind: 'mode', value: 'coding', source: 'tray' },
      { at: START + 5_000, level: 0, kind: 'mode', value: null, source: 'tool' },
    ]);
  });

  it('records nothing for a repeat of the mode they are already in', () => {
    const { context } = setup();
    context.setMode('coding', 'tray');
    context.setMode('coding', 'world');
    expect(context.log()).toHaveLength(1);
  });

  it('keeps the last 20 and publishes them under its own key', () => {
    const { context, publish } = setup();
    for (let i = 0; i < 30; i++) context.setMode(i % 2 === 0 ? 'coding' : 'working', 'tray');
    expect(context.log()).toHaveLength(20);
    expect(JSON.parse(publish.mock.calls.filter(([k]) => k === CONTEXT_LOG_KEY).at(-1)![1] as string)).toHaveLength(20);
  });

  it('survives a restart, and clears', () => {
    const first = setup();
    first.context.setMode('studying', 'companion');
    const again = createContext({ kv: first.db.kv, publish: (k, v) => first.db.kv.set(k, v) });
    expect(again.log()).toHaveLength(1);
    again.clearLog();
    expect(again.log()).toEqual([]);
    expect(createContext({ kv: first.db.kv, publish: vi.fn() }).log()).toEqual([]);
  });
});

describe('focus in the context log', () => {
  it('joins the log with its source, and is left out while context is paused', () => {
    const { context } = setup();
    context.recordFocus('start', 'tray');
    context.pause('context', 'hour');
    context.recordFocus('end', 'tool');
    expect(context.log()).toEqual([{ at: START, level: 0, kind: 'focus', value: 'start', source: 'tray' }]);
    context.resume('context');
    context.recordFocus('end', 'world');
    expect(context.log().map((e) => e.value)).toEqual(['start', 'end']);
  });
});

describe('the app category in the context log', () => {
  it('joins the log as level 1 with no app id, and is left out while context is paused', () => {
    const { context } = setup();
    context.recordApp('code');
    context.pause('context', 'hour');
    context.recordApp('browser');
    expect(context.log()).toEqual([{ at: START, level: 1, kind: 'app', value: 'code', source: 'gnome' }]);
  });
});

describe('text shared from VS Code in the context log', () => {
  it('joins the log as a line count with no content, and is left out while context is paused', () => {
    const { context } = setup();
    context.recordShare(12);
    context.pause('context', 'hour');
    context.recordShare(3);
    expect(context.log()).toEqual([{ at: START, level: 2, kind: 'share', value: 12, source: 'vscode' }]);
  });
});

describe('turning modes off', () => {
  it('clears the mode, refuses a new one from anywhere, and leaves the log alone', () => {
    const { context } = setup();
    context.setMode('coding', 'tray');
    context.set('modes', false);
    expect(context.mode().mode).toBeNull();
    expect(context.noted()).toBeNull();
    expect(context.setMode('working', 'tray')).toEqual({ ok: false, error: 'off' });
    expect(context.setMode('working', 'tool')).toEqual({ ok: false, error: 'off' });
    expect(context.log()).toHaveLength(1);
    context.set('modes', true);
    expect(context.setMode('working', 'tray').ok).toBe(true);
  });
});

describe('pausing context', () => {
  it('records nothing and keeps the mode out of the note, and refuses her tool', () => {
    const { context } = setup();
    context.setMode('coding', 'tray');
    context.pause('context', 'hour');
    expect(context.noted()).toBeNull();
    expect(context.setMode('studying', 'tool')).toEqual({ ok: false, error: 'paused' });
    expect(context.setMode('studying', 'tray').ok).toBe(true);
    expect(context.log()).toHaveLength(1);
    expect(context.mode().mode).toBe('studying');
  });

  it('ends by itself at the hour, publishing the change', () => {
    vi.useFakeTimers({ now: START });
    const db = openDatabase(':memory:');
    const publish = vi.fn((k: string, v: string) => db.kv.set(k, v));
    const context = createContext({ kv: db.kv, publish, clock: () => Date.now() });
    context.setMode('coding', 'tray');
    context.pause('context', 'hour');
    expect(context.paused('context')).toBe(true);
    vi.advanceTimersByTime(3_599_000);
    expect(context.paused('context')).toBe(true);
    vi.advanceTimersByTime(2_000);
    expect(context.paused('context')).toBe(false);
    expect(context.noted()).toMatchObject({ mode: 'coding' });
    expect(JSON.parse(publish.mock.calls.filter(([k]) => k === PRIVACY_KEY).at(-1)![1] as string).contextPause).toBeNull();
    vi.useRealTimers();
  });

  it('ends after the computer slept past its end once main checks on wake, for recording, the windows and the tray', () => {
    vi.useFakeTimers({ now: START });
    const db = openDatabase(':memory:');
    const publish = vi.fn((k: string, v: string) => db.kv.set(k, v));
    const recording = vi.fn();
    const changed = vi.fn();
    const context = createContext({ kv: db.kv, publish, recording, changed, clock: () => Date.now() });
    context.start();
    context.set('recording', true);
    for (const scope of ['context', 'recording', 'memory'] as const) context.pause(scope, 'hour');
    expect(recording).toHaveBeenLastCalledWith(false);
    // Asleep, the wall clock moves on and the pause's timer does not.
    vi.setSystemTime(START + 3 * 3_600_000);
    changed.mockClear();
    context.check();
    expect(recording).toHaveBeenLastCalledWith(true);
    expect(JSON.parse(publish.mock.calls.filter(([k]) => k === PRIVACY_KEY).at(-1)![1] as string)).toMatchObject({ contextPause: null, recordingPause: null, memoryPause: null });
    expect(changed).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('lasts until it is resumed when asked to', () => {
    const { context, tick } = setup();
    context.pause('context', 'until-resumed');
    tick(30 * 24 * 3_600_000);
    expect(context.paused('context')).toBe(true);
    context.resume('context');
    expect(context.paused('context')).toBe(false);
  });

  it('picks tomorrow morning at 08:00 local time', () => {
    const { context, db } = setup();
    context.pause('context', 'tomorrow');
    const { until } = JSON.parse(db.kv.get(PRIVACY_KEY)!).contextPause as { until: number };
    const d = new Date(until);
    expect([d.getHours(), d.getMinutes(), d.getDate() - new Date(START).getDate()]).toEqual([8, 0, 1]);
  });

  it('has already ended when ORCA starts after the time passed', () => {
    const first = setup();
    first.context.set('recording', true);
    first.context.pause('recording', 'hour');
    const recording = vi.fn();
    const later = createContext({ kv: first.db.kv, publish: (k, v) => first.db.kv.set(k, v), recording, clock: () => START + 2 * 3_600_000 });
    later.start();
    expect(later.paused('recording')).toBe(false);
    expect(recording).toHaveBeenLastCalledWith(true);
  });
});

describe('pausing memory', () => {
  it('tells main once, so main can end the conversation that lists her memories', () => {
    const memoryPaused = vi.fn();
    const db = openDatabase(':memory:');
    const context = createContext({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), memoryPaused, clock: () => START });
    context.pause('context', 'hour');
    context.pause('recording', 'hour');
    expect(memoryPaused).not.toHaveBeenCalled();
    context.pause('memory', 'hour');
    context.pause('memory', 'until-resumed');
    context.resume('memory');
    expect(memoryPaused).toHaveBeenCalledTimes(1);
  });

  it('tells main once when ORCA pauses it at startup because it could not read the settings', () => {
    const memoryPaused = vi.fn();
    const db = openDatabase(':memory:');
    db.kv.set(PRIVACY_KEY, '{"modes":true,"contextPause":null,"recording":false,"recordingPause":null,"memoryPause":"x","guessMood":true}');
    const boot = () => createContext({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), memoryPaused, clock: () => START });
    const first = boot();
    first.start();
    expect(first.paused('memory')).toBe(true);
    expect(memoryPaused).toHaveBeenCalledTimes(1);
    first.start();
    first.pause('memory', 'hour');
    boot().start();
    expect(memoryPaused).toHaveBeenCalledTimes(1);
  });
});

describe('activity recording', () => {
  it('is off until turned on, then until turned off or paused, and main is told each time', () => {
    const recording = vi.fn();
    const db = openDatabase(':memory:');
    const context = createContext({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), recording, clock: () => START });
    context.start();
    expect(recording).toHaveBeenLastCalledWith(false);
    context.set('recording', true);
    expect(recording).toHaveBeenLastCalledWith(true);
    context.pause('recording', 'hour');
    expect(recording).toHaveBeenLastCalledWith(false);
    context.resume('recording');
    expect(recording).toHaveBeenLastCalledWith(true);
    context.set('recording', false);
    expect(recording).toHaveBeenLastCalledWith(false);
    context.resume('recording');
    expect(recording).toHaveBeenLastCalledWith(false);
  });
});

describe('settings it cannot read', () => {
  it('are the most private ones, recording included, until the person changes one, even past a pause that ends by itself', () => {
    const db = openDatabase(':memory:');
    db.kv.set(PRIVACY_KEY, '{"modes":true,"recording":true,"recordingPause":null,"contextPause":{"until":' + String(START + 60_000) + '},"memoryPause":null,"guessMood":"yes"}');
    let now = START;
    const recording = vi.fn();
    const context = createContext({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), recording, clock: () => now });
    context.start();
    expect(context.privacy()).toMatchObject({ guessMood: false, modes: true, unreadable: true });
    now += 120_000;
    context.start();
    expect(context.paused('context')).toBe(false);
    expect(JSON.parse(db.kv.get(PRIVACY_KEY)!)).toMatchObject({ contextPause: null, guessMood: false, unreadable: true });
    context.set('guessMood', true);
    expect(JSON.parse(db.kv.get(PRIVACY_KEY)!)).toMatchObject({ guessMood: true, unreadable: false });
  });

  it('turn recording off when nothing at all can be read', () => {
    const db = openDatabase(':memory:');
    db.kv.set(PRIVACY_KEY, 'not json');
    const recording = vi.fn();
    createContext({ kv: db.kv, publish: (k, v) => db.kv.set(k, v), recording, clock: () => START }).start();
    expect(recording).toHaveBeenLastCalledWith(false);
  });
});

describe('the settings', () => {
  it('start with modes and mood guessing on, activity recording off, and nothing paused, and survive a restart', () => {
    const first = setup();
    expect(first.context.privacy()).toEqual({ modes: true, contextPause: null, recording: false, recordingPause: null, memoryPause: null, guessMood: true, appCategory: false, vscode: false, unreadable: false });
    first.context.set('guessMood', false);
    first.context.pause('memory', 'until-resumed');
    const again = createContext({ kv: first.db.kv, publish: vi.fn(), clock: () => START });
    expect(again.privacy()).toMatchObject({ guessMood: false, memoryPause: { until: 'resumed' } });
  });
});

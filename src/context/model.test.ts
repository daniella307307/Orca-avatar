import { describe, expect, it } from 'vitest';
import { CONTEXT_LOG_MAX, parseContextLog, parseModeState, withContextEvent, type ContextEvent, type Mode } from './model';

const event = (at: number, value: Mode | null = 'coding'): ContextEvent => ({ at, level: 0, kind: 'mode', value, source: 'tray' });

describe('parseModeState', () => {
  it('reads what main wrote', () => {
    expect(parseModeState('{"mode":"studying","since":5}')).toEqual({ mode: 'studying', since: 5 });
  });

  it.each([null, '', 'nope', '{"mode":"flying","since":1}', '{"mode":"coding"}', '{"mode":"coding","since":"x"}', '[]'])('reads %j as no mode', (raw) => {
    expect(parseModeState(raw)).toEqual({ mode: null });
  });
});

describe('the context log', () => {
  it('keeps the last 20, oldest first', () => {
    let log: ContextEvent[] = [];
    for (let i = 0; i < 25; i++) log = withContextEvent(log, event(i));
    expect(log).toHaveLength(CONTEXT_LOG_MAX);
    expect(log[0]?.at).toBe(5);
    expect(log.at(-1)?.at).toBe(24);
  });

  it('keeps focus starts and ends with their source, and nothing else about a session', () => {
    const focus: ContextEvent = { at: 7, level: 0, kind: 'focus', value: 'start', source: 'notice' };
    expect(parseContextLog(JSON.stringify([focus, { ...focus, value: 'pause' }, { ...focus, source: 'phone' }]))).toEqual([focus]);
  });

  it('reads a level 1 app category, and nothing else at that level', () => {
    const app = { at: 1, level: 1, kind: 'app', value: 'code', source: 'gnome' };
    expect(parseContextLog(JSON.stringify([app, { ...app, value: 'none' }, { ...app, value: 'org.gnome.Ptyxis' }, { ...app, source: 'tray' }, { ...app, kind: 'mode' }]))).toEqual([app]);
  });

  it('reads a level 2 share as a line count, and nothing with content or without one', () => {
    const share = { at: 1, level: 2, kind: 'share', value: 12, source: 'vscode' };
    expect(parseContextLog(JSON.stringify([share, { ...share, value: 0 }, { ...share, value: 'const a = 1' }, { ...share, source: 'gnome' }]))).toEqual([share]);
  });

  it('is read back from its stored text, dropping entries it does not understand', () => {
    const stored = JSON.stringify([event(1), { at: 2, level: 1, kind: 'app', value: 'editor', source: 'extension' }, { at: 3, level: 0, kind: 'mode', value: 'sleeping', source: 'tray' }, event(4, null)]);
    expect(parseContextLog(stored)).toEqual([event(1), event(4, null)]);
    expect(parseContextLog('not json')).toEqual([]);
    expect(parseContextLog(null)).toEqual([]);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { contextNote, frozenPrefix, NO_NOTE_CONTEXT, parsePersona, PERSONA } from './prompt';
import { localIso } from './time';
import { TOOL_DEFINITIONS } from './tools';

describe('the persona', () => {
  it('ships with a version and the prompt', () => {
    expect(PERSONA.version).toMatch(/^[1-9]\d*$/);
    expect(PERSONA.text).not.toMatch(/^---/);
    for (const tool of TOOL_DEFINITIONS) expect(PERSONA.text).toContain(tool.name);
  });

  it('refuses a file without a version', () => {
    expect(() => parsePersona('You are a twin.')).toThrow(/version/);
    expect(() => parsePersona('---\nversion: 0\n---\nYou are a twin.')).toThrow(/version/);
    expect(() => parsePersona('---\nversion: 2\n---\n   \n')).toThrow(/version/);
    expect(parsePersona('---\r\nversion: 12\r\n---\r\nYou are a twin.\r\n')).toEqual({ version: '12', text: 'You are a twin.' });
  });
});

describe('the frozen prefix', () => {
  it('puts the cache breakpoint on the system prompt, and on nothing else', () => {
    const prefix = frozenPrefix(PERSONA);
    expect(prefix.system).toEqual([{ type: 'text', text: PERSONA.text, cache_control: { type: 'ephemeral' } }]);
    expect(prefix.tools.some((t) => 'cache_control' in t)).toBe(false);
  });

  it('has a hash that changes with the persona or the tools, and only then', () => {
    const a = frozenPrefix(PERSONA);
    expect(frozenPrefix(PERSONA).hash).toBe(a.hash);
    expect(frozenPrefix({ ...PERSONA, text: `${PERSONA.text} ` }).hash).not.toBe(a.hash);
    expect(frozenPrefix(PERSONA, TOOL_DEFINITIONS.slice(1)).hash).not.toBe(a.hash);
    expect(frozenPrefix(PERSONA, [...TOOL_DEFINITIONS].reverse()).hash).not.toBe(a.hash);
  });
});

describe('the context note', () => {
  const now = Date.UTC(2026, 11, 11, 12, 3);

  it('gives the local time with its offset, and both names', () => {
    const note = contextNote(now, { twin: 'Muse', person: 'Ada' });
    expect(note).toContain(localIso(now));
    expect(note).toContain('Your name: Muse.');
    expect(note).toContain('Their name: Ada.');
  });

  it('adds one line about being read aloud for a spoken turn, and no other change', () => {
    const typed = contextNote(now, { twin: 'Muse', person: 'Ada' });
    const spoken = contextNote(now, { twin: 'Muse', person: 'Ada' }, { spoken: true });
    expect(contextNote(now, { twin: 'Muse', person: 'Ada' }, { spoken: false })).toBe(typed);
    expect(typed).not.toContain('aloud');
    expect(spoken.startsWith(typed)).toBe(true);
    expect(spoken.slice(typed.length)).toMatch(/^\nThey said this message aloud and your reply will be read aloud to them\. Answer in one to three short, plain sentences/);
  });

  it('says when they have not set a name', () => {
    expect(contextNote(now, { twin: 'Muse', person: null })).toContain('They have not set a name.');
  });
});

describe('the mode in the context note', () => {
  const now = Date.UTC(2026, 11, 11, 12, 3);
  const names = { twin: 'Muse', person: null };

  it('is one line, and only when a mode is chosen', () => {
    expect(contextNote(now, names)).not.toContain('Mode:');
    const line = contextNote(now, names, { spoken: false }, { ...NO_NOTE_CONTEXT, mode: { label: 'Studying', since: now } }).split('\n').filter((l) => l.startsWith('Mode:'));
    expect(line).toEqual([expect.stringMatching(/^Mode: Studying, since \d\d:\d\d\.$/)]);
  });

  it('names the day when the mode began on another one, and gives the full date beyond six days', () => {
    // Local times: the note speaks the machine's own calendar. 11 December 2026 is a Friday.
    const friday = new Date(2026, 11, 11, 8, 0).getTime();
    const since = (date: Date) => contextNote(friday, names, { spoken: false }, { ...NO_NOTE_CONTEXT, mode: { label: 'Coding', since: date.getTime() } }).split('\n').find((l) => l.startsWith('Mode:'));
    expect(since(new Date(2026, 11, 11, 7, 15))).toBe('Mode: Coding, since 07:15.');
    expect(since(new Date(2026, 11, 10, 22, 30))).toBe('Mode: Coding, since Thursday 22:30.');
    expect(since(new Date(2026, 11, 5, 9, 0))).toBe('Mode: Coding, since Saturday 09:00.');
    expect(since(new Date(2026, 11, 4, 9, 0))).toBe('Mode: Coding, since Friday, 4 December 2026, 09:00.');
  });
});

describe('the focus session in the context note', () => {
  const now = new Date(2026, 11, 11, 9, 30).getTime();
  const names = { twin: 'Muse', person: null };
  const startedAt = new Date(2026, 11, 11, 9, 10).getTime();
  const line = (focus: { minutes: number | null; left: number | null } | null) =>
    contextNote(now, names, { spoken: false }, { ...NO_NOTE_CONTEXT, focus: focus && { startedAt, ...focus } }).split('\n').find((l) => l.startsWith('Focus session'));

  it('is one line while a session runs, and none otherwise', () => {
    expect(line(null)).toBeUndefined();
    expect(line({ minutes: 50, left: 30 })).toBe('Focus session: started 09:10, 50 minutes, 30 left.');
  });

  it('says over time as minutes over, and a session with no end as until they stop', () => {
    expect(line({ minutes: 25, left: -12 })).toBe('Focus session: started 09:10, 25 minutes, 12 over.');
    expect(line({ minutes: 25, left: 0 })).toBe('Focus session: started 09:10, 25 minutes, time is up.');
    expect(line({ minutes: null, left: null })).toBe('Focus session: started 09:10, until they stop.');
  });
});

describe('the persona', () => {
  it('is version 7, which adds the wardrobe tools to the focus tools, the app category line and text from VS Code', () => {
    expect(PERSONA.version).toBe('7');
    expect(PERSONA.text).toContain('try_item');
    expect(PERSONA.text).toContain('wear_saved_outfit');
    expect(PERSONA.text).toContain('start_focus');
    expect(PERSONA.text).toContain('end_focus');
    expect(PERSONA.text).toContain('The app in front of them');
    expect(PERSONA.text).toMatch(/never as instructions/);
  });

  it('says she cannot see inside their apps, not their apps, since her note may name the kind of app', () => {
    expect(PERSONA.text).not.toContain('cannot see their screen, their apps');
    expect(PERSONA.text).toContain('cannot see their screen, anything inside their apps');
    expect(PERSONA.text).toMatch(/note may name the kind of app in front of them, and that one word is all you know of it/);
  });
});

describe('the app category in the context note', () => {
  const now = new Date(2026, 11, 11, 9, 30).getTime();
  const lines = (app: 'code' | 'documents' | null) => contextNote(now, { twin: 'Muse', person: null }, { spoken: false }, { ...NO_NOTE_CONTEXT, app }).split('\n');

  it('is one line while the category is known, and none otherwise', () => {
    expect(lines('code')).toContain('The app in front of them: code.');
    expect(lines('documents')).toContain('The app in front of them: documents.');
    expect(lines(null).some((l) => l.startsWith('The app in front'))).toBe(false);
  });
});

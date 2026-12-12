// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { contextNote, frozenPrefix, parsePersona, PERSONA } from './prompt';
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

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorldRoute } from '../../../src/platform/contract';
import { createReminders, type Reminders } from '../reminders/scheduler';
import { openDatabase, type Database } from '../state/db';
import { createDreamsEditor, readDreams } from './dreams';
import { PERSONA } from './prompt';
import { localIso } from './time';
import { runTool, TOOL_DEFINITIONS, type ToolDeps } from './tools';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let db: Database;
let reminders: Reminders;
let stored: string | null;
let opened: WorldRoute[];
let celebrations: number;
let deps: ToolDeps;
let ids: number;

beforeEach(() => {
  db = openDatabase(':memory:');
  ids = 0;
  reminders = createReminders({ table: db.reminders, fire: () => {}, changed: () => {}, clock: () => NOW, newId: () => `r${++ids}` });
  stored = null;
  opened = [];
  celebrations = 0;
  const dreams = createDreamsEditor({
    read: () => stored,
    write: (value) => (stored = value),
    celebrate: () => celebrations++,
    newId: () => `d${++ids}`,
    clock: () => NOW,
  });
  deps = { reminders, dreams, openWorld: (route) => opened.push(route) };
});
afterEach(() => {
  reminders.stop();
  db.close();
  vi.restoreAllMocks();
});

const call = (name: string, input: unknown) => {
  const { result, note } = runTool({ id: 'toolu_1', name, input }, deps);
  return { result, note, body: JSON.parse(String(result.content)) as Record<string, unknown> };
};

describe('the tool set', () => {
  it('is declared in a fixed order, every tool strict and streaming its input', () => {
    expect(TOOL_DEFINITIONS.map((t) => t.name)).toEqual(['add_reminder', 'list_reminders', 'open_world', 'add_dream', 'complete_dream']);
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool).toMatchObject({ strict: true, eager_input_streaming: true, input_schema: { type: 'object', additionalProperties: false } });
      expect([...(tool.input_schema.required ?? [])].sort()).toEqual(Object.keys(tool.input_schema.properties ?? {}).sort());
    }
  });
});

describe('add_reminder', () => {
  it('sets a reminder through the 4c module, which the Inbox then lists', () => {
    const due = localIso(NOW + 2 * HOUR);
    const { result, note, body } = call('add_reminder', { text: 'Call Mum', due });
    expect(result).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1' });
    expect(result.is_error).toBeUndefined();
    expect(body).toEqual({ ok: true, reminder: { text: 'Call Mum', due } });
    expect(reminders.list()).toEqual([expect.objectContaining({ text: 'Call Mum', dueAt: NOW + 2 * HOUR })]);
    expect(note).toMatch(/^Reminder set for .+: Call Mum$/);
  });

  it('is refused for the same reasons as the inbox form, and nothing is stored', () => {
    expect(call('add_reminder', { text: 'Too late', due: localIso(NOW - HOUR) }).body).toMatchObject({ ok: false, error: 'past' });
    expect(call('add_reminder', { text: '   ', due: localIso(NOW + HOUR) }).body).toMatchObject({ ok: false, error: 'empty' });
    expect(call('add_reminder', { text: 'x'.repeat(201), due: localIso(NOW + HOUR) }).body).toMatchObject({ ok: false, error: 'too-long' });
    const refused = call('add_reminder', { text: 'Next year', due: localIso(NOW + 400 * 24 * HOUR) });
    expect(refused.body).toMatchObject({ ok: false, error: 'too-far' });
    expect(refused.result.is_error).toBe(true);
    expect(refused.note).toBeNull();
    expect(reminders.list()).toEqual([]);
  });

  it('refuses a time without an offset, which would leave the time zone open', () => {
    expect(call('add_reminder', { text: 'Stretch', due: '2026-12-11T15:00:00' }).body).toMatchObject({ ok: false, error: 'bad-time' });
    expect(call('add_reminder', { text: 'Stretch', due: 'tomorrow at three' }).body).toMatchObject({ ok: false, error: 'bad-time' });
    expect(reminders.list()).toEqual([]);
  });
});

describe('input that does not match the schema', () => {
  it.each([
    ['a missing field', 'add_reminder', { text: 'Call Mum' }],
    ['an extra field', 'add_reminder', { text: 'Call Mum', due: localIso(NOW + HOUR), repeat: 'daily' }],
    ['a wrong type', 'add_reminder', { text: 42, due: localIso(NOW + HOUR) }],
    ['not an object', 'add_reminder', 'Call Mum at 3'],
    ['a place outside the enum', 'open_world', { place: 'settings' }],
    ['an extra field on an empty schema', 'list_reminders', { all: true }],
  ])('is answered with an error and the tool does not run: %s', (_label, name, input) => {
    const { result, note, body } = call(name, input);
    expect(result.is_error).toBe(true);
    expect(body).toEqual({ INVALID_JSON: JSON.stringify(input) });
    expect(note).toBeNull();
    expect(reminders.list()).toEqual([]);
    expect(opened).toEqual([]);
  });

  it('names an unknown tool instead of running anything', () => {
    const { result, body } = call('delete_everything', {});
    expect(result.is_error).toBe(true);
    expect(body).toEqual({ error: 'unknown-tool', name: 'delete_everything' });
  });
});

describe('list_reminders', () => {
  it('answers with the pending reminders in local time, soonest first', () => {
    reminders.add({ text: 'Later', dueAt: NOW + 5 * HOUR });
    reminders.add({ text: 'Sooner', dueAt: NOW + HOUR });
    expect(call('list_reminders', {}).body).toEqual({
      reminders: [
        { text: 'Sooner', due: localIso(NOW + HOUR) },
        { text: 'Later', due: localIso(NOW + 5 * HOUR) },
      ],
    });
  });
});

describe('open_world', () => {
  it('opens the page the place names', () => {
    expect(call('open_world', { place: 'world' }).note).toBe('Opened your twin’s world');
    call('open_world', { place: 'inbox' });
    call('open_world', { place: 'me' });
    expect(opened).toEqual(['/muse', '/inbox', '/']);
  });
});

describe('dreams', () => {
  it('adds a dream to the stored list, as the Dreams page persists it', () => {
    stored = JSON.stringify({ state: { dreams: [] }, version: 0 });
    const { note, body } = call('add_dream', { text: '  See the northern lights  ' });
    expect(body).toEqual({ ok: true, dream: 'See the northern lights' });
    expect(note).toBe('Added to your dreams: See the northern lights');
    expect(readDreams(stored)).toEqual([{ id: 'd1', text: 'See the northern lights', done: false, createdAt: NOW }]);
    expect(celebrations).toBe(0);
  });

  it('marks the one dream a phrase names as come true, and celebrates', () => {
    call('add_dream', { text: 'Run a marathon' });
    call('add_dream', { text: 'Learn the cello' });
    const { note, body } = call('complete_dream', { dream: 'marathon' });
    expect(body).toEqual({ ok: true, completed: 'Run a marathon' });
    expect(note).toBe('Dream came true: Run a marathon');
    expect(readDreams(stored).map((d) => [d.text, d.done])).toEqual([
      ['Run a marathon', true],
      ['Learn the cello', false],
    ]);
    expect(celebrations).toBe(1);
  });

  it('lists the candidates and changes nothing when the phrase names several dreams', () => {
    call('add_dream', { text: 'Visit Kyoto' });
    call('add_dream', { text: 'Visit Lisbon' });
    const before = stored;
    const { result, body } = call('complete_dream', { dream: 'visit' });
    expect(result.is_error).toBe(true);
    expect(body).toMatchObject({ ok: false, error: 'ambiguous', candidates: ['Visit Kyoto', 'Visit Lisbon'] });
    expect(stored).toBe(before);
    expect(celebrations).toBe(0);
  });
});

describe('what reaches Claude through her tools', () => {
  const describedAs = (name: string) => TOOL_DEFINITIONS.find((t) => t.name === name)!.description ?? '';

  it('lists reminders only when the person asks about them, never on her own initiative', () => {
    expect(describedAs('list_reminders')).toMatch(/only when the person asks about their reminders/);
    expect(describedAs('list_reminders')).not.toMatch(/before you talk about/);
    const personaLine = PERSONA.text.split('\n').find((line) => line.startsWith('- list_reminders:'));
    expect(personaLine).toMatch(/only when they ask about their reminders/);
    expect(personaLine).not.toMatch(/before you talk about/);
  });

  it('answers a dream that matches nothing with how many are open, never their text', () => {
    call('add_dream', { text: 'Run a marathon' });
    call('add_dream', { text: 'Learn the cello' });
    const before = stored;
    const { result, body } = call('complete_dream', { dream: 'Climb Kilimanjaro' });
    expect(result.is_error).toBe(true);
    expect(body).toMatchObject({ ok: false, error: 'not-found', open: 2 });
    expect(String(result.content)).not.toMatch(/marathon|cello/i);
    expect(describedAs('complete_dream')).not.toMatch(/lists the open dreams/);
    expect(stored).toBe(before);
    expect(celebrations).toBe(0);
  });
});

it('turns a tool that throws into an error result for the model', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  deps = { ...deps, openWorld: () => { throw new Error('no window'); } };
  const { result, body } = call('open_world', { place: 'diary' });
  expect(result.is_error).toBe(true);
  expect(body).toMatchObject({ ok: false, error: 'failed' });
});

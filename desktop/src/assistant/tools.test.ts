// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemory, type MemoryService } from '../context/memory';
import { NO_MODE, type Mode } from '../../../src/context/model';
import type { WorldRoute } from '../../../src/platform/contract';
import { BUILTIN_ITEMS, DEFAULT_OUTFIT } from '../../../src/wardrobe/builtins';
import { createReminders, type Reminders } from '../reminders/scheduler';
import { openDatabase, type Database } from '../state/db';
import { createDreamsEditor, readDreams } from './dreams';
import { PERSONA } from './prompt';
import { localIso } from './time';
import { runTool, TOOL_DEFINITIONS, type ToolDeps } from './tools';
import { createWardrobeEditor } from './wardrobe';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);

let db: Database;
let reminders: Reminders;
let stored: string | null;
let wardrobeStore: Map<string, string>;
let opened: WorldRoute[];
let celebrations: number;
let deps: ToolDeps;
let modeSet: Mode | null;
let started: (number | null)[];
let focusRunning: boolean;
let modeProblem: 'off' | 'paused' | null;
let memory: MemoryService;
let memoryState: { paused: boolean; guess: boolean };
let ids: number;

beforeEach(() => {
  db = openDatabase(':memory:');
  ids = 0;
  reminders = createReminders({ table: db.reminders, fire: () => {}, changed: () => {}, clock: () => NOW, newId: () => `r${++ids}` });
  stored = null;
  wardrobeStore = new Map();
  opened = [];
  celebrations = 0;
  const dreams = createDreamsEditor({
    read: () => stored,
    write: (value) => (stored = value),
    celebrate: () => celebrations++,
    newId: () => `d${++ids}`,
    clock: () => NOW,
  });
  modeSet = null;
  started = [];
  focusRunning = false;
  modeProblem = null;
  memoryState = { paused: false, guess: true };
  memory = createMemory({ table: db.memories, paused: () => memoryState.paused, guessMood: () => memoryState.guess, changed: () => {}, withdrawn: () => {}, clock: () => NOW });
  deps = {
    reminders,
    dreams,
    wardrobe: createWardrobeEditor({ items: BUILTIN_ITEMS, read: (key) => wardrobeStore.get(key) ?? null, write: (key, value) => void wardrobeStore.set(key, value) }),
    openWorld: (route) => opened.push(route),
    memory,
    focus: { start: (minutes) => void started.push(minutes), end: () => ({ ended: focusRunning }) },
    context: {
      setMode: (mode) => {
        if (modeProblem) return { ok: false, error: modeProblem };
        modeSet = mode;
        return { ok: true, state: mode === null ? NO_MODE : { mode, since: NOW } };
      },
    },
  };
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
    expect(TOOL_DEFINITIONS.map((t) => t.name)).toEqual(['add_reminder', 'list_reminders', 'open_world', 'add_dream', 'complete_dream', 'set_mode', 'remember', 'forget', 'start_focus', 'end_focus', 'try_item', 'wear_saved_outfit']);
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

describe('set_mode', () => {
  it('sets a mode from its word, and clears it with none', () => {
    const set = call('set_mode', { mode: 'coding' });
    expect(set.body).toEqual({ ok: true, mode: 'coding' });
    expect(set.note).toBe('Mode: Coding');
    expect(modeSet).toBe('coding');
    const cleared = call('set_mode', { mode: 'none' });
    expect(cleared.body).toEqual({ ok: true, mode: 'none' });
    expect(cleared.note).toBe('Mode cleared');
    expect(modeSet).toBeNull();
  });

  it('does not run for a word that is not a mode', () => {
    modeSet = 'studying';
    expect(call('set_mode', { mode: 'sleeping' }).result.is_error).toBe(true);
    expect(modeSet).toBe('studying');
  });

  it.each(['off', 'paused'] as const)('explains a refusal when it is %s', (problem) => {
    modeProblem = problem;
    const { body, note, result } = call('set_mode', { mode: 'working' });
    expect(result.is_error).toBe(true);
    expect(body).toMatchObject({ ok: false, error: problem });
    expect(note).toBeNull();
  });
});

describe('start_focus and end_focus', () => {
  it('starts a session of whole minutes, or one with no end, and the chat says so', () => {
    const timed = call('start_focus', { minutes: 50 });
    expect(timed.body).toEqual({ ok: true, started: true, minutes: 50 });
    expect(timed.note).toBe('Focus: 50 minutes');
    const open = call('start_focus', { minutes: null });
    expect(open.note).toBe('Focus until you stop');
    expect(started).toEqual([50, null]);
  });

  it('does not run for a length outside 5 to 180, or one that is not a whole number', () => {
    for (const minutes of [0, 4, 181, 100_000, 12.5, '25', undefined]) expect(call('start_focus', { minutes }).result.is_error).toBe(true);
    expect(call('start_focus', {}).result.is_error).toBe(true);
    expect(started).toEqual([]);
  });

  it('ends a running session with no input, and does nothing, quietly, when none runs', () => {
    focusRunning = true;
    const ended = call('end_focus', {});
    expect(ended.body).toEqual({ ok: true, ended: true });
    expect(ended.note).toBe('Focus ended');
    focusRunning = false;
    const none = call('end_focus', {});
    expect(none.body).toEqual({ ok: true, ended: false });
    expect(none.note).toBeNull();
    expect(call('end_focus', { extra: 1 }).result.is_error).toBe(true);
  });
});

describe('remember', () => {
  it('saves a line, answers with its id, and the chat line offers to undo it', () => {
    const { body, note, result } = call('remember', { text: 'Likes oat milk', kind: 'preference' });
    expect(body).toEqual({ ok: true, id: memory.list()[0]!.id });
    expect(note).toBe('Remembered: Likes oat milk');
    expect(runTool({ id: 'toolu_2', name: 'remember', input: { text: 'Has a cat', kind: 'fact' } }, deps).memoryId).toBe(memory.list()[1]!.id);
    expect(result.is_error).toBeUndefined();
  });

  it.each([
    ['a password', { text: 'The wifi password is hunter2', kind: 'fact' }, 'secret'],
    ['a diagnosis', { text: 'Was diagnosed with something', kind: 'fact' }, 'health'],
    ['an empty line', { text: '  ', kind: 'fact' }, 'empty'],
  ])('refuses %s, explains why, and saves nothing', (_name, input, error) => {
    const { body, note, result } = call('remember', input);
    expect(result.is_error).toBe(true);
    expect(body).toMatchObject({ ok: false, error, detail: expect.any(String) });
    expect(note).toBeNull();
    expect(memory.list()).toEqual([]);
  });

  it('refuses while memory is paused, and a mood while guessing is off', () => {
    memoryState.paused = true;
    expect(call('remember', { text: 'Likes tea', kind: 'preference' }).body).toMatchObject({ ok: false, error: 'paused' });
    memoryState = { paused: false, guess: false };
    expect(call('remember', { text: 'Sounded tired', kind: 'mood' }).body).toMatchObject({ ok: false, error: 'guessing-off' });
    expect(memory.list()).toEqual([]);
  });

  it('refuses the 201st and says memory is full', () => {
    for (let i = 0; i < 200; i++) memory.remember(`Fact ${i}`, 'fact');
    expect(call('remember', { text: 'One too many', kind: 'fact' }).body).toMatchObject({ ok: false, error: 'full', detail: expect.stringContaining('200 memories') });
  });

  it('does not run for a kind outside the three, extra fields or a missing one', () => {
    for (const input of [{ text: 'x', kind: 'secret' }, { text: 'x', kind: 'fact', id: 1 }, { text: 'x' }, { text: 4, kind: 'fact' }]) expect(call('remember', input).result.is_error).toBe(true);
    expect(memory.list()).toEqual([]);
  });
});

describe('forget', () => {
  it('deletes the memory by id, and names it by id only, so the conversation gets no new copy of its text', () => {
    memory.remember('Likes tea', 'preference');
    const id = memory.list()[0]!.id;
    const { result, body, note } = call('forget', { id });
    expect(body).toEqual({ ok: true });
    expect(note).toBe(`Forgot memory ${id}`);
    expect(JSON.stringify({ result, note })).not.toContain('tea');
    expect(memory.list()).toEqual([]);
  });

  it('says so when there is no such memory, and does not run for a non-integer id', () => {
    expect(call('forget', { id: 99 }).body).toMatchObject({ ok: false, error: 'not-found' });
    expect(call('forget', { id: 1.5 }).result.is_error).toBe(true);
    expect(call('forget', { id: '1' }).result.is_error).toBe(true);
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

describe('try_item', () => {
  const closet = () => JSON.parse(wardrobeStore.get('orca.closet.v1') ?? 'null')?.state;

  it('puts a piece on and answers with what she now wears', () => {
    const { result, note, body } = call('try_item', { item: 'mini handbag' });
    expect(result.is_error).toBeUndefined();
    expect(body).toEqual({ ok: true, item: 'Mini handbag', changed: true, wearing: ['Ruffle dress', 'Platform heels', 'Mini handbag', 'Scorpio pendant', 'Side ponytail'] });
    expect(note).toBe('Put on Mini handbag');
    expect(closet().current.bag).toEqual({ item: 'builtin/mini-handbag', variant: 'default' });
  });

  it('says nothing changed when she already wears it, and shows no chat line', () => {
    const { body, note } = call('try_item', { item: 'Ruffle dress' });
    expect(body).toMatchObject({ ok: true, item: 'Ruffle dress', changed: false, detail: expect.stringMatching(/already wearing/) });
    expect(note).toBeNull();
    expect(closet()).toBeUndefined();
  });

  it('answers an unknown piece with an error result listing the names she could pick, never a throw', () => {
    const { result, body, note } = call('try_item', { item: 'Pink cardigan' });
    expect(result.is_error).toBe(true);
    expect(note).toBeNull();
    expect(body).toMatchObject({ ok: false, error: 'not-found', items: expect.arrayContaining(['Mini handbag', 'Platform heels']) });
    expect(JSON.stringify(body)).not.toMatch(/builtin\//);
    expect(closet()).toBeUndefined();
  });

  it('lists the pieces a phrase matches, and the milestone that opens a locked one', () => {
    expect(call('try_item', { item: 'star' }).body).toMatchObject({ ok: false, error: 'ambiguous', candidates: ['Star cuffs', 'Star halo'] });
    const locked = call('try_item', { item: 'Gold hoops' });
    expect(locked.result.is_error).toBe(true);
    expect(locked.body).toMatchObject({ ok: false, error: 'locked', item: 'Gold hoops', milestone: 'Stylist' });
  });

  it('is not run for input that does not match the schema', () => {
    expect(call('try_item', { item: 3 }).result.is_error).toBe(true);
    expect(call('try_item', {}).body).toEqual({ INVALID_JSON: '{}' });
    expect(call('try_item', { item: 'Mini handbag', colour: 'red' }).result.is_error).toBe(true);
    expect(wardrobeStore.size).toBe(0);
  });
});

describe('wear_saved_outfit', () => {
  const saved = [
    { id: 'a1', name: 'Picnic', outfit: { ...DEFAULT_OUTFIT, bag: { item: 'builtin/mini-handbag', variant: 'default' } }, createdAt: 1 },
    { id: 'b2', name: 'Gala', outfit: { ...DEFAULT_OUTFIT, shoes: { item: 'builtin/stand-in-shoes', variant: 'plum' } }, createdAt: 2 },
  ];
  beforeEach(() => {
    wardrobeStore.set('orca.closet.v1', JSON.stringify({ state: { current: DEFAULT_OUTFIT, history: [], future: [], saved, collections: [], favourites: [] }, version: 1 }));
  });

  it('wears a saved outfit by name and answers with what she now wears', () => {
    const { result, note, body } = call('wear_saved_outfit', { outfit: 'picnic' });
    expect(result.is_error).toBeUndefined();
    expect(body).toEqual({ ok: true, outfit: 'Picnic', changed: true, wearing: ['Ruffle dress', 'Platform heels', 'Mini handbag', 'Scorpio pendant', 'Side ponytail'] });
    expect(note).toBe('Wearing your Picnic outfit');
    expect(JSON.parse(wardrobeStore.get('orca.closet.v1')!).state.current.bag.item).toBe('builtin/mini-handbag');
  });

  it('answers a missing outfit with an error result listing their saved outfits, and changes nothing', () => {
    const before = wardrobeStore.get('orca.closet.v1');
    const { result, body, note } = call('wear_saved_outfit', { outfit: 'Wedding' });
    expect(result.is_error).toBe(true);
    expect(note).toBeNull();
    expect(body).toMatchObject({ ok: false, error: 'not-found', outfits: ['Picnic', 'Gala'] });
    expect(JSON.stringify(body)).not.toMatch(/a1|b2|builtin\//);
    expect(wardrobeStore.get('orca.closet.v1')).toBe(before);
  });

  it('is not run for input that does not match the schema', () => {
    expect(call('wear_saved_outfit', { outfit: ['Picnic'] }).result.is_error).toBe(true);
    expect(call('wear_saved_outfit', { name: 'Picnic' }).body).toEqual({ INVALID_JSON: '{"name":"Picnic"}' });
  });
});

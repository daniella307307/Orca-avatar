// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MEMORY_LIMIT, type Memory } from '../../../src/context/memory';
import { openDatabase, type Database } from '../state/db';
import { createMemory } from './memory';

let db: Database;
afterEach(() => db.close());

function setup({ paused = false, guess = true } = {}) {
  db = openDatabase(':memory:');
  const state = { paused, guess };
  const changed = vi.fn<(list: readonly Memory[]) => void>();
  const withdrawn = vi.fn();
  let now = 1000;
  const memory = createMemory({ table: db.memories, paused: () => state.paused, guessMood: () => state.guess, changed, withdrawn, clock: () => (now += 1) });
  return { memory, state, changed, withdrawn };
}

describe('remember', () => {
  it('saves a memory with its kind and tells every window', () => {
    const { memory, changed } = setup();
    const result = memory.remember('  Likes   oat milk ', 'preference');
    expect(result).toMatchObject({ ok: true, memory: { text: 'Likes oat milk', kind: 'preference' } });
    expect(memory.list().map((m) => m.text)).toEqual(['Likes oat milk']);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('refuses an empty or too long text', () => {
    const { memory } = setup();
    expect(memory.remember('   ', 'fact')).toEqual({ ok: false, error: 'empty' });
    expect(memory.remember('a b '.repeat(51), 'fact')).toEqual({ ok: false, error: 'too-long' });
    expect(memory.remember('a b '.repeat(50), 'fact').ok).toBe(true);
  });

  it('refuses health or clinical detail, and secrets, and keeps nothing of them', () => {
    const { memory } = setup();
    expect(memory.remember('Was diagnosed with something last year', 'fact')).toEqual({ ok: false, error: 'health' });
    expect(memory.remember('Takes medication every morning', 'fact')).toEqual({ ok: false, error: 'health' });
    expect(memory.remember('Their wifi password is hunter2', 'fact')).toEqual({ ok: false, error: 'secret' });
    expect(memory.remember('Card number 4111 1111 1111 1111', 'fact')).toEqual({ ok: false, error: 'secret' });
    expect(memory.list()).toEqual([]);
  });

  it('refuses while memory is paused, and works again when resumed', () => {
    const { memory, state } = setup({ paused: true });
    expect(memory.remember('Likes tea', 'preference')).toEqual({ ok: false, error: 'paused' });
    state.paused = false;
    expect(memory.remember('Likes tea', 'preference').ok).toBe(true);
  });

  it('refuses a mood while guessing is off, but not a fact', () => {
    const { memory } = setup({ guess: false });
    expect(memory.remember('Sounded drained today', 'mood')).toEqual({ ok: false, error: 'guessing-off' });
    expect(memory.remember('Works from home', 'fact').ok).toBe(true);
  });

  it('refuses the 201st memory and says it is full', () => {
    const { memory } = setup();
    for (let i = 0; i < MEMORY_LIMIT; i++) expect(memory.remember(`Fact number ${i}`, 'fact').ok).toBe(true);
    expect(memory.remember('One more', 'fact')).toEqual({ ok: false, error: 'full' });
    expect(memory.list()).toHaveLength(MEMORY_LIMIT);
  });
});

describe('forget and the person’s own changes', () => {
  it('lets her forget one, which she knows about and so does not move the revision', () => {
    const { memory } = setup();
    const saved = memory.remember('Likes tea', 'preference');
    if (!saved.ok) throw new Error('not saved');
    const before = memory.note().revision;
    expect(memory.forget(saved.memory.id)).toEqual({ ok: true });
    expect(memory.forget(saved.memory.id)).toEqual({ ok: false, error: 'not-found' });
    expect(memory.note().revision).toBe(before);
  });

  it('moves the revision on edit, delete and forget everything, so she is told the list again', () => {
    const { memory } = setup();
    const a = memory.remember('Likes tea', 'preference');
    const b = memory.remember('Has a cat', 'fact');
    if (!a.ok || !b.ok) throw new Error('not saved');
    const r0 = memory.note().revision;
    expect(memory.edit(a.memory.id, 'Likes green tea')).toMatchObject({ ok: true, memory: { text: 'Likes green tea' } });
    expect(memory.note().revision).toBe(r0 + 1);
    expect(memory.remove(b.memory.id)).toBe(true);
    expect(memory.remove(b.memory.id)).toBe(false);
    expect(memory.note().revision).toBe(r0 + 2);
    memory.forgetAll();
    expect(memory.list()).toEqual([]);
    expect(memory.note().revision).toBe(r0 + 3);
  });

  it('tells main when the person takes text back on the Memory page, and only then, so main can end the conversation that carries it', () => {
    const { memory, withdrawn } = setup();
    const a = memory.remember('Likes tea', 'preference');
    const b = memory.remember('Has a cat', 'fact');
    const c = memory.remember('Walks to work', 'fact');
    if (!a.ok || !b.ok || !c.ok) throw new Error('not saved');
    memory.forget(a.memory.id);
    memory.undo(b.memory.id);
    memory.edit(999, 'Likes coffee');
    memory.remove(999);
    expect(withdrawn).not.toHaveBeenCalled();
    memory.edit(c.memory.id, 'Cycles to work');
    memory.remove(c.memory.id);
    memory.forgetAll();
    expect(withdrawn).toHaveBeenCalledTimes(3);
  });

  it('takes back a save with Undo in the chat, keeping the conversation, and moves the revision so her next note lists the rest', () => {
    const { memory, withdrawn } = setup();
    const a = memory.remember('Likes tea', 'preference');
    if (!a.ok) throw new Error('not saved');
    const before = memory.note().revision;
    expect(memory.undo(a.memory.id)).toBe(true);
    expect(memory.undo(a.memory.id)).toBe(false);
    expect(memory.list()).toEqual([]);
    expect(memory.note().revision).toBe(before + 1);
    expect(withdrawn).not.toHaveBeenCalled();
  });

  it('holds an edit to the same checks as a save', () => {
    const { memory } = setup();
    const a = memory.remember('Likes tea', 'preference');
    if (!a.ok) throw new Error('not saved');
    expect(memory.edit(a.memory.id, 'my password is swordfish')).toEqual({ ok: false, error: 'secret' });
    expect(memory.edit(a.memory.id, '')).toEqual({ ok: false, error: 'empty' });
    expect(memory.edit(999, 'Likes coffee')).toEqual({ ok: false, error: 'not-found' });
    expect(memory.list()[0]?.text).toBe('Likes tea');
  });
});

describe('what a note may use', () => {
  it('lists the memories, and lists none while paused', () => {
    const { memory, state } = setup();
    memory.remember('Likes tea', 'preference');
    expect(memory.note()).toMatchObject({ paused: false, items: [{ text: 'Likes tea' }] });
    state.paused = true;
    expect(memory.note()).toMatchObject({ paused: true, items: [] });
  });

  it('leaves out moods while guessing is off, though the Memory page still lists them', () => {
    const { memory, state } = setup();
    memory.remember('Likes tea', 'preference');
    memory.remember('Sounded drained', 'mood');
    state.guess = false;
    expect(memory.note().items.map((m) => m.text)).toEqual(['Likes tea']);
    expect(memory.list().map((m) => m.text)).toEqual(['Likes tea', 'Sounded drained']);
  });
});

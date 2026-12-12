import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { StateSnapshot, StateWrite } from './contract';
import { createReplica } from './replica';
import { createStoreRegistry } from './storage';

const stored = (state: object) => JSON.stringify({ state, version: 0 });

/** One desktop window: its replica, its registry, and two persisted stores, wired as storage.ts wires them. */
function window(entries: Record<string, string> = {}, revision = 10, snapshot: StateSnapshot | null = { revision, entries }) {
  const sent: StateWrite[] = [];
  const replica = createReplica(snapshot, (w) => sent.push(w));
  const registry = createStoreRegistry();
  replica.onChange(registry.rehydrate);
  const storage = createJSONStorage(() => replica);
  const useMe = registry.add(create<{ name: string }>()(persist(() => ({ name: '' }), { name: 'orca.me.v1', storage })));
  const useDreams = registry.add(create<{ dreams: string[] }>()(persist(() => ({ dreams: [] as string[] }), { name: 'orca.dreams.v1', storage })));
  return { sent, replica, useMe, useDreams };
}

describe('desktop storage replica', () => {
  it('hydrates stores synchronously at creation, from the snapshot', () => {
    const w = window({ 'orca.me.v1': stored({ name: 'Ada' }) });
    expect(w.useMe.getState().name).toBe('Ada');
    expect(w.useMe.persist.hasHydrated()).toBe(true);
    expect(w.sent).toEqual([]);
  });

  it('sends every write to main in order and reads it back at once', () => {
    const w = window();
    w.useMe.setState({ name: 'Ada' });
    w.useMe.setState({ name: 'Bea' });
    w.useDreams.setState({ dreams: ['see the sea'] });
    expect(w.sent.map((s) => [s.key, s.value && JSON.parse(s.value).state])).toEqual([
      ['orca.me.v1', { name: 'Ada' }],
      ['orca.me.v1', { name: 'Bea' }],
      ['orca.dreams.v1', { dreams: ['see the sea'] }],
    ]);
    expect(w.replica.getItem('orca.me.v1')).toBe(stored({ name: 'Bea' }));
  });

  it('applies another window’s change to the store that owns the key, and sends nothing back', () => {
    const w = window({ 'orca.dreams.v1': stored({ dreams: ['a'] }) });
    const dreamsBefore = w.useDreams.getState();
    w.replica.applyRemote({ revision: 11, key: 'orca.me.v1', value: stored({ name: 'Cy' }) });
    expect(w.useMe.getState().name).toBe('Cy');
    expect(w.useDreams.getState()).toBe(dreamsBefore);
    expect(w.sent).toEqual([]);
  });

  it('ignores a broadcast the snapshot already contained', () => {
    const w = window({ 'orca.me.v1': stored({ name: 'Ada' }) }, 10);
    w.replica.applyRemote({ revision: 9, key: 'orca.me.v1', value: stored({ name: 'Old' }) });
    expect(w.useMe.getState().name).toBe('Ada');
  });

  it('keeps its own unacknowledged write over an older change from another window, then follows newer ones', () => {
    const w = window();
    w.useMe.setState({ name: 'Mine' });
    // Main committed this one before our write, so ours will win in main too.
    w.replica.applyRemote({ revision: 11, key: 'orca.me.v1', value: stored({ name: 'Theirs' }) });
    expect(w.useMe.getState().name).toBe('Mine');
    w.replica.acknowledge({ key: 'orca.me.v1', committed: true });
    w.replica.applyRemote({ revision: 13, key: 'orca.me.v1', value: stored({ name: 'Later' }) });
    expect(w.useMe.getState().name).toBe('Later');
  });

  it('two windows writing the same key at once converge on the value main committed last', () => {
    const a = window();
    const b = window();
    let revision = 10;
    const main = new Map<string, string | null>();
    a.useMe.setState({ name: 'from A' });
    b.useMe.setState({ name: 'from B' });
    // Main receives A's write, then B's; each is acknowledged to its writer and broadcast to the other.
    for (const [writer, other] of [[a, b], [b, a]] as const) {
      const write = writer.sent.shift()!;
      main.set(write.key, write.value);
      revision += 1;
      other.replica.applyRemote({ ...write, revision });
      writer.replica.acknowledge({ key: write.key, committed: true });
    }
    expect(a.useMe.getState().name).toBe('from B');
    expect(b.useMe.getState().name).toBe('from B');
    expect(main.get('orca.me.v1')).toBe(stored({ name: 'from B' }));
  });

  it('a write main did not store gives way to main’s value, a change it skipped while waiting included', () => {
    const w = window({ 'orca.me.v1': stored({ name: 'Ada' }) });
    w.useMe.setState({ name: 'Mine' });
    // Another window's change, committed before ours reached main: skipped, because ours was expected to win.
    w.replica.applyRemote({ revision: 11, key: 'orca.me.v1', value: stored({ name: 'Theirs' }) });
    expect(w.useMe.getState().name).toBe('Mine');
    // Main could not store ours, and says what it holds.
    w.replica.acknowledge({ key: 'orca.me.v1', committed: false, value: stored({ name: 'Theirs' }) });
    expect(w.useMe.getState().name).toBe('Theirs');
    expect(w.replica.getItem('orca.me.v1')).toBe(stored({ name: 'Theirs' }));
    // Nothing is pending any more, so later changes land.
    w.replica.applyRemote({ revision: 12, key: 'orca.me.v1', value: stored({ name: 'Later' }) });
    expect(w.useMe.getState().name).toBe('Later');
    expect(w.sent).toHaveLength(1);
  });

  it('with two writes to a key in flight, the answer to the last one decides', () => {
    const w = window({ 'orca.me.v1': stored({ name: 'Ada' }) });
    w.useMe.setState({ name: 'First' });
    w.useMe.setState({ name: 'Second' });
    // The first was refused, but the second is still on its way and main will store it after.
    w.replica.acknowledge({ key: 'orca.me.v1', committed: false, value: stored({ name: 'Ada' }) });
    expect(w.useMe.getState().name).toBe('Second');
    w.replica.acknowledge({ key: 'orca.me.v1', committed: true });
    expect(w.useMe.getState().name).toBe('Second');

    w.useMe.setState({ name: 'Third' });
    w.useMe.setState({ name: 'Fourth' });
    w.replica.acknowledge({ key: 'orca.me.v1', committed: true });
    w.replica.acknowledge({ key: 'orca.me.v1', committed: false, value: stored({ name: 'Third' }) });
    expect(w.useMe.getState().name).toBe('Third');
  });

  it('a window whose snapshot failed starts at defaults and never writes, so stored data cannot be overwritten', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const w = window({}, 0, null);
    expect(w.useMe.getState().name).toBe('');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('saves nothing'));
    w.useMe.setState({ name: 'Ada' });
    w.replica.removeItem('orca.dreams.v1');
    expect(w.sent).toEqual([]);
    // What main commits still reaches it.
    w.replica.applyRemote({ revision: 1, key: 'orca.me.v1', value: stored({ name: 'Bea' }) });
    expect(w.useMe.getState().name).toBe('Bea');
    error.mockRestore();
  });

  it('never writes a key main owns', () => {
    const w = window({ 'orca.activity.v1': stored({ entries: [] }) });
    w.replica.setItem('orca.activity.v1', 'mine now');
    w.replica.removeItem('orca.activity.v1');
    expect(w.sent).toEqual([]);
    expect(w.replica.getItem('orca.activity.v1')).toBe(stored({ entries: [] }));
  });
});

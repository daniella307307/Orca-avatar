// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_ITEMS, DEFAULT_OUTFIT } from '../../../src/wardrobe/builtins';
import { parseCloset } from '../../../src/wardrobe/closetData';
import type { IpcEvents } from '../../../src/platform/contract';
import { openDatabase, type Database } from '../state/db';
import { createStateHub, type Peer } from '../state/hub';
import { runTool, type ToolDeps } from './tools';
import { createWardrobeEditor } from './wardrobe';

const CLOSET = 'orca.closet.v1';
const lookup = (id: string) => BUILTIN_ITEMS.find((i) => i.id === id);

const window = (id: number) => {
  const changes: { key: string; value: string | null }[] = [];
  const peer: Peer = {
    id,
    send: <K extends keyof IpcEvents>(channel: K, payload: IpcEvents[K]) => {
      if (channel === 'orca:state-changed') changes.push(payload as { key: string; value: string | null });
    },
    shown: () => true,
  };
  return { peer, changes };
};

let db: Database;
afterEach(() => db.close());

describe('a wardrobe tool call in main', () => {
  it('reaches every window as a closet change its store parses into the new outfit', () => {
    db = openDatabase(':memory:');
    const hub = createStateHub({ kv: db.kv, modules: { muse: 'Your twin’s world' } });
    const world = window(1);
    const companion = window(2);
    hub.connect(world.peer);
    hub.connect(companion.peer);
    // The world window has saved a closet, as the wardrobe page does.
    hub.write(1, { key: CLOSET, value: JSON.stringify({ state: { current: DEFAULT_OUTFIT, history: [], future: [], saved: [], collections: [], favourites: ['builtin/star-halo'] }, version: 1 }) });
    const wardrobe = createWardrobeEditor({ items: BUILTIN_ITEMS, read: (key) => db.kv.get(key), write: (key, value) => hub.update(key, value) });

    // Only the wardrobe is real here; the tool never touches the other deps.
    const { result } = runTool({ id: 'toolu_1', name: 'try_item', input: { item: 'Mini handbag' } }, { wardrobe } as ToolDeps);
    expect(result.is_error).toBeUndefined();

    for (const w of [companion, world]) {
      const change = w.changes.filter((c) => c.key === CLOSET).at(-1);
      const closet = parseCloset(JSON.parse(change?.value ?? 'null').state, null, lookup);
      expect(closet.current.bag?.item).toBe('builtin/mini-handbag');
      expect(closet.history).toEqual([DEFAULT_OUTFIT]);
      expect(closet.favourites).toEqual(['builtin/star-halo']);
    }
    expect(hub.connect(window(3).peer).entries[CLOSET]).toBe(db.kv.get(CLOSET));
  });
});

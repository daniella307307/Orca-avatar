import { activityBus } from '../../activity/bus';
import type { ActivityEvent } from '../../activity/events';
import { parseDreams, useDreams } from './store';

let seen: ActivityEvent[] = [];
let off: () => void;
beforeEach(() => {
  seen = [];
  off = activityBus.subscribe((r) => seen.push(r.event));
  useDreams.setState({ dreams: [] });
});
afterEach(() => off());

describe('dreams', () => {
  it('adds trimmed wishes and ignores blanks', () => {
    useDreams.getState().add('  see the northern lights ');
    useDreams.getState().add('   ');
    expect(useDreams.getState().dreams.map((d) => d.text)).toEqual(['see the northern lights']);
  });

  it('emits task.completed once when a dream comes true, not when it is unticked', () => {
    useDreams.getState().add('learn to surf');
    const { id } = useDreams.getState().dreams[0]!;
    useDreams.getState().toggle(id);
    expect(seen).toEqual([{ type: 'task.completed' }]);
    useDreams.getState().toggle(id);
    expect(seen).toHaveLength(1);
    expect(useDreams.getState().dreams[0]!.done).toBe(false);
  });

  it('can delete a dream', () => {
    useDreams.getState().add('x');
    useDreams.getState().remove(useDreams.getState().dreams[0]!.id);
    expect(useDreams.getState().dreams).toEqual([]);
  });

  it('drops malformed stored dreams', () => {
    expect(parseDreams([{ id: 'a', text: 'ok', done: true, createdAt: 1 }, { id: 2 }, null, { id: 'b', text: ' ' }])).toEqual([
      { id: 'a', text: 'ok', done: true, createdAt: 1 },
    ]);
    expect(parseDreams('nope')).toEqual([]);
  });
});

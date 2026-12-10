import { activityBus } from '../../activity/bus';
import type { ActivityEvent } from '../../activity/events';
import { parseEntries, useDiary } from './store';

beforeEach(() => useDiary.setState({ entries: [] }));

describe('diary', () => {
  it('keeps newest first and trims text', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    useDiary.getState().add(' first ', '🌙');
    vi.setSystemTime(2000);
    useDiary.getState().add('second', '🍓');
    vi.useRealTimers();
    expect(useDiary.getState().entries.map((e) => e.text)).toEqual(['second', 'first']);
  });

  it('ignores blank entries and lets you delete your own', () => {
    useDiary.getState().add('   ', '🌙');
    expect(useDiary.getState().entries).toEqual([]);
    useDiary.getState().add('hello', '🌙');
    useDiary.getState().remove(useDiary.getState().entries[0]!.id);
    expect(useDiary.getState().entries).toEqual([]);
  });

  it('emits nothing on the activity bus when saving', () => {
    const seen: ActivityEvent[] = [];
    const off = activityBus.subscribe((r) => seen.push(r.event));
    useDiary.getState().add('secret thoughts', '💌');
    off();
    expect(seen).toEqual([]);
  });

  it('repairs malformed stored entries', () => {
    const parsed = parseEntries([{ id: 'a', at: 5, text: 'ok', sticker: 'not-a-sticker' }, { id: 'b' }, 7]);
    expect(parsed).toEqual([{ id: 'a', at: 5, text: 'ok', sticker: '🌙' }]);
  });
});

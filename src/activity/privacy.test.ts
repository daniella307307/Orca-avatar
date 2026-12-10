import { activityBus as bus } from './bus';
import { clearActivityHistory, connectHistory, useActivityHistory } from './history';
import { useDiary } from '../modules/diary/store';
import { useDreams } from '../modules/dreams/store';
import { useProfile } from '../me/profile';

describe('what you write stays out of the activity history', () => {
  it('records generic moments only', () => {
    const stop = connectHistory(bus, { diary: 'Diary' });
    const mark = (event: Parameters<typeof bus.emit>[0]) => bus.emit(event);

    mark({ type: 'editing.started' });
    useDiary.getState().add('SECRET-DIARY-LINE', '🌙');
    mark({ type: 'editing.ended' });
    useDreams.getState().add('SECRET-DREAM');
    useDreams.getState().toggle(useDreams.getState().dreams[0]!.id);
    useProfile.getState().update({ name: 'SECRET-NAME', about: 'SECRET-ABOUT' });
    stop();

    const stored = JSON.stringify(useActivityHistory.getState());
    expect(stored).not.toMatch(/SECRET/);
    expect(useActivityHistory.getState().entries.map((e) => e.label)).toEqual(['Wrote something', 'Made a dream come true']);
    clearActivityHistory();
  });
});

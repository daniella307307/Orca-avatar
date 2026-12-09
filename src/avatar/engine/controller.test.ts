import { createActivityBus } from '../../activity/bus';
import { connectAvatarEngine, onPerformanceEnd, useAvatarEngine } from './controller';
import { initialMachine } from './machine';
import { ONE_SHOT_MS } from './states';

describe('avatar engine controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAvatarEngine.setState({ state: 'idle', token: 0, since: 0, machine: initialMachine });
  });
  afterEach(() => vi.useRealTimers());

  it('plays a performance from the bus, reports completion, then falls back', () => {
    const bus = createActivityBus();
    const stop = connectAvatarEngine(bus);
    const ended = vi.fn();
    const unsubscribe = onPerformanceEnd(ended);

    bus.emit({ type: 'editing.started' });
    bus.emit({ type: 'task.completed' });
    expect(useAvatarEngine.getState().state).toBe('celebrating');

    vi.advanceTimersByTime(ONE_SHOT_MS.celebrating + 50);
    expect(useAvatarEngine.getState().state).toBe('working');
    expect(ended).toHaveBeenCalledWith(expect.objectContaining({ state: 'celebrating', reason: 'finished' }));

    unsubscribe();
    stop();
  });

  it('does not notify subscribers on idle ticks', () => {
    const bus = createActivityBus();
    const stop = connectAvatarEngine(bus);
    const listener = vi.fn();
    const unsubscribe = useAvatarEngine.subscribe(listener);
    vi.advanceTimersByTime(5000);
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
    stop();
  });
});

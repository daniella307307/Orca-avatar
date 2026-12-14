import { createActivityBus } from './bus';
import { installDomEmitters, trackRequest } from './emitters';
import type { ActivityEvent } from './events';

function recorder() {
  const bus = createActivityBus();
  const events: ActivityEvent['type'][] = [];
  bus.subscribe(({ event }) => events.push(event.type));
  return { bus, events };
}

describe('DOM emitters', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reports editing while a text field has focus, but not for checkboxes', () => {
    const { bus, events } = recorder();
    const stop = installDomEmitters(bus);
    document.body.innerHTML = '<input id="t" /><input id="c" type="checkbox" />';
    document.getElementById('c')!.focus();
    expect(events).toEqual([]);
    document.getElementById('t')!.focus();
    (document.activeElement as HTMLElement).blur();
    expect(events).toEqual(['editing.started', 'editing.ended']);
    stop();
  });

  it('does not read typing to her as editing', () => {
    const { bus, events } = recorder();
    const stop = installDomEmitters(bus);
    document.body.innerHTML = '<textarea id="chat" data-not-activity></textarea>';
    document.getElementById('chat')!.focus();
    (document.activeElement as HTMLElement).blur();
    expect(events).toEqual([]);
    stop();
  });

  it('goes idle after inactivity, reporting when input stopped, and wakes on input', () => {
    const { bus, events } = recorder();
    const stop = installDomEmitters(bus, { idleAfterMs: 1000 });
    vi.advanceTimersByTime(1000);
    window.dispatchEvent(new Event('pointerdown'));
    expect(events).toEqual(['user.idle', 'user.active']);
    stop();
  });
});

describe('trackRequest', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays silent for fast work', async () => {
    const { bus, events } = recorder();
    await trackRequest(bus, Promise.resolve(1), 600);
    vi.advanceTimersByTime(1000);
    expect(events).toEqual([]);
  });

  it('reports slow work from start to settle, even when it fails', async () => {
    const { bus, events } = recorder();
    let fail!: (e: Error) => void;
    const work = trackRequest(bus, new Promise((_, reject) => (fail = reject)), 600);
    vi.advanceTimersByTime(700);
    fail(new Error('nope'));
    await expect(work).rejects.toThrow('nope');
    expect(events).toEqual(['request.started', 'request.settled']);
  });
});

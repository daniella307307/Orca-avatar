import type { ActivityLink } from '../platform/contract';
import { createActivityBus } from './bus';
import type { ActivityEvent, ActivityRecord } from './events';
import { engineFeed, joinActivityStream } from './relay';

function fakeLink() {
  const sent: ActivityRecord[] = [];
  let relay: (record: ActivityRecord) => void = () => undefined;
  const link: ActivityLink = {
    send: (record) => sent.push(record),
    onRelay: (listener) => {
      relay = listener;
      return () => (relay = () => undefined);
    },
    clearHistory: () => undefined,
    takeHeld: async () => [],
  };
  return { link, sent, fromMain: (event: ActivityEvent, at = 5) => relay({ event, at }) };
}

describe('activity relay between windows', () => {
  it('sends what this window did to main, and never sends back what main relayed', () => {
    const bus = createActivityBus(() => 1);
    const { link, sent, fromMain } = fakeLink();
    const heard: ActivityRecord[] = [];
    bus.subscribe((r) => heard.push(r));
    joinActivityStream(bus, link);

    bus.emit({ type: 'task.completed' });
    fromMain({ type: 'avatar.interacted', target: 'avatar' }, 7);

    expect(sent).toEqual([{ event: { type: 'task.completed' }, at: 1 }]);
    expect(heard).toEqual([
      { event: { type: 'task.completed' }, at: 1 },
      { event: { type: 'avatar.interacted', target: 'avatar' }, at: 7, relayed: true },
    ]);
  });

  it('stops both directions when the window leaves', () => {
    const bus = createActivityBus();
    const { link, sent, fromMain } = fakeLink();
    const heard: ActivityRecord[] = [];
    bus.subscribe((r) => heard.push(r));
    joinActivityStream(bus, link)();
    bus.emit({ type: 'task.completed' });
    fromMain({ type: 'task.completed' });
    expect(sent).toEqual([]);
    expect(heard).toHaveLength(1);
  });

  it('feeds the engine the person’s presence from main, not this window’s own idle signals', () => {
    const bus = createActivityBus(() => 1);
    const engine: string[] = [];
    engineFeed(bus).subscribe((r) => engine.push(`${r.event.type}${r.relayed ? ' (relayed)' : ''}`));
    bus.emit({ type: 'user.idle', lastActiveAt: 0 });
    bus.emit({ type: 'user.active' });
    bus.emit({ type: 'editing.started' });
    bus.receive({ event: { type: 'user.idle', lastActiveAt: 0 }, at: 2 });
    bus.receive({ event: { type: 'session.resumed' }, at: 3 });
    expect(engine).toEqual(['editing.started', 'user.idle (relayed)', 'session.resumed (relayed)']);
  });
});

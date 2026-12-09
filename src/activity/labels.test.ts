import type { ActivityEvent } from './events';
import { describeActivity } from './labels';

const ALL: ActivityEvent[] = [
  { type: 'session.started' },
  { type: 'session.resumed' },
  { type: 'route.changed', module: 'tasks' },
  { type: 'route.changed', module: 'unknown-plugin' },
  { type: 'editing.started' },
  { type: 'reading.started' },
  { type: 'avatar.interacted', target: 'orb' },
  { type: 'notification.received', category: 'reminder' },
  { type: 'task.completed' },
];

describe('timeline labels', () => {
  it('are short generic sentences drawn only from fixed vocabulary', () => {
    for (const event of ALL) {
      const label = describeActivity(event, { tasks: 'Tasks' });
      expect(label).toMatch(/^[A-Z][A-Za-z ]+$/);
    }
  });

  it('never echo unknown module ids into the timeline', () => {
    expect(describeActivity({ type: 'route.changed', module: 'patient-1234' }, {})).toBe('Visited a module');
  });
});

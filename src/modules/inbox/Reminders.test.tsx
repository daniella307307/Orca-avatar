import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { NewReminder, Reminder, ReminderLink } from '../../platform/contract';
import InboxPage from './InboxPage';
import { formatWhen, RemindersSection } from './Reminders';

const MIN = 60_000;
const NOW = new Date(2026, 11, 11, 14, 0, 0).getTime();

/** A stand-in for main: it keeps the list, answers like main, and pushes changes. */
function fakeMain(initial: Reminder[] = [], refuse?: 'empty' | 'past' | 'bad-time') {
  let list = [...initial];
  const added: NewReminder[] = [];
  const removed: string[] = [];
  let push: (l: readonly Reminder[]) => void = () => undefined;
  const link: ReminderLink = {
    list: async () => list,
    add: async (draft) => {
      added.push(draft);
      if (refuse) return { ok: false, error: refuse };
      const reminder = { id: `r${added.length}`, ...draft };
      list = [...list, reminder].sort((a, b) => a.dueAt - b.dueAt);
      push(list);
      return { ok: true, reminder };
    },
    remove: async (id) => {
      removed.push(id);
      list = list.filter((r) => r.id !== id);
      push(list);
    },
    onChange: (listener) => {
      push = listener;
      return () => (push = () => undefined);
    },
  };
  return { link, added, removed, fromMain: (l: Reminder[]) => act(() => push(l)) };
}

const flush = () => act(async () => undefined);

/**
 * Enter in a form field, as a browser handles it (HTML implicit submission): it activates the form's
 * default button, the first submit button in tree order. jsdom does not do this itself.
 */
function pressEnter(field: HTMLElement) {
  fireEvent.keyDown(field, { key: 'Enter' });
  const form = (field as HTMLInputElement).form;
  const button = form && [...form.querySelectorAll('button')].find((b) => b.type === 'submit');
  if (button) fireEvent.click(button);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('the reminders section', () => {
  it('lists what main has waiting, and follows main when it changes', async () => {
    const main = fakeMain([{ id: 'a', text: 'Stretch', dueAt: NOW + 30 * MIN }]);
    render(<RemindersSection link={main.link} />);
    await flush();
    const list = screen.getByRole('list', { name: 'Upcoming reminders' });
    expect(within(list).getByText('Stretch')).toBeTruthy();
    expect(within(list).getByText(formatWhen(NOW + 30 * MIN, NOW))).toBeTruthy();
    // It fired (or another window deleted it): main sends the new list.
    main.fromMain([]);
    expect(screen.queryByRole('list', { name: 'Upcoming reminders' })).toBeNull();
    expect(screen.getByText('No reminders waiting.')).toBeTruthy();
  });

  it('a preset schedules the text for its time and clears the form', async () => {
    const main = fakeMain();
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Drink water' } });
    fireEvent.click(screen.getByRole('button', { name: 'In 10 minutes' }));
    await flush();
    expect(main.added).toEqual([{ text: 'Drink water', dueAt: NOW + 10 * MIN }]);
    expect((screen.getByLabelText('Remind me to…') as HTMLInputElement).value).toBe('');
    expect(within(screen.getByRole('list', { name: 'Upcoming reminders' })).getByText('Drink water')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Call back' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow at 9:00' }));
    await flush();
    expect(main.added[1]).toEqual({ text: 'Call back', dueAt: new Date(2026, 11, 12, 9, 0, 0).getTime() });
  });

  it('a picked time is read as local time', async () => {
    const main = fakeMain();
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Meeting' } });
    fireEvent.change(screen.getByLabelText('Or at a time'), { target: { value: '2026-12-11T15:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add at this time' }));
    await flush();
    expect(main.added).toEqual([{ text: 'Meeting', dueAt: new Date(2026, 11, 11, 15, 30).getTime() }]);
  });

  it('Enter in the time field adds at the picked time', async () => {
    const main = fakeMain();
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Meeting' } });
    fireEvent.change(screen.getByLabelText('Or at a time'), { target: { value: '2026-12-11T15:30' } });
    pressEnter(screen.getByLabelText('Or at a time'));
    await flush();
    expect(main.added).toEqual([{ text: 'Meeting', dueAt: new Date(2026, 11, 11, 15, 30).getTime() }]);
  });

  it('Enter in the text field with no time picked schedules nothing at a preset time', async () => {
    const main = fakeMain([], 'bad-time');
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Stretch' } });
    pressEnter(screen.getByLabelText('Remind me to…'));
    await flush();
    expect(main.added.map((a) => a.dueAt)).toEqual([NaN]);
    expect(screen.getByRole('alert').textContent).toBe('Pick a time first.');
    expect((screen.getByLabelText('Remind me to…') as HTMLInputElement).value).toBe('Stretch');
  });

  it('a double click adds one reminder', async () => {
    const main = fakeMain();
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Once' } });
    fireEvent.change(screen.getByLabelText('Or at a time'), { target: { value: '2026-12-11T15:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add at this time' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add at this time' }));
    await flush();
    expect(main.added).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Twice?' } });
    fireEvent.click(screen.getByRole('button', { name: 'In 1 hour' }));
    fireEvent.click(screen.getByRole('button', { name: 'In 1 hour' }));
    await flush();
    expect(main.added).toHaveLength(2);
  });

  it('a preset asks for the text first, as the form does', async () => {
    const main = fakeMain();
    render(<RemindersSection link={main.link} />);
    fireEvent.click(screen.getByRole('button', { name: 'In 10 minutes' }));
    await flush();
    expect(main.added).toEqual([]);
  });

  it('says why main refused, and keeps what was typed', async () => {
    const main = fakeMain([], 'past');
    render(<RemindersSection link={main.link} />);
    fireEvent.change(screen.getByLabelText('Remind me to…'), { target: { value: 'Too late' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add at this time' }));
    await flush();
    expect(Number.isNaN(main.added[0]?.dueAt)).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('That time has already passed.');
    expect((screen.getByLabelText('Remind me to…') as HTMLInputElement).value).toBe('Too late');
  });

  it('deletes through main', async () => {
    const main = fakeMain([{ id: 'a', text: 'Stretch', dueAt: NOW + MIN }]);
    render(<RemindersSection link={main.link} />);
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Delete reminder “Stretch”' }));
    await flush();
    expect(main.removed).toEqual(['a']);
    expect(screen.getByText('No reminders waiting.')).toBeTruthy();
  });

  it('names the day: today, tomorrow, or the date', () => {
    expect(formatWhen(NOW + 30 * MIN, NOW)).toMatch(/^Today, /);
    expect(formatWhen(NOW + 20 * 60 * MIN, NOW)).toMatch(/^Tomorrow, /);
    expect(formatWhen(NOW + 3 * 24 * 60 * MIN, NOW)).not.toMatch(/^(Today|Tomorrow)/);
  });
});

describe('the inbox in a browser', () => {
  it('offers no reminders: a closed tab could not fire them', () => {
    render(
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: /Inbox/ })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Reminders/ })).toBeNull();
    expect(screen.queryByLabelText('Remind me to…')).toBeNull();
  });
});

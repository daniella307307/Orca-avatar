import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Button, TextField } from '../../design/ui';
import { REMINDER_TEXT_MAX, type Reminder, type ReminderError, type ReminderLink } from '../../platform/contract';
import p from '../pages.module.css';
import s from './Reminders.module.css';

const MINUTE = 60_000;

/** Each preset is a button of its own: type the text, press one. Enter adds at the picked time, as the form's submit does. */
const PRESETS = [
  { id: 'in-10-min', label: 'In 10 minutes', dueAt: (now: number) => now + 10 * MINUTE },
  { id: 'in-1-hour', label: 'In 1 hour', dueAt: (now: number) => now + 60 * MINUTE },
  {
    id: 'tomorrow-9',
    label: 'Tomorrow at 9:00',
    dueAt: (now: number) => {
      const d = new Date(now);
      d.setDate(d.getDate() + 1);
      return d.setHours(9, 0, 0, 0);
    },
  },
] as const;

/** Main checks every reminder and says why it refused one. */
const ERRORS: Readonly<Record<ReminderError, string>> = {
  empty: 'Write what to remind you of.',
  'too-long': `Keep it to ${REMINDER_TEXT_MAX} characters.`,
  'bad-time': 'Pick a time first.',
  past: 'That time has already passed.',
  'too-far': 'Pick a time within the next year.',
  'too-many': 'You have 100 reminders waiting. Delete one first.',
};

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export function formatWhen(dueAt: number, now: number): string {
  const day = (t: number) => new Date(t).toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const name = day(dueAt) === day(now) ? 'Today' : day(dueAt) === tomorrow.toDateString() ? 'Tomorrow' : dayFormat.format(dueAt);
  return `${name}, ${timeFormat.format(dueAt)}`;
}

/** Reminders live in main, which fires them with every window closed. Shown only in the desktop app. */
export function RemindersSection({ link }: { link: ReminderLink }) {
  const [reminders, setReminders] = useState<readonly Reminder[]>([]);
  const [error, setError] = useState<ReminderError | null>(null);

  useEffect(() => {
    // A change that lands before the first list answers is newer than that answer.
    let stale = false;
    const stop = link.onChange((list) => {
      stale = true;
      setReminders(list);
    });
    void link.list().then((list) => stale || setReminders(list));
    return () => {
      stale = true;
      stop();
    };
  }, [link]);

  // A second press while main is still answering the first would add the reminder twice.
  const adding = useRef(false);
  const add = async (form: HTMLFormElement, dueAt: number) => {
    if (adding.current) return;
    adding.current = true;
    try {
      const result = await link.add({ text: String(new FormData(form).get('text') ?? ''), dueAt });
      if (result.ok) {
        form.reset();
        setError(null);
      } else setError(result.error);
    } finally {
      adding.current = false;
    }
  };

  // Enter in any field, or the Add at this time button. `datetime-local` gives local wall-clock time with no zone,
  // which Date reads as local. Empty is NaN: main says bad-time.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void add(e.currentTarget, new Date(String(new FormData(e.currentTarget).get('at') ?? '')).getTime());
  };

  const addPreset = (e: MouseEvent<HTMLButtonElement>, preset: (typeof PRESETS)[number]) => {
    const form = e.currentTarget.form;
    // A plain button skips the form's checks, so ask for them: the text is required.
    if (form?.reportValidity()) void add(form, preset.dueAt(Date.now()));
  };

  const now = Date.now();
  return (
    <section className={s.section} aria-labelledby="reminders-title">
      <div>
        <h2 id="reminders-title" className={p.sectionTitle}>Reminders ⏰</h2>
        <p className={p.muted}>She nudges you at the time, even with every ORCA window closed.</p>
      </div>
      <form className={s.form} onSubmit={submit}>
        <TextField label="Remind me to…" name="text" required maxLength={REMINDER_TEXT_MAX} autoComplete="off" />
        <div className={s.presets} role="group" aria-label="When">
          {PRESETS.map((preset) => (
            <Button key={preset.id} type="button" onClick={(e) => addPreset(e, preset)}>{preset.label}</Button>
          ))}
        </div>
        <div className={s.at}>
          {/* No `min`: a stale one would block the preset buttons too. Main refuses a past time and the page says so. */}
          <TextField label="Or at a time" name="at" type="datetime-local" />
          <Button variant="primary" type="submit">Add at this time</Button>
        </div>
        {error && <p role="alert" className={s.error}>{ERRORS[error]}</p>}
      </form>
      {reminders.length === 0 ? (
        <div className={p.empty}>No reminders waiting.</div>
      ) : (
        <ul className={p.list} aria-label="Upcoming reminders">
          {reminders.map((reminder) => (
            <li key={reminder.id} className={p.row}>
              <span className={p.rowTitle}>{reminder.text}</span>
              <span className={p.rowMeta}>{formatWhen(reminder.dueAt, now)}</span>
              <Button variant="ghost" aria-label={`Delete reminder “${reminder.text}”`} onClick={() => void link.remove(reminder.id)}>✕</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

import { Button, Card } from '../design/ui';
import { Switch } from '../context/controls';
import p from '../modules/pages.module.css';
import type { FocusLink } from '../platform/contract';
import { useCheckIns, useFocus, useNow } from './hooks';
import { clockLabel, FOCUS_CHOICES, focusChoiceLabel, MINUTES_PER_DAY, PER_DAY_CHOICES, QUIET_STEP } from './model';
import { FocusTime } from './FocusTime';
import s from './Focus.module.css';

const QUIET_OPTIONS = Array.from({ length: MINUTES_PER_DAY / QUIET_STEP }, (_, i) => i * QUIET_STEP);

const dayAndClock = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export default function FocusPage({ link }: { link: FocusLink }) {
  const focus = useFocus();
  const checkIns = useCheckIns();
  const now = useNow();
  const snoozed = checkIns.snoozedUntil !== null && checkIns.snoozedUntil > now ? checkIns.snoozedUntil : null;
  const sameDay = snoozed !== null && new Date(snoozed).toDateString() === new Date(now).toDateString();
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Desktop</div>
          <h1 className={p.title}>Focus and check-ins ✦</h1>
        </div>
      </header>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Your session</h2>
        <p className={s.muted}>A timer she keeps for you. You start it, and you end it. She tells you when the time is up.</p>
        {focus.state === 'on' ? (
          <div className={s.row}>
            <FocusTime focus={focus} now={now} className={s.status} />
            <Button onClick={() => void link.end()}>End focus</Button>
          </div>
        ) : (
          <p className={s.status}>No session is running.</p>
        )}
        <div className={s.row} role="group" aria-label={focus.state === 'on' ? 'Start a new session instead' : 'Start a session'}>
          {FOCUS_CHOICES.map((minutes) => (
            <Button key={String(minutes)} onClick={() => void link.start(minutes)}>
              {focus.state === 'on' ? `Restart: ${focusChoiceLabel(minutes)}` : `Start ${focusChoiceLabel(minutes).toLowerCase()}`}
            </Button>
          ))}
        </div>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Gentle check-ins</h2>
        <p>
          When a session you started runs long, she may check in: 60 minutes after its planned end, or 90 minutes into one with no end, and at least an hour apart. She says it in her own words, with no request to Claude or OpenRouter. She never checks in because of anything you do on this computer. ORCA keeps no totals, streaks or history of your sessions. The last 20 context events on the privacy page show when sessions started and ended, until you clear them. Her notes about a running session, and the sessions she started or ended for you, stay with that conversation until it is deleted. The timer you asked for, at the planned end, always shows.
        </p>
        {checkIns.unreadable && (
          <p className={s.status} role="status">
            ORCA could not read your check-in settings, so it turned check-ins off.
          </p>
        )}
        <Switch label={checkIns.on ? 'Check-ins are on' : 'Check-ins are off'} checked={checkIns.on} onChange={(on) => void link.setCheckIns({ on })} />
        <div className={s.row}>
          <label className={s.field}>
            At most
            <select className={s.select} value={checkIns.perDay} onChange={(event) => void link.setCheckIns({ perDay: Number(event.target.value) as (typeof PER_DAY_CHOICES)[number] })}>
              {PER_DAY_CHOICES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            a day
          </label>
        </div>
        <div className={s.row} role="group" aria-label="Quiet hours">
          <label className={s.field}>
            Quiet hours from
            <select className={s.select} value={checkIns.from} onChange={(event) => void link.setCheckIns({ from: Number(event.target.value) })}>
              {QUIET_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {clockLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label className={s.field}>
            to
            <select className={s.select} value={checkIns.to} onChange={(event) => void link.setCheckIns({ to: Number(event.target.value) })}>
              {QUIET_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {clockLabel(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className={s.muted}>No check-in shows in quiet hours; one that was held waits until they end. The same time twice means no quiet hours.</p>
        <div className={s.row} role="group" aria-label="Snooze check-ins">
          <p className={s.status} role="status">
            {snoozed === null ? 'Check-ins are not snoozed.' : `Snoozed until ${(sameDay ? clock : dayAndClock).format(snoozed)}.`}
          </p>
          <Button onClick={() => void link.snooze('hour')}>1 hour</Button>
          <Button onClick={() => void link.snooze('tomorrow')}>Until tomorrow morning</Button>
          <Button onClick={() => void link.snooze('resume')} disabled={snoozed === null}>
            Resume
          </Button>
        </div>
      </Card>
    </div>
  );
}

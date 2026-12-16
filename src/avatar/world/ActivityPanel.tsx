import { Link } from 'react-router-dom';
import { usePrivacy } from '../../context/hooks';
import { Button } from '../../design/ui';
import { describePause, isPaused } from '../../context/privacy';
import { platform } from '../../platform';
import { clearActivityHistory, useActivityHistory } from '../../activity/history';
import { dayKey } from '../../activity/historyLog';
import type { ModuleNames } from '../../activity/labels';
import { useAvatarEngine } from '../engine/controller';
import { STATE_LABELS } from '../engine/states';
import s from './MuseWorld.module.css';

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

const ago = (at: number) => {
  const minutes = Math.round((at - Date.now()) / 60_000);
  return Math.abs(minutes) < 60 ? relative.format(minutes, 'minute') : relative.format(Math.round(minutes / 60), 'hour');
};

const duration = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 1 ? '<1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** `turnOn` offers to start recording where no other switch for it is on screen. */
export function ActivityPanel({ modules, turnOn }: { modules: ModuleNames; turnOn?: () => void }) {
  const state = useAvatarEngine((e) => e.state);
  const entries = useActivityHistory((h) => h.entries);
  const moduleTime = useActivityHistory((h) => h.moduleTime);
  const today = dayKey(Date.now());
  const todays = entries.filter((e) => dayKey(e.at) === today).reverse();
  const last = entries.at(-1);
  const tasksToday = todays.filter((e) => e.type === 'task.completed').length;
  const byModule = Object.entries(moduleTime[today] ?? {}).sort((a, b) => b[1] - a[1]);
  const max = byModule[0]?.[1] ?? 1;
  const privacy = usePrivacy();
  const now = Date.now();
  const onDesktop = platform.kind === 'desktop';
  const pausedUntil = privacy.recording && privacy.recordingPause !== null && isPaused(privacy.recordingPause, now) ? describePause(privacy.recordingPause, now) : null;

  return (
    <div className={s.scroll}>
      {onDesktop && !privacy.recording && (
        <>
          <p className={s.note} role="status">
            Recording is off. Turned on, it keeps generic labels of what you do in ORCA, such as “Visited Diary”, on this computer for 14 days, and what milestones count from beyond that: the days you used ORCA, the areas you visited, what you tapped and how many dreams came true. She reacts as you go either way. <Link to="/privacy">Privacy and memory</Link>
          </p>
          {turnOn && <Button onClick={turnOn}>Turn on recording</Button>}
        </>
      )}
      {onDesktop && pausedUntil && (
        <p className={s.note} role="status">
          Recording is paused {pausedUntil}. Nothing new is written to this timeline; she still reacts as you go. <Link to="/privacy">Privacy and memory</Link>
        </p>
      )}
      <div className={s.stats}>
        <div className={s.stat}>
          <div className={s.statLabel}>Now</div>
          <div className={s.statValue}>{STATE_LABELS[state]}</div>
        </div>
        <div className={s.stat}>
          <div className={s.statLabel}>Last activity</div>
          <div className={s.statValue}>{last ? `${last.label}, ${ago(last.at)}` : 'Nothing yet'}</div>
        </div>
        <div className={s.stat}>
          <div className={s.statLabel}>Today</div>
          <div className={s.statValue}>{todays.length} interactions</div>
        </div>
        <div className={s.stat}>
          <div className={s.statLabel}>Tasks done today</div>
          <div className={s.statValue}>{tasksToday}</div>
        </div>
      </div>

      {byModule.length > 0 && (
        <div className={s.section}>
          <div className={s.sectionTitle}>Active time by area</div>
          {byModule.map(([id, ms]) => (
            <div key={id} className={s.moduleRow}>
              <div>
                <span>{modules[id] ?? 'Other'}</span>
                <span className={s.note}>{duration(ms)}</span>
              </div>
              <div className={s.bar}>
                <span style={{ width: `${(ms / max) * 100}%` }} />
              </div>
            </div>
          ))}
          <p className={s.note}>Counted only while an area is on screen and you are active, on this device.</p>
        </div>
      )}

      <div className={s.section}>
        <div className={s.sectionTitle}>Today’s timeline</div>
        {todays.length === 0 ? (
          <p className={s.note}>Your day will appear here as you use ORCA.</p>
        ) : (
          <ol className={s.timeline}>
            {todays.slice(0, 60).map((e) => (
              <li key={e.id}>
                <span className={s.time}>{time.format(e.at)}</span>
                {e.label}
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className={s.note}>
        Labels are generic and stay on this device for 14 days. <button className={s.linkBtn} onClick={() => clearActivityHistory()}>Clear history</button>
      </p>
    </div>
  );
}

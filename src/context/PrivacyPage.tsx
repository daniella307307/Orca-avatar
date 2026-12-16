import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ActivityPanel } from '../avatar/world/ActivityPanel';
import { MODULE_NAMES } from '../app/modules';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import type { ContextLink } from '../platform/contract';
import { ContextTabs, PauseControls, Switch } from './controls';
import { useContextLog, usePrivacy } from './hooks';
import { MODE_LABELS, type ContextEvent, type ContextSource } from './model';
import { ModeControl } from './ModeControl';
import s from './Privacy.module.css';

const SOURCES: Readonly<Record<ContextSource, string>> = { tray: 'the tray', companion: 'her chat window', world: 'the world window', tool: 'telling her', notice: 'a notification' };

const time = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });

function keyed(log: readonly ContextEvent[]): { readonly key: string; readonly event: ContextEvent }[] {
  const seen = new Map<string, number>();
  return log.map((event) => {
    const same = `${event.at}-${event.kind}-${event.value ?? 'none'}-${event.source}`;
    const order = seen.get(same) ?? 0;
    seen.set(same, order + 1);
    return { key: `${same}-${order}`, event };
  });
}

const describeEvent = (e: ContextEvent) => {
  const what = e.kind === 'focus' ? (e.value === 'start' ? 'Focus started' : 'Focus ended') : e.value === null ? 'Mode cleared' : `Mode: ${MODE_LABELS[e.value]}`;
  return `${what}, from ${SOURCES[e.source]}`;
};

export default function PrivacyPage({ link }: { link: ContextLink }) {
  const privacy = usePrivacy();
  const log = useContextLog();
  const level1Reason = useId();
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Desktop</div>
          <h1 className={p.title}>Privacy and memory 🔒</h1>
        </div>
        <ContextTabs />
      </header>

      {privacy.unreadable && (
        <p className={s.status} role="status">
          ORCA could not read your privacy settings, so it chose the most private ones.
        </p>
      )}

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>What ORCA collects, and where it goes</h2>
        <ul className={s.points}>
          <li>
            <strong>Stays on this computer:</strong> your diary, dreams, profile and outfits, your chat history, your mode and its log, your memories, the focus session you started, your check-in settings with the count of check-ins she gave today, and the activity timeline below. They are kept in one file that only you can read. Nothing is uploaded to an ORCA server, because there is none. ORCA keeps no totals, streaks or history of focus sessions. The last 20 context events below show when sessions started and ended, until you clear them. Her notes about a running session, and the sessions she started or ended for you, stay with that conversation until it is deleted.
          </li>
          <li>
            <strong>Goes to Claude, when you send her a message:</strong> the text of the chat, the local time and time zone, her name and yours if you set one, your mode as one word and when you chose it, whether you said each message aloud, whether memory is paused or mood guessing is off, your memories, listed when a conversation starts and again after an Undo, the end of a memory pause, a change to mood guessing or a restart of ORCA, and one line about a focus session you started, saying when it began, how long you set it for and how much time is left or over. It also gets ORCA’s instructions for her, the same for everyone, and whatever her tools read or change for you, such as a reminder or a dream. Nothing else.
          </li>
          <li>
            <strong>ORCA never reads:</strong> window titles, what you type or press in other apps, the clipboard, screenshots, or the content of other apps. It does not look at your files. It does not guess how productive you are.
          </li>
        </ul>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>What she does on her own</h2>
        <p>
          She says hello when ORCA starts, unless you turn off Greet me at startup in the tray, and again when you come back to ORCA after 30 minutes away. She tells you when a reminder or something new arrives in your inbox, and she reacts to what you do inside ORCA.
        </p>
        <p>
          Check-ins come only from a focus session you started, and only when it runs long: 60 minutes after its planned end, or 90 minutes into one with no end. They come at most three times a day (twice by default), never in quiet hours, and you can snooze them or turn them off. She never checks in because of what you do on this computer, and she never judges your focus. When a session’s planned end comes, she tells you the time is up, because you asked for that timer.
        </p>
        <p>
          <Link to="/focus">Check-in settings</Link>
        </p>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Level 0: Modes</h2>
        <p>You tell her what you are doing (Coding, Studying, Working or Relaxing), by the tray, her chat, here, or by saying it to her. She sees that one word and when you chose it, and only when you have chosen one. If you name a mode while modes are off or context is paused, she is told which, so she can say why she cannot set it.</p>
        <Switch label={privacy.modes ? 'Modes are on' : 'Modes are off'} checked={privacy.modes} onChange={(on) => void link.set('modes', on)} />
        {privacy.modes ? <ModeControl link={link} className={s.switch} selectClassName={s.select} /> : <p className={s.muted}>Turning modes off clears the mode and hides the mode controls. From your next message she is told no mode; messages already in your current chat keep the mode they were sent with until you start a new chat.</p>}
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Level 1: App category</h2>
        <Switch label="Tell her the kind of app I am in" checked={false} disabled describedBy={level1Reason} onChange={() => undefined} />
        <p className={s.muted} id={level1Reason}>
          Not available yet. It needs a GNOME extension that you would review and install yourself, and it comes in a later version. Nothing like it is running.
        </p>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Level 2: Things you hand her</h2>
        <p>Text you paste to her in chat, and later a command in VS Code that sends your selection. She reads only what you give her, when you give it. Nothing is watched.</p>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Pause context</h2>
        <p>While paused, ORCA records no context event, and from your next message she is told no mode and nothing about your focus session. The session keeps running and showing. Messages already in your current chat keep the mode and the focus line they were sent with until you start a new chat.</p>
        <PauseControls scope="context" link={link} name="Context" />
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>The last 20 context events</h2>
        {log.length === 0 ? (
          <p className={s.muted}>Nothing yet.</p>
        ) : (
          <ol className={s.events} aria-label="Context events">
            {keyed(log)
              .reverse()
              .map(({ key, event }) => (
                <li key={key}>
                  <span className={s.when}>{time.format(event.at)}</span>
                  {describeEvent(event)}
                </li>
              ))}
          </ol>
        )}
        <div className={s.actions}>
          <Button onClick={() => void link.clearLog()} disabled={log.length === 0}>
            Clear
          </Button>
        </div>
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Activity in ORCA</h2>
        <p>The timeline of what you do inside ORCA, with generic labels such as “Wrote something”. It never holds what you wrote. It is off until you turn it on; then the timeline and the time you spend in each area stay on this computer for 14 days. What milestones count from is kept beyond that: the days you used ORCA (the latest 366), the areas you visited, what you tapped and how many dreams came true. She reacts to what you do either way.</p>
        <Switch label={privacy.recording ? 'Recording is on' : 'Recording is off'} checked={privacy.recording} onChange={(on) => void link.set('recording', on)} />
        {privacy.recording && <PauseControls scope="recording" link={link} name="Activity recording" />}
        <ActivityPanel modules={MODULE_NAMES} />
      </Card>
    </div>
  );
}

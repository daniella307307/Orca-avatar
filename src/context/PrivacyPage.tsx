import { Link } from 'react-router-dom';
import { ActivityPanel } from '../avatar/world/ActivityPanel';
import { MODULE_NAMES } from '../app/modules';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import type { ContextLink, VoiceLink } from '../platform/contract';
import { useVoiceStatus } from '../voice/useVoiceStatus';
import { MicIndicator } from '../voice/MicIndicator';
import { UnsavedNote } from '../voice/VoiceSettings';
import { ContextTabs, PauseControls, Switch } from './controls';
import { useContextLog, useExtensionStatus, usePrivacy } from './hooks';
import { MODE_LABELS, type ContextEvent, type ContextSource } from './model';
import { ModeControl } from './ModeControl';
import { isPaused } from './privacy';
import s from './Privacy.module.css';

const SOURCES: Readonly<Record<ContextSource, string>> = { tray: 'the tray', companion: 'her chat window', world: 'the world window', tool: 'telling her', notice: 'a notification', gnome: 'the GNOME extension', vscode: 'VS Code' };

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
  if (e.kind === 'share') return `Shared from VS Code: ${e.value} line${e.value === 1 ? '' : 's'}`;
  const what = e.kind === 'app' ? `App category: ${e.value}` : e.kind === 'focus' ? (e.value === 'start' ? 'Focus started' : 'Focus ended') : e.value === null ? 'Mode cleared' : `Mode: ${MODE_LABELS[e.value]}`;
  return `${what}, from ${SOURCES[e.source]}`;
};

function VoiceCard({ voice }: { voice: VoiceLink }) {
  const status = useVoiceStatus(voice);
  return (
    <Card className={s.card}>
      <h2 className={p.sectionTitle}>Voice and the microphone</h2>
      <MicIndicator status={status} detail className={s.microphone} />
      <ul className={s.points}>
        <li>
          <strong>Voice is off until you turn it on.</strong> While it is off, or on with nothing below switched on, the microphone is closed except while she is listening after you press her button, and for the few seconds of a Test microphone you press. While she listens it hears your words, turns them into text on this computer, and sends that text as a message to Claude, or to OpenRouter if you chose it, with a note that you said it aloud. The sound is never saved or uploaded.
        </li>
        <li>
          <strong>If you let yourself interrupt her:</strong> the microphone is also open while she talks. A small model on this computer hears only whether someone is speaking. The last moment, under a second, is held in memory and nowhere else, and is dropped when she stops talking. Nothing is turned into text unless you speak over her, and then that moment is the start of your next message.
        </li>
        <li>
          <strong>If you turn on “Hey Orca”:</strong> the microphone is also open while she is ready and her window is shown, even though you pressed nothing. A small keyword model on this computer hears the phrase and nothing else. It records, turns into text and sends nothing. The system’s microphone indicator stays on the whole time. Pause context pauses it.
        </li>
        <li>
          <strong>Her window holds the microphone:</strong> no other window can, and hiding her closes it.
        </li>
      </ul>
      {status?.wake.on && (
        <div className={s.actions}>
          <Button onClick={() => void voice.pauseWake(!status.wake.paused)}>{status.wake.paused ? 'Resume wake word' : 'Pause wake word until I resume'}</Button>
          <Button onClick={() => void voice.setWake(false)}>Turn off wake word</Button>
        </div>
      )}
      {status && (
        <>
          <UnsavedNote setting="wake" status={status} />
          {status.wake.on && <UnsavedNote setting="wakePaused" status={status} />}
          <UnsavedNote setting="interrupt" status={status} />
        </>
      )}
      <p>
        <Link to="/voice">Voice settings</Link>
      </p>
    </Card>
  );
}

export default function PrivacyPage({ link, voice }: { link: ContextLink; voice?: VoiceLink }) {
  const privacy = usePrivacy();
  const log = useContextLog();
  const extensions = useExtensionStatus();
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
            <strong>Goes to Claude, or to OpenRouter if you chose it, when you send her a message:</strong> the text of the chat, the local time and time zone, her name and yours if you set one, your mode as one word and when you chose it, the kind of app in front of you as one word (only if you turned that on), text you chose to send from VS Code and its language (only when you press Send), whether you said each message aloud, whether memory is paused or mood guessing is off, your memories, listed when a conversation starts and again after an Undo, the end of a memory pause, a change to mood guessing or a restart of ORCA, and one line about a focus session you started, saying when it began, how long you set it for and how much time is left or over. It also gets ORCA’s instructions for her, the same for everyone, and whatever her tools read or change for you, such as a reminder or a dream. Nothing else.
          </li>
          <li>
            <strong>Claude or OpenRouter:</strong> Anthropic’s Claude answers by default. If you choose OpenRouter’s free models in chat settings, all of the above goes instead to OpenRouter and to the company that runs the free model you picked. Whether they may log it or use it for training depends on that company and on your OpenRouter privacy settings (openrouter.ai/settings/privacy). Free models have daily limits: 50 requests a day, or 1000 once your OpenRouter account has bought at least 10 credits. Your OpenRouter key stays on this computer, encrypted by your system keyring.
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
        <p>
          <strong>What ORCA learns:</strong> one word, <em>code</em>, <em>terminal</em>, <em>browser</em>, <em>documents</em> or <em>other</em>, for the app in front of you. A small GNOME extension that you reviewed and installed yourself works it out from the app’s id and its list of categories, and tells ORCA only the word.
        </p>
        <p>
          <strong>What it never reads:</strong> window titles, anything inside a window, what you type, the clipboard or the screen. ORCA never installs the extension and cannot turn it on for you.
        </p>
        <p>
          <strong>When the word goes to Claude or OpenRouter:</strong> as one line of her note with each message you send, and nowhere else. That note is saved with the conversation and deleted with it, and the word is never added to the activity timeline. When you turn this off or pause context, she is told no app from your next message, but the words already in your current chat’s notes still go with each later message until you start a new chat. A word that stays for a minute is noted in the log below, without the app’s name.
        </p>
        <p className={s.muted}>
          The extension’s source and how to install it are in <code>extensions/gnome-shell/orca-app-category@orca.app</code>, in ORCA’s source folder. While the extension is enabled, any program you run outside a sandbox can ask it for the same word, whether or not ORCA is running. Apps in a Flatpak or Snap sandbox cannot reach it, unless their sandbox gives them a way out, such as your whole session bus. To stop that entirely, turn the extension off in GNOME’s Extensions app.
        </p>
        <Switch label="Tell her the kind of app I am in" checked={privacy.appCategory} onChange={(on) => void link.set('appCategory', on)} />
        {privacy.appCategory && (
          <p role="status" className={s.status}>
            {isPaused(privacy.contextPause, Date.now())
              ? 'Context is paused, so ORCA is not asking the extension.'
              : extensions.appCategory === 'running'
                ? 'The extension is running.'
                : extensions.appCategory === 'missing'
                  ? 'The extension is not running. ORCA cannot find it. Install and enable it as its README describes, or turn this off.'
                  : 'Looking for the extension…'}
          </p>
        )}
      </Card>

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Level 2: Things you hand her</h2>
        <p>Text you paste to her in chat, and a command in VS Code that sends your selection. She reads only what you give her, when you give it. Nothing is watched.</p>
        <p>
          <strong>What is accepted:</strong> the text you select in VS Code and send with its “Send selection to ORCA” command, up to 20,000 characters, with the name of the language and nothing else: no file name, path, folder or other file. It comes from a small VS Code extension that you reviewed and installed yourself, through a private socket that only your user on this computer can open.
        </p>
        <p>
          <strong>What happens to it:</strong> it waits above her chat input as “From VS Code”, with a preview, and you choose Send or Discard. Nothing is sent until you press Send; then it goes with that message, and it is kept with that conversation and deleted with it. ORCA notes in the log below only that something was shared, and how many lines.
        </p>
        <p className={s.muted}>
          The extension’s source and how to install it are in <code>extensions/vscode</code>, in ORCA’s source folder. ORCA listens only while this switch is on, and refuses everything while context is paused.
        </p>
        <Switch label="Let VS Code send me text" checked={privacy.vscode} onChange={(on) => void link.set('vscode', on)} />
        {privacy.vscode && (
          <p role="status" className={s.status}>
            {extensions.vscode === 'failed'
              ? 'ORCA could not open its socket, so VS Code cannot reach it.'
              : isPaused(privacy.contextPause, Date.now())
                ? 'Context is paused, so ORCA is refusing text from VS Code.'
                : extensions.vscode === 'listening'
                  ? 'Listening for VS Code.'
                  : 'Opening the socket…'}
          </p>
        )}
      </Card>

      {voice && <VoiceCard voice={voice} />}

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>Pause context</h2>
        <p>While paused, ORCA records no context event, and from your next message she is told no mode, no kind of app and nothing about your focus session. ORCA also refuses text from VS Code and drops any that is waiting. The session keeps running and showing. Messages already in your current chat keep the mode, the kind of app and the focus line they were sent with until you start a new chat. It also pauses the “Hey Orca” wake word, if you turned it on, which closes the microphone it was holding open.</p>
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

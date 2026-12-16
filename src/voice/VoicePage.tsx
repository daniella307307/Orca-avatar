import { VOICE_RATE, type VoiceLink, type VoiceStatus } from '../platform/contract';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import { megabytes, PHASE_LINES, PROBLEM_NOTES } from './labels';
import { MicIndicator } from './MicIndicator';
import { ModelRow } from './ModelRow';
import { useVoiceStatus } from './useVoiceStatus';
import { InterruptCard, MicrophoneCard, WakeCard } from './VoiceSettings';
import s from './VoicePage.module.css';

function Models({ status, link }: { status: VoiceStatus; link: VoiceLink }) {
  const missing = status.models.filter((m) => m.state !== 'ready');
  const downloading = status.models.some((m) => m.state === 'downloading');
  const total = status.models.reduce((sum, m) => sum + m.bytes, 0);
  const remaining = missing.reduce((sum, m) => sum + m.bytes, 0);
  return (
    <Card className={s.card}>
      <h2 className={p.sectionTitle}>Speech models</h2>
      <p>
        She needs three models, which ORCA downloads only when you press the button. Nothing is fetched until then, and each file is checked against its published checksum before it is used. Together they are {megabytes(total)}.
      </p>
      <ul className={s.models} aria-label="Speech models">
        {status.models.map((model) => (
          <ModelRow key={model.id} model={model} />
        ))}
      </ul>
      <div className={s.actions}>
        {missing.length === 0 ? (
          <p className={s.muted}>All three are on this computer.</p>
        ) : downloading ? (
          <Button onClick={() => void link.cancelDownload()}>Cancel</Button>
        ) : (
          <Button variant="primary" onClick={() => void link.download()}>
            Download ({megabytes(remaining)})
          </Button>
        )}
      </div>
      {status.problem === 'download' && (
        <p role="alert" className={s.error}>
          {PROBLEM_NOTES.download}
        </p>
      )}
    </Card>
  );
}

export default function VoicePage({ link }: { link: VoiceLink }) {
  const status = useVoiceStatus(link);
  const note = status?.problem && status.problem !== 'download' ? PROBLEM_NOTES[status.problem] : null;
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Desktop</div>
          <h1 className={p.title}>Talk to her 🎙️</h1>
        </div>
      </header>

      <MicIndicator status={status} detail className={s.indicator} />

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>What voice does</h2>
        <p>Press her microphone button and talk. She turns your speech into text, sends that text to Claude, or to OpenRouter if you chose it in chat settings, as a chat message, and speaks the reply in her own voice. Two optional switches below let you interrupt her by talking and wake her by saying “Hey Orca”.{status && !status.interrupt && !status.wake.on ? ' Both are off.' : ''}</p>
        <ul className={s.points}>
          <li>
            <strong>Stays on this computer:</strong> the microphone sound, the speech models and her voice. No audio ever leaves it, and none is saved.
          </li>
          <li>
            <strong>Goes to Claude, or to OpenRouter if you chose it:</strong> the text of what you said and a note that you said it aloud, with the same context as a typed message, listed on the Privacy page. Like any message, it is also kept in your chat history on this computer.
          </li>
          <li>
            <strong>The microphone</strong> is closed unless you press her button or Test microphone, or turn on one of the switches. With nothing switched on, it is open only while she is listening and for a test. If you turn on interrupting it is also open while she talks, and if you turn on the wake word it is also open while she is ready. Those two use small models that hear whether someone is speaking, or the phrase “Hey Orca”, and record nothing; interrupting holds the last moment, under a second, in memory so your first words are not lost. Only her own window can use it, and when it is open for anything but a listen you pressed for, a banner on her, in the tray and on this page says so.
          </li>
        </ul>
      </Card>

      {status === null ? null : (
        <>
          <Models status={status} link={link} />
          <Card className={s.card}>
            <h2 className={p.sectionTitle}>Voice</h2>
            <label className={s.switch}>
              <input type="checkbox" role="switch" checked={status.enabled} aria-checked={status.enabled} onChange={(event) => void link.setEnabled(event.target.checked)} />
              <span>{status.enabled ? 'Voice is on' : 'Voice is off'}</span>
            </label>
            <p className={s.muted} role="status">
              {PHASE_LINES[status.phase]}
            </p>
            {note && (
              <p role="alert" className={s.error}>
                {note}
              </p>
            )}
            {status.phase === 'failed' && (
              <div className={s.actions}>
                <Button onClick={() => void link.setEnabled(true)}>Try again</Button>
              </div>
            )}
            <label className={s.rate}>
              <span>Speaking speed: {status.rate.toFixed(2)}×</span>
              <input
                type="range"
                min={VOICE_RATE.min}
                max={VOICE_RATE.max}
                step={0.05}
                value={status.rate}
                aria-label="Speaking speed"
                onChange={(event) => void link.setRate(Number(event.target.value))}
              />
            </label>
          </Card>
          <InterruptCard status={status} link={link} />
          <WakeCard status={status} link={link} />
          <MicrophoneCard status={status} link={link} />
        </>
      )}
    </div>
  );
}

import { VOICE_RATE, type VoiceLink, type VoiceModel, type VoiceStatus } from '../platform/contract';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import { DOWNLOAD_FAILURES, megabytes, PHASE_LINES, PROBLEM_NOTES } from './labels';
import { useVoiceStatus } from './useVoiceStatus';
import s from './VoicePage.module.css';

const ROLE_NAMES = { vad: 'Hears you start and stop', stt: 'Speech to text', tts: 'Her voice' } as const;

function ModelRow({ model }: { model: VoiceModel }) {
  const done = model.state === 'ready';
  return (
    <li className={s.model}>
      <div className={s.modelHead}>
        <strong>{model.name}</strong>
        <span className={s.muted}>{ROLE_NAMES[model.role]}</span>
      </div>
      <p className={s.muted}>{model.purpose}</p>
      <dl className={s.facts}>
        <div>
          <dt>Size</dt>
          <dd>{megabytes(model.bytes)}</dd>
        </div>
        <div>
          <dt>From</dt>
          <dd>{model.source}</dd>
        </div>
        <div>
          <dt>Licence</dt>
          <dd>{model.licence}</dd>
        </div>
        <div>
          <dt>State</dt>
          <dd>
            {done ? 'Downloaded' : model.state === 'downloading' ? `Downloading, ${megabytes(model.received)} of ${megabytes(model.bytes)}` : model.state === 'failed' ? 'Failed' : 'Not downloaded'}
          </dd>
        </div>
      </dl>
      {model.state === 'downloading' && <progress className={s.progress} max={model.bytes} value={model.received} aria-label={`Downloading ${model.name}`} />}
      {model.state === 'failed' && model.failure && (
        <p role="alert" className={s.error}>
          {DOWNLOAD_FAILURES[model.failure]}
        </p>
      )}
    </li>
  );
}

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

      <Card className={s.card}>
        <h2 className={p.sectionTitle}>What voice does</h2>
        <p>Press her microphone button and talk. She turns your speech into text, sends that text to Claude as an ordinary chat message, and speaks the reply in her own voice.</p>
        <ul className={s.points}>
          <li>
            <strong>Stays on this computer:</strong> the microphone sound, the speech models and her voice. No audio ever leaves it, and none is saved.
          </li>
          <li>
            <strong>Goes to Claude:</strong> only the text of what you said, as if you had typed it, with the same context as a typed message (the time, your names, and what her tools read). Like any message, it is also kept in your chat history on this computer.
          </li>
          <li>
            <strong>The microphone</strong> is open only while she is listening, which is while the system’s microphone indicator shows. It is off by default, and only her own window can use it.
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
        </>
      )}
    </div>
  );
}

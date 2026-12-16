import type { VoiceModel } from '../platform/contract';
import { DOWNLOAD_FAILURES, megabytes } from './labels';
import s from './VoicePage.module.css';

const ROLE_NAMES = { vad: 'Hears you start and stop', stt: 'Speech to text', tts: 'Her voice' } as const;

export function ModelRow({ model, roleName }: { model: VoiceModel; roleName?: string }) {
  const done = model.state === 'ready';
  return (
    <li className={s.model}>
      <div className={s.modelHead}>
        <strong>{model.name}</strong>
        <span className={s.muted}>{roleName ?? ROLE_NAMES[model.role as keyof typeof ROLE_NAMES]}</span>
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
      {!model.selectable && <p className={s.muted}>Not available yet: its publisher lists no checksum, so ORCA cannot verify a download.</p>}
      {model.state === 'downloading' && <progress className={s.progress} max={model.bytes} value={model.received} aria-label={`Downloading ${model.name}`} />}
      {model.state === 'failed' && model.failure && (
        <p role="alert" className={s.error}>
          {DOWNLOAD_FAILURES[model.failure]}
        </p>
      )}
    </li>
  );
}


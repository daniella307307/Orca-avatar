import { useEffect, useState } from 'react';
import type { MicrophoneUse, VoiceLink, VoiceStatus, VoiceUnsaved } from '../platform/contract';
import { useCompanionShown } from '../platform/useCompanionShown';
import { Button, Card } from '../design/ui';
import p from '../modules/pages.module.css';
import { megabytes, unsavedChange, WAKE_FAILURES } from './labels';
import { ModelRow } from './ModelRow';
import s from './VoicePage.module.css';

function useLevel(link: VoiceLink, testing: boolean): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!testing) return setLevel(0);
    return link.onLevel(setLevel);
  }, [link, testing]);
  return level;
}

export function UnsavedNote({ setting, status }: { setting: keyof VoiceUnsaved; status: VoiceStatus }) {
  const change = unsavedChange(setting, status);
  return (
    change && (
      <p className={s.muted} role="status">
        {change.long}
      </p>
    )
  );
}

export function InterruptCard({ status, link }: { status: VoiceStatus; link: VoiceLink }) {
  return (
    <Card className={s.card}>
      <h2 className={p.sectionTitle}>Interrupting her</h2>
      <label className={s.switch}>
        <input type="checkbox" role="switch" checked={status.interrupt} aria-checked={status.interrupt} onChange={(event) => void link.setInterrupt(event.target.checked)} />
        <span>Let me interrupt her by talking</span>
      </label>
      <UnsavedNote setting="interrupt" status={status} />
      <p className={s.muted}>
        Off by default. While she is talking, the microphone stays open and a small model on this computer listens only for whether someone is speaking. Only the last moment, under a second, is held in memory, and nothing is transcribed or sent unless you speak over her for about two thirds of a second (unmeasured). Then she stops, and listens, starting with the words you just said. It is unmeasured how well it tells you from her own voice in a real room, so try it before relying on it.
      </p>
    </Card>
  );
}

function wakeIdleReason(status: VoiceStatus, hidden: boolean): string | null {
  const { wake } = status;
  if (!status.enabled) return 'Voice is off.';
  if (wake.model?.state !== 'ready') return 'The wake word waits until the keyword model is downloaded.';
  if (wake.paused) return status.unsaved.wakePaused ? 'Paused until you resume it or ORCA quits.' : 'Paused until you resume it.';
  if (wake.contextPaused) return 'Paused because context is paused.';
  if (wake.failed) return null;
  if (hidden) return 'Her window is hidden. Show her to use the wake word.';
  return 'The wake word waits while she is busy, and listens again when she is ready.';
}

const MICROPHONE_NOW: Readonly<Record<Exclude<MicrophoneUse, 'wake-word'>, string>> = {
  none: 'The microphone is closed.',
  utterance: 'The microphone is open only because she is listening.',
  interrupt: 'The microphone is open only so you can interrupt her.',
  test: 'The microphone is open only for the test.',
};

function wakeLine(status: VoiceStatus, hidden: boolean): string | null {
  if (!status.wake.on || status.microphone === 'wake-word') return null;
  const why = wakeIdleReason(status, hidden);
  return why && `${why} ${MICROPHONE_NOW[status.microphone]}`;
}

export function WakeCard({ status, link }: { status: VoiceStatus; link: VoiceLink }) {
  const shown = useCompanionShown();
  const { wake } = status;
  const model = wake.model;
  const downloading = model?.state === 'downloading';
  const line = wakeLine(status, !shown);
  return (
    <Card className={s.card}>
      <h2 className={p.sectionTitle}>Wake word</h2>
      <label className={s.switch}>
        <input type="checkbox" role="switch" checked={wake.on} aria-checked={wake.on} onChange={(event) => void link.setWake(event.target.checked)} />
        <span>Listen for “Hey Orca”</span>
      </label>
      <UnsavedNote setting="wake" status={status} />
      <p className={s.muted}>
        Off by default. While it is on, voice is on, her window is shown and she is ready, the microphone stays open and a small keyword model on this computer listens for “Hey Orca” and nothing else. It does not record, transcribe or send anything, and the system’s microphone indicator stays on the whole time. When it hears the phrase she listens, as if you had pressed her microphone button. Pause context pauses it too. Its accuracy is unmeasured.
      </p>
      {wake.on && (
        <div className={s.actions}>
          <Button onClick={() => void link.pauseWake(!wake.paused)}>{wake.paused ? 'Resume wake word' : 'Pause wake word until I resume'}</Button>
        </div>
      )}
      {wake.on && <UnsavedNote setting="wakePaused" status={status} />}
      {line && (
        <p className={s.muted} role="status">
          {line}
        </p>
      )}
      {wake.failed && (
        <p role="alert" className={s.error}>
          {WAKE_FAILURES[wake.failed]}
        </p>
      )}
      {model && (
        <>
          <p className={s.muted}>The keyword model is a separate download, approved on its own. Nothing is fetched until you press its button.</p>
          <ul className={s.models} aria-label="Wake word model">
            <ModelRow model={model} roleName="Hears “Hey Orca”" />
          </ul>
          <div className={s.actions}>
            {model.state === 'ready' ? (
              <p className={s.muted}>The keyword model is on this computer.</p>
            ) : downloading ? (
              <Button onClick={() => void link.cancelWakeDownload()}>Cancel</Button>
            ) : (
              <Button variant="primary" disabled={!model.selectable} onClick={() => void link.downloadWake()}>
                Download the keyword model ({megabytes(model.bytes)})
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

export function MicrophoneCard({ status, link }: { status: VoiceStatus; link: VoiceLink }) {
  const shown = useCompanionShown();
  const testing = status.microphone === 'test';
  const level = useLevel(link, testing);
  const { chosen, devices } = status.input;
  const missing = chosen !== null && devices.length > 0 && !devices.some((d) => d.id === chosen.id);
  const options = chosen !== null && !devices.some((d) => d.id === chosen.id) ? [...devices, chosen] : devices;
  const reason = !status.enabled ? 'Turn voice on to test the microphone.' : status.phase !== 'ready' ? 'You can test the microphone while she is ready.' : !shown ? 'Show her first: only her window can use the microphone.' : null;
  return (
    <Card className={s.card}>
      <h2 className={p.sectionTitle}>Microphone</h2>
      <label className={s.rate}>
        <span>Input device</span>
        <select
          aria-label="Input device"
          value={chosen?.id ?? ''}
          onChange={(event) => void link.chooseInput(options.find((d) => d.id === event.target.value) ?? null)}
        >
          <option value="">System default</option>
          {options.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
              {missing && d.id === chosen?.id ? ' (not connected)' : ''}
            </option>
          ))}
        </select>
      </label>
      {devices.length === 0 && <p className={s.muted}>The list fills in the first time she opens the microphone, for instance when you test it.</p>}
      {missing && <p className={s.muted}>That device is not connected. She uses the system default until it is back, and remembers your choice.</p>}
      <div className={s.actions}>
        <Button disabled={reason !== null || testing} onClick={() => void link.testMicrophone()}>
          Test microphone
        </Button>
      </div>
      {reason && <p className={s.muted}>{reason}</p>}
      {testing && (
        <label className={s.rate}>
          <span>Say something. The bar should move.</span>
          <meter min={0} max={1} value={level} aria-label="Microphone level" />
        </label>
      )}
      <p className={s.muted}>The test opens the microphone for a few seconds. Her window measures how loud it is and sends ORCA that number. It keeps nothing and sends no sound anywhere.</p>
    </Card>
  );
}

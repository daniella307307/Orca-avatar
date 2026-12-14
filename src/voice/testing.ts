import type { VoiceLink, VoiceModel, VoiceSpeech, VoiceStatus } from '../platform/contract';

export const model = (patch: Partial<VoiceModel> = {}): VoiceModel => ({
  id: 'silero-vad',
  role: 'vad',
  name: 'Silero VAD',
  purpose: 'Hears when you start and stop talking',
  bytes: 643_854,
  licence: 'MIT',
  source: 'github.com',
  state: 'absent',
  received: 0,
  failure: null,
  ...patch,
});

export const THREE: readonly VoiceModel[] = [
  model(),
  model({ id: 'moonshine-tiny-en', role: 'stt', name: 'Moonshine tiny (English)', purpose: 'Turns what you say into text', bytes: 29_858_559 }),
  model({ id: 'kokoro-en', role: 'tts', name: 'Kokoro (English voice)', purpose: 'Her voice', bytes: 132_353_410, licence: 'Apache-2.0' }),
];

export const status = (patch: Partial<VoiceStatus> = {}): VoiceStatus => ({ enabled: true, phase: 'ready', problem: null, models: THREE.map((m) => ({ ...m, state: 'ready', received: m.bytes })), rate: 1, saying: false, ...patch });

export function fakeVoice(initial: VoiceStatus = status()) {
  let current = initial;
  const calls: string[] = [];
  const listeners = new Set<(s: VoiceStatus) => void>();
  const link: VoiceLink = {
    status: async () => current,
    setEnabled: async (on) => void calls.push(`enabled ${on}`),
    download: async () => void calls.push('download'),
    cancelDownload: async () => void calls.push('cancel download'),
    listen: async () => void calls.push('listen'),
    finish: async () => void calls.push('finish'),
    cancel: async () => void calls.push('cancel'),
    microphoneFailed: async () => void calls.push('microphone failed'),
    setRate: async (rate) => void calls.push(`rate ${rate}`),
    pushAudio: () => undefined,
    played: () => undefined,
    onChange: (l) => (listeners.add(l), () => void listeners.delete(l)),
    onSpeech: (_l: (s: VoiceSpeech) => void) => () => undefined,
  };
  return { link, calls, change: (next: VoiceStatus) => ((current = next), listeners.forEach((l) => l(next))) };
}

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
  selectable: true,
  ...patch,
});

export const THREE: readonly VoiceModel[] = [
  model(),
  model({ id: 'moonshine-tiny-en', role: 'stt', name: 'Moonshine tiny (English)', purpose: 'Turns what you say into text', bytes: 29_858_559 }),
  model({ id: 'kokoro-en', role: 'tts', name: 'Kokoro (English voice)', purpose: 'Her voice', bytes: 132_353_410, licence: 'Apache-2.0' }),
];

export const WAKE_MODEL: VoiceModel = model({ id: 'kws-gigaspeech-en', role: 'wake', name: 'Hey Orca keyword spotter (English)', purpose: 'Hears the phrase "Hey Orca"', bytes: 15_667_804, licence: 'Apache-2.0' });

export const status = (patch: Partial<VoiceStatus> = {}): VoiceStatus => ({
  enabled: true,
  phase: 'ready',
  problem: null,
  models: THREE.map((m) => ({ ...m, state: 'ready', received: m.bytes })),
  rate: 1,
  saying: false,
  microphone: 'none',
  startedBy: null,
  interrupt: false,
  wake: { on: false, paused: false, contextPaused: false, failed: null, model: { ...WAKE_MODEL, state: 'ready', received: WAKE_MODEL.bytes } },
  unsaved: { interrupt: false, wake: false, wakePaused: false },
  input: { chosen: null, devices: [] },
  ...patch,
});

export function fakeVoice(initial: VoiceStatus = status()) {
  let current = initial;
  const calls: string[] = [];
  const listeners = new Set<(s: VoiceStatus) => void>();
  const levels = new Set<(level: number) => void>();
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
    setInterrupt: async (on) => void calls.push(`interrupt ${on}`),
    setWake: async (on) => void calls.push(`wake ${on}`),
    pauseWake: async (paused) => void calls.push(`pause wake ${paused}`),
    downloadWake: async () => void calls.push('download wake'),
    cancelWakeDownload: async () => void calls.push('cancel wake download'),
    chooseInput: async (device) => void calls.push(`input ${device?.id ?? 'default'}`),
    testMicrophone: async () => void calls.push('test'),
    reportDevices: () => undefined,
    reportLevel: () => undefined,
    onLevel: (l) => (levels.add(l), () => void levels.delete(l)),
    pushAudio: () => undefined,
    played: () => undefined,
    onChange: (l) => (listeners.add(l), () => void listeners.delete(l)),
    onSpeech: (_l: (s: VoiceSpeech) => void) => () => undefined,
  };
  return { link, calls, level: (n: number) => levels.forEach((l) => l(n)), change: (next: VoiceStatus) => ((current = next), listeners.forEach((l) => l(next))) };
}

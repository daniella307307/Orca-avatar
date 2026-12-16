import { VOICE_RATE, type VoiceDevice } from '../../../src/platform/contract';
import type { Kv } from '../state/db';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Shell preferences main keeps for itself, in the same kv table. Pages cannot read or write `shell.*` keys. */
export interface ShellSettings {
  companionVisible(): boolean;
  setCompanionVisible(visible: boolean): void;
  greetAtStartup(): boolean;
  setGreetAtStartup(on: boolean): void;
  companionPosition(): { readonly x: number; readonly y: number } | null;
  setCompanionPosition(rect: Rect): void;
  /** Voice is off until the person turns it on, and stays as they left it. */
  voiceEnabled(): boolean;
  setVoiceEnabled(on: boolean): void;
  voiceRate(): number;
  setVoiceRate(rate: number): void;
  voiceInterrupt(): boolean;
  setVoiceInterrupt(on: boolean): void;
  voiceWake(): boolean;
  setVoiceWake(on: boolean): void;
  voiceWakePaused(): boolean;
  setVoiceWakePaused(paused: boolean): void;
  voiceInput(): VoiceDevice | null;
  setVoiceInput(device: VoiceDevice | null): void;
}

const KEYS = {
  companionVisible: 'shell.companion.visible',
  greetAtStartup: 'shell.companion.greet',
  companionPosition: 'shell.companion.position',
  voiceEnabled: 'shell.voice.enabled',
  voiceRate: 'shell.voice.rate',
  voiceInterrupt: 'shell.voice.interrupt',
  voiceWake: 'shell.voice.wake',
  voiceWakePaused: 'shell.voice.wake-paused',
  voiceInput: 'shell.voice.input',
} as const;

export function createShellSettings(kv: Kv): ShellSettings {
  const flag = (key: string, fallback: boolean) => {
    const raw = kv.get(key);
    return raw === null ? fallback : raw === 'true';
  };
  return {
    // Defaults from the plan: she is visible and greets you at startup until you say otherwise.
    companionVisible: () => flag(KEYS.companionVisible, true),
    setCompanionVisible: (visible) => kv.set(KEYS.companionVisible, String(visible)),
    greetAtStartup: () => flag(KEYS.greetAtStartup, true),
    setGreetAtStartup: (on) => kv.set(KEYS.greetAtStartup, String(on)),
    companionPosition() {
      try {
        const { x, y } = JSON.parse(kv.get(KEYS.companionPosition) ?? 'null') as { x?: unknown; y?: unknown };
        return Number.isInteger(x) && Number.isInteger(y) ? { x: x as number, y: y as number } : null;
      } catch {
        return null;
      }
    },
    setCompanionPosition: ({ x, y }) => kv.set(KEYS.companionPosition, JSON.stringify({ x, y })),
    voiceEnabled: () => flag(KEYS.voiceEnabled, false),
    setVoiceEnabled: (on) => kv.set(KEYS.voiceEnabled, String(on)),
    voiceRate() {
      const rate = Number(kv.get(KEYS.voiceRate));
      return Number.isFinite(rate) && rate >= VOICE_RATE.min && rate <= VOICE_RATE.max ? rate : VOICE_RATE.normal;
    },
    setVoiceRate: (rate) => kv.set(KEYS.voiceRate, String(rate)),
    voiceInterrupt: () => flag(KEYS.voiceInterrupt, false),
    setVoiceInterrupt: (on) => kv.set(KEYS.voiceInterrupt, String(on)),
    voiceWake: () => flag(KEYS.voiceWake, false),
    setVoiceWake: (on) => kv.set(KEYS.voiceWake, String(on)),
    voiceWakePaused() {
      try {
        const raw = kv.get(KEYS.voiceWakePaused);
        return raw !== null && raw !== 'false';
      } catch {
        return true;
      }
    },
    setVoiceWakePaused: (paused) => kv.set(KEYS.voiceWakePaused, String(paused)),
    voiceInput() {
      try {
        const { id, label } = JSON.parse(kv.get(KEYS.voiceInput) ?? 'null') as { id?: unknown; label?: unknown };
        return typeof id === 'string' && id !== '' && typeof label === 'string' ? { id, label } : null;
      } catch {
        return null;
      }
    },
    setVoiceInput: (device) => kv.set(KEYS.voiceInput, device === null ? 'null' : JSON.stringify({ id: device.id, label: device.label })),
  };
}

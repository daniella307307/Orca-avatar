// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_RATE } from '../../../src/platform/contract';
import type { Kv } from '../state/db';
import { createShellSettings } from './settings';

const memory = (): Kv => {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => void values.set(key, value),
    remove: (key) => void values.delete(key),
    entries: () => [...values],
  };
};

describe('the voice settings', () => {
  it('start with voice off and her speaking at her normal pace', () => {
    const settings = createShellSettings(memory());
    expect(settings.voiceEnabled()).toBe(false);
    expect(settings.voiceRate()).toBe(VOICE_RATE.normal);
  });

  it('keep what was set', () => {
    const kv = memory();
    const settings = createShellSettings(kv);
    settings.setVoiceEnabled(true);
    settings.setVoiceRate(1.25);
    const again = createShellSettings(kv);
    expect(again.voiceEnabled()).toBe(true);
    expect(again.voiceRate()).toBe(1.25);
    again.setVoiceEnabled(false);
    expect(createShellSettings(kv).voiceEnabled()).toBe(false);
  });

  it.each(['fast', '', '0', '9', 'NaN', '-1'])('read a damaged rate (%j) as the normal pace', (stored) => {
    const kv = memory();
    kv.set('shell.voice.rate', stored);
    expect(createShellSettings(kv).voiceRate()).toBe(VOICE_RATE.normal);
  });
});

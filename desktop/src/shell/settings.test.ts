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

describe('the interruption, wake word and input settings', () => {
  it('start off, so nothing listens that the person did not switch on, and with the system default device', () => {
    const settings = createShellSettings(memory());
    expect(settings.voiceInterrupt()).toBe(false);
    expect(settings.voiceWake()).toBe(false);
    expect(settings.voiceInput()).toBeNull();
  });

  it('keep what was set, including the label of the chosen device, and the default again', () => {
    const kv = memory();
    const settings = createShellSettings(kv);
    settings.setVoiceInterrupt(true);
    settings.setVoiceWake(true);
    settings.setVoiceInput({ id: 'abc', label: 'Headset' });
    const again = createShellSettings(kv);
    expect([again.voiceInterrupt(), again.voiceWake(), again.voiceInput()]).toEqual([true, true, { id: 'abc', label: 'Headset' }]);
    again.setVoiceWake(false);
    again.setVoiceInput(null);
    expect([createShellSettings(kv).voiceWake(), createShellSettings(kv).voiceInput()]).toEqual([false, null]);
  });

  it.each(['', 'null', 'not json', '{}', '{"id":3,"label":"x"}', '{"id":"","label":"x"}', '{"id":"a"}', '[]'])('read a damaged device (%j) as the default', (stored) => {
    const kv = memory();
    kv.set('shell.voice.input', stored);
    expect(createShellSettings(kv).voiceInput()).toBeNull();
  });

  it('keep the wake word pause until it is resumed, unpaused until it is first paused', () => {
    const kv = memory();
    expect(createShellSettings(kv).voiceWakePaused()).toBe(false);
    createShellSettings(kv).setVoiceWakePaused(true);
    expect(createShellSettings(kv).voiceWakePaused()).toBe(true);
    createShellSettings(kv).setVoiceWakePaused(false);
    expect(createShellSettings(kv).voiceWakePaused()).toBe(false);
  });

  it.each(['yes', '1', '', 'False'])('read a damaged wake word pause (%j) as paused', (stored) => {
    const kv = memory();
    kv.set('shell.voice.wake-paused', stored);
    expect(createShellSettings(kv).voiceWakePaused()).toBe(true);
  });

  it('read the wake word pause as paused when the settings cannot be read', () => {
    const broken: Kv = { ...memory(), get: () => { throw new Error('database disk image is malformed'); } };
    expect(createShellSettings(broken).voiceWakePaused()).toBe(true);
  });

  it.each(['yes', '1', ''])('read a damaged switch (%j) as off', (stored) => {
    const kv = memory();
    kv.set('shell.voice.wake', stored);
    kv.set('shell.voice.interrupt', stored);
    expect([createShellSettings(kv).voiceWake(), createShellSettings(kv).voiceInterrupt()]).toEqual([false, false]);
  });
});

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

import { describe, expect, it } from 'vitest';
import type { VoicePhase } from '../platform/contract';
import { cancelButton, MICROPHONE_OPEN, megabytes, micButton, openMicrophone, trayTooltip, voiceBubble, WAKE_FAILURES } from './labels';

describe('what her bubble says about voice', () => {
  it('says she is listening while the microphone is open, and shows dots while she works out what was said', () => {
    expect(voiceBubble({ phase: 'listening', problem: null })).toBe('Listening…');
    expect(voiceBubble({ phase: 'hearing', problem: null })).toBe('Listening…');
    expect(voiceBubble({ phase: 'transcribing', problem: null })).toBe('…');
  });

  it('words the notes that pass, and says nothing when nothing needs saying', () => {
    expect(voiceBubble({ phase: 'ready', problem: 'not-heard' })).toBe('I didn’t catch that.');
    expect(voiceBubble({ phase: 'ready', problem: 'busy' })).toBe('I’m still answering.');
    expect(voiceBubble({ phase: 'ready', problem: 'microphone' })).toBe('I can’t open the microphone.');
    expect(voiceBubble({ phase: 'ready', problem: 'engine' })).toBe('I couldn’t turn that into words. Try again.');
    expect(voiceBubble({ phase: 'ready', problem: 'too-long' })).toBe('That was too long for one message.');
    expect(voiceBubble({ phase: 'ready', problem: null })).toBeNull();
    expect(voiceBubble({ phase: 'speaking', problem: null })).toBeNull();
    expect(voiceBubble({ phase: 'failed', problem: 'process' })).toBeNull();
  });
});

describe('the microphone button for each phase', () => {
  const at = (phase: VoicePhase) => micButton(phase, 'Muse');

  it('is absent while voice is off', () => {
    expect(at('off')).toBeNull();
  });

  it('is labelled for what pressing it does', () => {
    expect(at('ready')).toEqual({ label: 'Talk to Muse', action: 'listen' });
    expect(at('listening')).toEqual({ label: 'Done talking, send it to Muse', action: 'finish' });
    expect(at('hearing')).toEqual(at('listening'));
    expect(at('speaking')).toEqual({ label: 'Stop Muse and talk', action: 'listen' });
    expect(at('needs-models')).toEqual({ label: 'Set up voice', action: 'setup' });
    expect(at('failed')).toEqual({ label: 'Voice stopped working. Open voice settings', action: 'setup' });
  });

  it('cannot be pressed while the engine starts or she works out what was said', () => {
    expect(at('starting')).toMatchObject({ action: null });
    expect(at('transcribing')).toMatchObject({ action: null });
  });
});

describe('the button that ends what she is doing without the microphone', () => {
  it('cancels while she listens or works out what was said, and stops her while she speaks', () => {
    for (const phase of ['listening', 'hearing', 'transcribing'] as const) expect(cancelButton(phase), phase).toEqual({ label: 'Cancel, send nothing', kind: 'cancel' });
    expect(cancelButton('speaking')).toEqual({ label: 'Stop talking', kind: 'stop' });
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'failed'] as const) expect(cancelButton(phase), phase).toBeNull();
  });
});

describe('sizes', () => {
  it('counts decimal megabytes, with a decimal for the small ones', () => {
    expect(megabytes(643_854)).toBe('0.6 MB');
    expect(megabytes(6_305_773)).toBe('6.3 MB');
    expect(megabytes(29_858_559)).toBe('30 MB');
    expect(megabytes(132_353_410)).toBe('132 MB');
    expect(megabytes(162_855_823)).toBe('163 MB');
  });
});

describe('what an open microphone says about itself', () => {
  it('names each use that is not a listen the person pressed for, in words that say what hears the sound', () => {
    expect(Object.keys(MICROPHONE_OPEN).sort()).toEqual(['interrupt', 'interrupted', 'test', 'wake-word', 'woken']);
    expect(MICROPHONE_OPEN['wake-word'].short).toBe('Microphone open, waiting for “Hey Orca”');
    expect(MICROPHONE_OPEN['wake-word'].long).toMatch(/Nothing is recorded, transcribed or sent/);
    expect(MICROPHONE_OPEN.interrupt.short).toBe('Microphone open so you can interrupt her');
    expect(MICROPHONE_OPEN.interrupt.long).toMatch(/Nothing is recorded/);
    expect(MICROPHONE_OPEN.test.long).toMatch(/Nothing is kept and nothing is sent/);
    expect(MICROPHONE_OPEN.woken.short).toBe('Listening because you said “Hey Orca”');
    expect(MICROPHONE_OPEN.woken.long).toMatch(/sent to Claude/);
    expect(MICROPHONE_OPEN.interrupted.short).toBe('Listening because you spoke over her');
  });

  it('says nothing for a closed microphone, leaves a pressed listen to her own bubble, and says why for any other listen', () => {
    expect(openMicrophone({ microphone: 'none', startedBy: null })).toBeNull();
    expect(openMicrophone({ microphone: 'utterance', startedBy: 'press' })).toBeNull();
    expect(openMicrophone({ microphone: 'utterance', startedBy: 'wake-word' })).toMatchObject({ use: 'woken' });
    expect(openMicrophone({ microphone: 'utterance', startedBy: 'interrupt' })).toMatchObject({ use: 'interrupted' });
    for (const use of ['wake-word', 'interrupt', 'test'] as const) expect(openMicrophone({ microphone: use, startedBy: null })).toMatchObject({ use, short: MICROPHONE_OPEN[use].short });
  });

  it('puts the open microphone in the tray’s tooltip, and only then', () => {
    expect(trayTooltip({ microphone: 'none', startedBy: null })).toBe('ORCA');
    expect(trayTooltip({ microphone: 'utterance', startedBy: 'press' })).toBe('ORCA');
    expect(trayTooltip({ microphone: 'wake-word', startedBy: null })).toBe('ORCA: Microphone open, waiting for “Hey Orca”');
    expect(trayTooltip({ microphone: 'interrupt', startedBy: null })).toBe('ORCA: Microphone open so you can interrupt her');
    expect(trayTooltip({ microphone: 'utterance', startedBy: 'wake-word' })).toBe('ORCA: Listening because you said “Hey Orca”');
    expect(trayTooltip({ microphone: 'utterance', startedBy: 'interrupt' })).toBe('ORCA: Listening because you spoke over her');
  });

  it('words each wake word failure with what to do', () => {
    expect(WAKE_FAILURES.spotter).toMatch(/microphone is closed for it.*off and on/);
    expect(WAKE_FAILURES.microphone).toMatch(/could not open the microphone.*off and on/);
  });
});

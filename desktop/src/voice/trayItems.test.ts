// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ListenCause, MicrophoneUse, VoicePhase, VoiceStatus } from '../../../src/platform/contract';
import { voiceTrayItems } from './trayItems';

const calls: string[] = [];
const actions = {
  openSettings: () => void calls.push('settings'),
  startListening: () => void calls.push('start'),
  cancel: () => void calls.push('cancel'),
  pauseWake: (paused: boolean) => void calls.push(`pause ${paused}`),
  turnOffWake: () => void calls.push('wake off'),
  turnOffInterrupt: () => void calls.push('interrupt off'),
};
const NO_WAKE: VoiceStatus['wake'] = { on: false, paused: false, contextPaused: false, failed: null, model: null };
const SAVED: VoiceStatus['unsaved'] = { interrupt: false, wake: false, wakePaused: false };
const of = (phase: VoicePhase, microphone: MicrophoneUse = 'none', wake: VoiceStatus['wake'] = NO_WAKE, startedBy: ListenCause | null = microphone === 'utterance' ? 'press' : null) => ({ phase, microphone, startedBy, interrupt: false, wake, unsaved: SAVED });
const labels = (phase: VoicePhase, microphone: MicrophoneUse = 'none', wake: VoiceStatus['wake'] = NO_WAKE) => voiceTrayItems(of(phase, microphone, wake), actions).map((i) => i.label);

describe('the tray’s voice entries', () => {
  it('always lead to the voice page, so voice can be set up from a tray with nothing else showing', () => {
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'failed'] as const) {
      expect(labels(phase)[0], phase).toBe('Voice…');
    }
  });

  it('offer to start listening only when voice is ready, to stop listening while she listens, and to stop talking while she speaks', () => {
    expect(labels('ready')).toEqual(['Voice…', 'Start listening']);
    expect(labels('listening', 'utterance')).toEqual(['Voice…', 'Stop listening']);
    expect(labels('hearing', 'utterance')).toEqual(['Voice…', 'Stop listening']);
    expect(labels('speaking')).toEqual(['Voice…', 'Stop talking']);
    for (const phase of ['off', 'needs-models', 'starting', 'transcribing', 'failed'] as const) expect(labels(phase), phase).toEqual(['Voice…']);
  });

  it('click through to the right action', () => {
    calls.length = 0;
    for (const item of voiceTrayItems(of('ready'), actions)) item.click();
    for (const item of voiceTrayItems(of('listening', 'utterance'), actions)) item.click();
    for (const item of voiceTrayItems(of('speaking'), actions)) item.click();
    expect(calls).toEqual(['settings', 'start', 'settings', 'cancel', 'settings', 'cancel']);
  });

  it('say, in a line that cannot be clicked, that the microphone is open for the wake word, and offer to pause and to turn it off', () => {
    const items = voiceTrayItems(of('ready', 'wake-word', { ...NO_WAKE, on: true }), actions);
    expect(items.map((i) => i.label)).toEqual(['Voice…', 'Microphone open, waiting for “Hey Orca”', 'Pause wake word until I resume', 'Turn off wake word', 'Start listening']);
    expect(items[1]!.enabled).toBe(false);
    calls.length = 0;
    items[2]!.click();
    items[3]!.click();
    expect(calls).toEqual(['pause true', 'wake off']);
  });

  it('say the microphone is open for interruption while she talks, and offer to turn that off', () => {
    const items = voiceTrayItems(of('speaking', 'interrupt'), actions);
    expect(items.map((i) => i.label)).toEqual(['Voice…', 'Microphone open so you can interrupt her', 'Turn off interrupting', 'Stop talking']);
    calls.length = 0;
    items[2]!.click();
    expect(calls).toEqual(['interrupt off']);
  });

  it('say why she is listening when the wake word or speaking over her opened the listen, offer to pause or turn off a wake word listen, and add nothing for a press', () => {
    expect(voiceTrayItems(of('hearing', 'utterance', { ...NO_WAKE, on: true }, 'wake-word'), actions).map((i) => i.label)).toEqual(['Voice…', 'Listening because you said “Hey Orca”', 'Pause wake word until I resume', 'Turn off wake word', 'Stop listening']);
    expect(voiceTrayItems(of('listening', 'utterance', NO_WAKE, 'interrupt'), actions).map((i) => i.label)).toEqual(['Voice…', 'Listening because you spoke over her', 'Stop listening']);
    expect(labels('listening', 'utterance')).toEqual(['Voice…', 'Stop listening']);
  });

  it('show a paused wake word as paused, with a way back, and say when Pause context did it', () => {
    expect(labels('ready', 'none', { ...NO_WAKE, on: true, paused: true })).toEqual(['Voice…', 'Wake word paused until you resume it', 'Resume wake word', 'Start listening']);
    expect(labels('ready', 'none', { ...NO_WAKE, on: true, contextPaused: true })).toEqual(['Voice…', 'Wake word paused with context', 'Start listening']);
    expect(labels('ready', 'none', { ...NO_WAKE, on: false, paused: true })).toEqual(['Voice…', 'Start listening']);
  });

  it('say next to each control when a change could not be saved and lasts only until ORCA quits', () => {
    const unsaved = (status: Partial<ReturnType<typeof of>>) => voiceTrayItems({ ...of('ready'), ...status }, actions).filter((i) => i.enabled === false).map((i) => i.label);
    expect(unsaved({ unsaved: { ...SAVED, wake: true, interrupt: true } })).toEqual(['Wake word off only until ORCA quits', 'Interrupting off only until ORCA quits']);
    expect(unsaved({ interrupt: true, wake: { ...NO_WAKE, on: true }, unsaved: { ...SAVED, wake: true, interrupt: true } })).toEqual(['Wake word on only until ORCA quits', 'Interrupting on only until ORCA quits']);
    expect(unsaved({ wake: { ...NO_WAKE, on: true, paused: true }, unsaved: { ...SAVED, wakePaused: true } })).toEqual(['Wake word paused until you resume it or ORCA quits']);
    expect(unsaved({ wake: { ...NO_WAKE, on: true }, unsaved: { ...SAVED, wakePaused: true } })).toEqual(['Wake word resumed only until ORCA quits']);
    expect(unsaved({ wake: { ...NO_WAKE, paused: true }, unsaved: { ...SAVED, wakePaused: true } })).toEqual([]);
  });

  it('say nothing about the microphone while it is closed, so a closed one is never described as open', () => {
    expect(labels('ready', 'none', { ...NO_WAKE, on: true }).join('|')).not.toMatch(/open/i);
  });
});

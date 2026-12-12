// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { VoicePhase } from '../../../src/platform/contract';
import { voiceTrayItems } from './trayItems';

const calls: string[] = [];
const actions = { openSettings: () => void calls.push('settings'), startListening: () => void calls.push('start'), cancel: () => void calls.push('cancel') };
const labels = (phase: VoicePhase) => voiceTrayItems(phase, actions).map((i) => i.label);

describe('the tray’s voice entries', () => {
  it('always lead to the voice page, so voice can be set up from a tray with nothing else showing', () => {
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'failed'] as const) {
      expect(labels(phase)[0], phase).toBe('Voice…');
    }
  });

  it('offer to start listening only when voice is ready, to stop listening while she listens, and to stop talking while she speaks', () => {
    expect(labels('ready')).toEqual(['Voice…', 'Start listening']);
    expect(labels('listening')).toEqual(['Voice…', 'Stop listening']);
    expect(labels('hearing')).toEqual(['Voice…', 'Stop listening']);
    expect(labels('speaking')).toEqual(['Voice…', 'Stop talking']);
    for (const phase of ['off', 'needs-models', 'starting', 'transcribing', 'failed'] as const) expect(labels(phase), phase).toEqual(['Voice…']);
  });

  it('click through to the right action', () => {
    for (const item of voiceTrayItems('ready', actions)) item.click();
    for (const item of voiceTrayItems('listening', actions)) item.click();
    for (const item of voiceTrayItems('speaking', actions)) item.click();
    expect(calls).toEqual(['settings', 'start', 'settings', 'cancel', 'settings', 'cancel']);
  });
});

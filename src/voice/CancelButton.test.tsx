import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { VoicePhase } from '../platform/contract';
import { CancelButton } from './CancelButton';
import { MicButton } from './MicButton';
import { fakeVoice, status } from './testing';

function show(phase: VoicePhase) {
  const voice = fakeVoice();
  const current = status({ phase, enabled: phase !== 'off' });
  render(
    <>
      <CancelButton voice={voice.link} status={current} />
      <MicButton voice={voice.link} status={current} twinName="Muse" onSetup={() => undefined} />
    </>,
  );
  return voice;
}

describe('the button beside her microphone that ends what she is doing without opening it', () => {
  it.each(['listening', 'hearing', 'transcribing'] as const)('cancels while she is %s, so nothing is sent, and leaves the microphone button to send', (phase) => {
    const voice = show(phase);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel, send nothing' }));
    expect(voice.calls).toEqual(['cancel']);
    if (phase !== 'transcribing') expect(screen.getByRole('button', { name: 'Done talking, send it to Muse' })).toBeTruthy();
  });

  it('stops her talking while she speaks, without listening, and the microphone button still stops her and listens', () => {
    const voice = show('speaking');
    fireEvent.click(screen.getByRole('button', { name: 'Stop talking' }));
    expect(voice.calls).toEqual(['cancel']);
    expect(screen.getByRole('button', { name: 'Stop Muse and talk' })).toBeTruthy();
  });

  it('is not there when there is nothing to cancel or stop', () => {
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'failed'] as const) {
      show(phase);
      expect(screen.queryByRole('button', { name: /Cancel|Stop talking/ }), phase).toBeNull();
    }
  });

  it.each(['listening', 'speaking'] as const)('answers Escape anywhere in her window while she is %s', (phase) => {
    const voice = show(phase);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(voice.calls).toEqual(['cancel']);
  });

  it('leaves alone an Escape that something nearer already answered', () => {
    const voice = show('listening');
    const nearer = (event: KeyboardEvent) => event.preventDefault();
    document.body.addEventListener('keydown', nearer);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    document.body.removeEventListener('keydown', nearer);
    expect(voice.calls).toEqual([]);
  });

  it('leaves Escape alone when it is not shown', () => {
    const ready = show('ready');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(ready.calls).toEqual([]);
  });
});

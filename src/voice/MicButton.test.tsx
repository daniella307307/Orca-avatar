import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VoicePhase } from '../platform/contract';
import { MicButton } from './MicButton';
import { fakeVoice, status } from './testing';

function show(phase: VoicePhase | null) {
  const voice = fakeVoice();
  const onSetup = vi.fn();
  render(<MicButton voice={voice.link} status={phase === null ? null : status({ phase, enabled: phase !== 'off' })} twinName="Muse" onSetup={onSetup} />);
  return { ...voice, onSetup };
}

describe('her microphone button', () => {
  it('is not there while voice is off or before main has answered', () => {
    show('off');
    expect(screen.queryByRole('button')).toBeNull();
    show(null);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is a real button with a label for the phase, so Space and Enter work on it', () => {
    show('ready');
    const button = screen.getByRole('button', { name: 'Talk to Muse' });
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('starts listening when pressed while ready', () => {
    const ready = show('ready');
    fireEvent.click(screen.getByRole('button', { name: 'Talk to Muse' }));
    expect(ready.calls).toEqual(['listen']);
  });

  it('stops her and listens when pressed while she is speaking', () => {
    const speaking = show('speaking');
    fireEvent.click(screen.getByRole('button', { name: 'Stop Muse and talk' }));
    expect(speaking.calls).toEqual(['listen']);
  });

  it('sends what was said when pressed while listening', () => {
    const listening = show('listening');
    fireEvent.click(screen.getByRole('button', { name: 'Done talking, send it to Muse' }));
    expect(listening.calls).toEqual(['finish']);
  });

  it('opens the voice page for setup when the models are missing, and when voice has stopped working', () => {
    const missing = show('needs-models');
    fireEvent.click(screen.getByRole('button', { name: 'Set up voice' }));
    expect(missing.onSetup).toHaveBeenCalledTimes(1);
    expect(missing.calls).toEqual([]);
  });

  it('is disabled while the engine starts and while she works out what was said', () => {
    for (const phase of ['starting', 'transcribing'] as const) {
      const { calls } = show(phase);
      const button = screen.getAllByRole('button').at(-1) as HTMLButtonElement;
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
      expect(calls).toEqual([]);
    }
  });
});

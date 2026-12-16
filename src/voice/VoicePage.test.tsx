import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { VoiceStatus } from '../platform/contract';
import { fakeVoice, model, status, THREE } from './testing';
import VoicePage from './VoicePage';

const absent = (patch: Partial<VoiceStatus> = {}): VoiceStatus => status({ enabled: false, phase: 'off', models: THREE, ...patch });

async function show(initial: VoiceStatus) {
  const voice = fakeVoice(initial);
  render(<VoicePage link={voice.link} />);
  await act(async () => undefined);
  return voice;
}

describe('the voice page', () => {
  it('says in plain words what stays on this computer and what goes to Claude', async () => {
    await show(absent());
    expect(screen.getByText(/No audio ever leaves it, and none is saved/)).toBeTruthy();
    expect(screen.getByText(/the text of what you said and a note that you said it aloud, with the same context as a typed message/)).toBeTruthy();
    expect(screen.getByText('Stays on this computer:').closest('li')!.textContent).not.toMatch(/text/);
    expect(screen.getByText(/kept in your chat history on this computer/)).toBeTruthy();
    expect(screen.getByText(/open only while she is listening/)).toBeTruthy();
  });

  it('lists each model with its size, source and licence, and the total, before anything is downloaded', async () => {
    const voice = await show(absent());
    const list = screen.getByRole('list', { name: 'Speech models' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain('Silero VAD');
    expect(rows[0]!.textContent).toContain('0.6 MB');
    expect(rows[1]!.textContent).toContain('Moonshine tiny (English)');
    expect(rows[1]!.textContent).toContain('30 MB');
    expect(rows[2]!.textContent).toContain('Apache-2.0');
    expect(rows.every((r) => r.textContent!.includes('github.com'))).toBe(true);
    expect(screen.getByText(/Together they are 163 MB/)).toBeTruthy();
    expect(voice.calls).toEqual([]);
  });

  it('downloads only when the button is pressed, and the button names the size still to fetch', async () => {
    const voice = await show(absent({ models: [{ ...THREE[0]!, state: 'ready', received: THREE[0]!.bytes }, THREE[1]!, THREE[2]!] }));
    fireEvent.click(screen.getByRole('button', { name: 'Download (162 MB)' }));
    expect(voice.calls).toEqual(['download']);
  });

  it('shows progress with a Cancel button while downloading, and what went wrong when one failed', async () => {
    const voice = await show(absent({ models: [{ ...THREE[0]!, state: 'ready' }, model({ ...THREE[1]!, state: 'downloading', received: 10_000_000 }), THREE[2]!] }));
    expect(screen.getByText(/Downloading, 10 MB of 30 MB/)).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Downloading Moonshine tiny (English)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(voice.calls).toEqual(['cancel download']);

    act(() => voice.change(absent({ problem: 'download', models: [{ ...THREE[0]!, state: 'ready' }, model({ ...THREE[1]!, state: 'failed', failure: 'checksum' }), THREE[2]!] })));
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['The file did not match its checksum, so ORCA deleted it.', 'A download did not finish. Nothing partial was kept.']);
    expect(screen.getByRole('button', { name: /^Download/ })).toBeTruthy();
  });

  it('says so, with no button, once every model is there', async () => {
    await show(status());
    expect(screen.getByText('All three are on this computer.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
  });

  it('turns voice on and off with a switch that shows where voice is', async () => {
    const voice = await show(absent());
    const toggle = screen.getByRole('switch') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(screen.getByText('Voice is off')).toBeTruthy();
    fireEvent.click(toggle);
    expect(voice.calls).toEqual(['enabled true']);
    act(() => voice.change(status({ phase: 'ready' })));
    expect(screen.getByText('Voice is on')).toBeTruthy();
    expect(screen.getByText('Ready. Press her microphone button to talk.')).toBeTruthy();
  });

  it('offers a retry and says why when voice stopped working', async () => {
    const voice = await show(status({ phase: 'failed', problem: 'process' }));
    expect(screen.getByRole('alert').textContent).toBe('Her speech engine stopped unexpectedly.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(voice.calls).toEqual(['enabled true']);
  });

  it('sets the speaking speed within the limits and shows it', async () => {
    const voice = await show(status({ rate: 1.25 }));
    const slider = screen.getByRole('slider', { name: 'Speaking speed' }) as HTMLInputElement;
    expect(slider.min).toBe('0.6');
    expect(slider.max).toBe('1.6');
    expect(screen.getByText('Speaking speed: 1.25×')).toBeTruthy();
    fireEvent.change(slider, { target: { value: '1.4' } });
    expect(voice.calls).toEqual(['rate 1.4']);
  });

  it('follows main’s changes after it has opened', async () => {
    const voice = await show(absent());
    act(() => voice.change(status({ phase: 'listening' })));
    expect(screen.getByText('Listening…')).toBeTruthy();
  });
});

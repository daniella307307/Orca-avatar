import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { VoiceStatus } from '../platform/contract';
import { PROBLEM_NOTES, WAKE_FAILURES } from './labels';
import { fakeVoice, model, status, THREE, WAKE_MODEL } from './testing';
import VoicePage from './VoicePage';

const shown = vi.hoisted(() => ({ value: true }));
vi.mock('../platform/useCompanionShown', () => ({ useCompanionShown: () => shown.value }));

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
    expect(screen.getByText(/closed unless you press her button or Test microphone/)).toBeTruthy();
    expect(screen.queryByText(/keep nothing/)).toBeNull();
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
    const toggle = screen.getByRole('switch', { name: /^Voice is/ }) as HTMLInputElement;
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

const WAKE = { ...WAKE_MODEL, id: 'kws', name: 'Hey Orca keyword spotter' };

describe('interrupting her, and the wake word, which are off until switched on', () => {
  it('has both switches off, and says in plain words what the microphone hears in each case', async () => {
    const voice = await show(status());
    const interrupt = screen.getByRole('switch', { name: 'Let me interrupt her by talking' }) as HTMLInputElement;
    const wake = screen.getByRole('switch', { name: 'Listen for “Hey Orca”' }) as HTMLInputElement;
    expect(interrupt.checked).toBe(false);
    expect(wake.checked).toBe(false);
    expect(screen.getByText(/listens only for whether someone is speaking/)).toBeTruthy();
    expect(screen.getByText(/listens for “Hey Orca” and nothing else/)).toBeTruthy();
    expect(screen.getByText(/It does not record, transcribe or send anything/)).toBeTruthy();
    expect(screen.getByText(/microphone indicator stays on the whole time/)).toBeTruthy();
    expect(screen.getByText(/Pause context pauses it too/)).toBeTruthy();
    fireEvent.click(interrupt);
    fireEvent.click(wake);
    expect(voice.calls).toEqual(['interrupt true', 'wake true']);
  });

  it('says beside a switch whose change could not be saved that it lasts only until ORCA quits, until it is saved', async () => {
    const voice = await show(status({ unsaved: { interrupt: true, wake: true, wakePaused: false } }));
    const card = (name: string) => screen.getByRole('heading', { name }).closest('section') as HTMLElement;
    expect(within(card('Interrupting her')).getByRole('status').textContent).toBe('ORCA could not save turning interrupting off, so it is off only until ORCA quits. After a restart it is on again.');
    expect(within(card('Wake word')).getByText('ORCA could not save turning the wake word off, so it is off only until ORCA quits. After a restart it is on again.')).toBeTruthy();
    act(() => voice.change(status({ interrupt: true, wake: { ...status().wake, on: true }, unsaved: { interrupt: true, wake: false, wakePaused: true } })));
    expect(screen.getByText('ORCA could not save turning interrupting on, so it is on only until ORCA quits. After a restart it is off again.')).toBeTruthy();
    expect(screen.getByText('ORCA could not save the resume, so it lasts only until ORCA quits. After a restart the wake word is paused again.')).toBeTruthy();
    act(() => voice.change(status()));
    expect(screen.queryByText(/ORCA could not save/)).toBeNull();
  });

  it('shows no microphone banner while it is closed or while she is only listening, and an amber one while it is open for something else', async () => {
    const voice = await show(status({ microphone: 'none' }));
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    act(() => voice.change(status({ phase: 'listening', microphone: 'utterance' })));
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    act(() => voice.change(status({ microphone: 'wake-word', wake: { ...status().wake, on: true } })));
    const banner = screen.getByTestId('microphone-open');
    expect(banner.getAttribute('data-use')).toBe('wake-word');
    expect(banner.textContent).toContain('Microphone open, waiting for “Hey Orca”');
    expect(banner.textContent).toContain('Nothing is recorded, transcribed or sent until it hears the phrase');
    act(() => voice.change(status({ phase: 'speaking', microphone: 'interrupt', interrupt: true })));
    expect(screen.getByTestId('microphone-open').textContent).toContain('Microphone open so you can interrupt her');
    act(() => voice.change(status({ phase: 'hearing', microphone: 'utterance', startedBy: 'wake-word', wake: { ...status().wake, on: true } })));
    expect(screen.getByTestId('microphone-open').getAttribute('data-use')).toBe('woken');
    expect(screen.getByTestId('microphone-open').textContent).toContain('Listening because you said “Hey Orca”');
    act(() => voice.change(status({ phase: 'listening', microphone: 'utterance', startedBy: 'interrupt', interrupt: true })));
    expect(screen.getByTestId('microphone-open').textContent).toContain('Listening because you spoke over her');
    act(() => voice.change(status({ phase: 'listening', microphone: 'utterance', startedBy: 'press' })));
    expect(screen.queryByTestId('microphone-open')).toBeNull();
  });

  it('lists the keyword model with its size, source and licence, and downloads it only from its own button', async () => {
    const voice = await show(status({ wake: { on: false, paused: false, contextPaused: false, failed: null, model: { ...WAKE, state: 'absent', received: 0 } } }));
    const list = screen.getByRole('list', { name: 'Wake word model' });
    expect(list.textContent).toContain('16 MB');
    expect(list.textContent).toContain('github.com');
    expect(list.textContent).toContain('Apache-2.0');
    expect(screen.getByText(/separate download, approved on its own/)).toBeTruthy();
    expect(screen.getByText('All three are on this computer.')).toBeTruthy();
    expect(voice.calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Download the keyword model (16 MB)' }));
    expect(voice.calls).toEqual(['download wake']);
  });

  it('keeps the three-model download for the three, and the keyword download for the keyword model', async () => {
    const voice = await show(absent({ wake: { on: false, paused: false, contextPaused: false, failed: null, model: { ...WAKE, state: 'absent', received: 0 } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Download (163 MB)' }));
    expect(voice.calls).toEqual(['download']);
    expect(screen.getByRole('button', { name: /keyword model/ })).toBeTruthy();
  });

  it('cannot download a keyword model whose publisher lists no checksum, and says why', async () => {
    const voice = await show(status({ wake: { on: false, paused: false, contextPaused: false, failed: null, model: { ...WAKE, state: 'absent', received: 0, selectable: false } } }));
    expect((screen.getByRole('button', { name: /Download the keyword model/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/publisher lists no checksum/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Download the keyword model/ }));
    expect(voice.calls).toEqual([]);
  });

  it('shows the keyword download’s progress and lets it be cancelled', async () => {
    const voice = await show(status({ wake: { on: false, paused: false, contextPaused: false, failed: null, model: { ...WAKE, state: 'downloading', received: 5_000_000 } } }));
    expect(screen.getByRole('progressbar', { name: 'Downloading Hey Orca keyword spotter' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(voice.calls).toEqual(['cancel wake download']);
  });

  it('offers pause and resume once it is on, and says why the microphone is closed when it is', async () => {
    const on = { on: true, paused: false, contextPaused: false, failed: null, model: { ...WAKE_MODEL, state: 'ready' as const, received: WAKE_MODEL.bytes } };
    const voice = await show(status({ wake: on, microphone: 'wake-word' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pause wake word until I resume' }));
    expect(voice.calls).toEqual(['pause wake true']);
    expect(screen.queryByText(/The microphone is closed/)).toBeNull();
    act(() => voice.change(status({ wake: { ...on, paused: true } })));
    expect(screen.getByText('Paused until you resume it. The microphone is closed.')).toBeTruthy();
    act(() => voice.change(status({ wake: { ...on, paused: true }, unsaved: { interrupt: false, wake: false, wakePaused: true } })));
    expect(screen.getByText('ORCA could not save the pause, so it lasts only until ORCA quits. After a restart the wake word is no longer paused.')).toBeTruthy();
    expect(screen.getByText('Paused until you resume it or ORCA quits. The microphone is closed.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resume wake word' }));
    expect(voice.calls).toEqual(['pause wake true', 'pause wake false']);
    act(() => voice.change(status({ wake: { ...on, contextPaused: true } })));
    expect(screen.getByText('Paused because context is paused. The microphone is closed.')).toBeTruthy();
    act(() => voice.change(status({ enabled: false, phase: 'off', wake: on })));
    expect(screen.getByText('Voice is off. The microphone is closed.')).toBeTruthy();
    act(() => voice.change(status({ wake: { ...on, model: { ...WAKE_MODEL, state: 'absent' as const, received: 0 } } })));
    expect(screen.getByText('The wake word waits until the keyword model is downloaded. The microphone is closed.')).toBeTruthy();
  });

  it('never says the microphone is closed while it is open, whatever stops the wake word', async () => {
    const on = { on: true, paused: false, contextPaused: false, failed: null, model: { ...WAKE_MODEL, state: 'ready' as const, received: WAKE_MODEL.bytes } };
    const open: Partial<VoiceStatus>[] = [
      { phase: 'speaking', saying: true, microphone: 'interrupt', interrupt: true },
      { phase: 'hearing', microphone: 'utterance' },
      { phase: 'listening', microphone: 'utterance' },
      { phase: 'ready', microphone: 'test' },
    ];
    const waits = [on, { ...on, paused: true }, { ...on, contextPaused: true }, { ...on, model: { ...WAKE_MODEL, state: 'absent' as const, received: 0 } }];
    const voice = await show(status());
    for (const patch of open)
      for (const wake of waits) {
        act(() => voice.change(status({ ...patch, wake })));
        expect(screen.queryByText(/microphone is closed/), JSON.stringify({ patch, wake })).toBeNull();
      }
    act(() => voice.change(status({ phase: 'hearing', microphone: 'utterance', wake: { ...on, paused: true } })));
    expect(screen.getByText('Paused until you resume it. The microphone is open only because she is listening.')).toBeTruthy();
    act(() => voice.change(status({ phase: 'speaking', saying: true, microphone: 'interrupt', interrupt: true, wake: on })));
    expect(screen.getByText('The wake word waits while she is busy, and listens again when she is ready. The microphone is open only so you can interrupt her.')).toBeTruthy();
    act(() => voice.change(status({ microphone: 'test', wake: { ...on, paused: true } })));
    expect(screen.getByText('Paused until you resume it. The microphone is open only for the test.')).toBeTruthy();
  });

  it('says the wake word waits while she answers a typed message', async () => {
    const on = { on: true, paused: false, contextPaused: false, failed: null, model: { ...WAKE_MODEL, state: 'ready' as const, received: WAKE_MODEL.bytes } };
    await show(status({ phase: 'ready', microphone: 'none', wake: on }));
    expect(screen.getByText('The wake word waits while she is busy, and listens again when she is ready. The microphone is closed.')).toBeTruthy();
  });

  it('says both switches are off only while both are', async () => {
    const voice = await show(status());
    expect(screen.getByText(/Both are off\./)).toBeTruthy();
    act(() => voice.change(status({ wake: { ...status().wake, on: true } })));
    expect(screen.queryByText(/Both are off/)).toBeNull();
    act(() => voice.change(status({ interrupt: true })));
    expect(screen.queryByText(/Both are off/)).toBeNull();
  });

  it('says her window is hidden when that is why the wake word is closed', async () => {
    shown.value = false;
    const on = { on: true, paused: false, contextPaused: false, failed: null, model: { ...WAKE_MODEL, state: 'ready' as const, received: WAKE_MODEL.bytes } };
    await show(status({ wake: on, microphone: 'none' }));
    expect(screen.getByText('Her window is hidden. Show her to use the wake word. The microphone is closed.')).toBeTruthy();
    shown.value = true;
  });

  it('says on the Wake word card when it failed and what to do, through unrelated notes, until the failure clears', async () => {
    const on = { on: true, paused: false, contextPaused: false, failed: 'spotter' as const, model: { ...WAKE_MODEL, state: 'ready' as const, received: WAKE_MODEL.bytes } };
    const voice = await show(status({ wake: on, microphone: 'none' }));
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([WAKE_FAILURES.spotter]);
    expect(WAKE_FAILURES.spotter).toMatch(/Turn the wake word off and on, or voice off and on/);
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    act(() => voice.change(status({ wake: on, microphone: 'none', problem: 'not-heard' })));
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([PROBLEM_NOTES['not-heard'], WAKE_FAILURES.spotter]);
    act(() => voice.change(status({ wake: { ...on, failed: 'microphone' }, microphone: 'none' })));
    expect(screen.getByRole('alert').textContent).toMatch(/could not open the microphone for the wake word.*turn the wake word off and on/);
    act(() => voice.change(status({ wake: { ...on, failed: null }, microphone: 'wake-word' })));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByTestId('microphone-open').getAttribute('data-use')).toBe('wake-word');
  });
});

describe('the microphone: device picker and test', () => {
  const devices = [
    { id: 'a', label: 'Fake Audio Input 1' },
    { id: 'b', label: 'Headset' },
  ];

  it('lists the system default and the devices her page saw, and remembers a choice, or the default again', async () => {
    const voice = await show(status({ input: { chosen: null, devices } }));
    const picker = screen.getByRole('combobox', { name: 'Input device' }) as HTMLSelectElement;
    expect([...picker.options].map((o) => o.textContent)).toEqual(['System default', 'Fake Audio Input 1', 'Headset']);
    expect(picker.value).toBe('');
    fireEvent.change(picker, { target: { value: 'b' } });
    fireEvent.change(picker, { target: { value: '' } });
    expect(voice.calls).toEqual(['input b', 'input default']);
  });

  it('shows the remembered device when it is not connected, and says she uses the default meanwhile', async () => {
    await show(status({ input: { chosen: { id: 'gone', label: 'Old headset' }, devices } }));
    const picker = screen.getByRole('combobox', { name: 'Input device' }) as HTMLSelectElement;
    expect(picker.value).toBe('gone');
    expect([...picker.options].map((o) => o.textContent)).toContain('Old headset (not connected)');
    expect(screen.getByText(/uses the system default until it is back, and remembers your choice/)).toBeTruthy();
  });

  it('says the list fills in the first time she opens the microphone, while it is empty', async () => {
    await show(status());
    expect(screen.getByText(/fills in the first time she opens the microphone/)).toBeTruthy();
  });

  it('tests the microphone only when voice is on, she is ready and her window is shown, and says why not', async () => {
    const voice = await show(status());
    const button = () => screen.getByRole('button', { name: 'Test microphone' }) as HTMLButtonElement;
    expect(button().disabled).toBe(false);
    fireEvent.click(button());
    expect(voice.calls).toEqual(['test']);
    act(() => voice.change(status({ enabled: false, phase: 'off' })));
    expect(button().disabled).toBe(true);
    expect(screen.getByText('Turn voice on to test the microphone.')).toBeTruthy();
    act(() => voice.change(status({ phase: 'speaking' })));
    expect(button().disabled).toBe(true);
    expect(screen.getByText('You can test the microphone while she is ready.')).toBeTruthy();
    shown.value = false;
    act(() => voice.change(status()));
    expect(button().disabled).toBe(true);
    expect(screen.getByText(/Show her first/)).toBeTruthy();
    shown.value = true;
  });

  it('shows a level meter while the test runs that moves with the levels main sends, then goes away', async () => {
    const voice = await show(status());
    expect(screen.queryByRole('meter', { name: 'Microphone level' })).toBeNull();
    act(() => voice.change(status({ microphone: 'test' })));
    const meter = () => screen.getByRole('meter', { name: 'Microphone level' }) as HTMLMeterElement;
    expect(meter().value).toBe(0);
    expect((screen.getByRole('button', { name: 'Test microphone' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => voice.level(0.6));
    expect(meter().value).toBeCloseTo(0.6);
    act(() => voice.level(0.1));
    expect(meter().value).toBeCloseTo(0.1);
    act(() => voice.change(status({ microphone: 'none' })));
    expect(screen.queryByRole('meter')).toBeNull();
  });

  it('says what the test keeps, which is nothing', async () => {
    await show(status());
    expect(screen.getByText(/It keeps nothing and sends no sound anywhere/)).toBeTruthy();
  });
});

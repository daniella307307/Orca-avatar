import { describe, expect, it, vi } from 'vitest';
import type { MicrophoneUse, VoiceLink, VoicePhase, VoiceSpeech, VoiceStatus } from '../platform/contract';
import type { Capture } from './capture';
import type { Playback } from './playback';
import { startVoiceSession, type CaptureOptions } from './session';

const status = (phase: VoicePhase, microphone: MicrophoneUse = phase === 'listening' || phase === 'hearing' ? 'utterance' : 'none', device: string | null = null): VoiceStatus => ({
  enabled: phase !== 'off',
  phase,
  problem: null,
  models: [],
  rate: 1,
  saying: false,
  microphone,
  startedBy: null,
  interrupt: false,
  wake: { on: false, paused: false, contextPaused: false, failed: null, model: null },
  unsaved: { interrupt: false, wake: false, wakePaused: false },
  input: { chosen: device === null ? null : { id: device, label: device }, devices: [] },
});
const speech = (utterance: number): VoiceSpeech => ({ utterance, samples: new Float32Array(4), sampleRate: 24_000, last: false });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function rig({ initial = 'ready' as VoicePhase } = {}) {
  let onChange: (s: VoiceStatus) => void = () => undefined;
  let onSpeech: (s: VoiceSpeech) => void = () => undefined;
  const pushed: Float32Array[] = [];
  let resolveStatus: (s: VoiceStatus) => void = () => undefined;
  const link = {
    status: () => new Promise<VoiceStatus>((resolve) => (resolveStatus = resolve)),
    onChange: (l: (s: VoiceStatus) => void) => ((onChange = l), () => void (onChange = () => undefined)),
    onSpeech: (l: (s: VoiceSpeech) => void) => ((onSpeech = l), () => void (onSpeech = () => undefined)),
    pushAudio: (f: Float32Array) => void pushed.push(f),
    microphoneFailed: vi.fn(async () => undefined),
    reportLevel: vi.fn(),
    reportDevices: vi.fn(),
  } as unknown as VoiceLink;

  const captures: { stop: ReturnType<typeof vi.fn>; resolve: (c?: Partial<Capture>) => void; reject: (e: unknown) => void; push: (f: Float32Array) => void; options: CaptureOptions }[] = [];
  const capture = (push: (f: Float32Array) => void, options: CaptureOptions) =>
    new Promise<Capture>((resolve, reject) => {
      const stop = vi.fn();
      captures.push({ stop, resolve: (c) => resolve({ stop, onDefault: options.device === null, ...c }), reject, push, options });
    });
  const playback: Playback = { enqueue: vi.fn(), drop: vi.fn(), analyser: vi.fn() as never };
  const end = startVoiceSession({ link, capture, playback });
  resolveStatus(status(initial));
  return { link, captures, playback, pushed, end, use: (microphone: MicrophoneUse, phase: VoicePhase = 'ready', device: string | null = null) => onChange(status(phase, microphone, device)), change: (p: VoicePhase) => onChange(status(p)), say: (u: number) => onSpeech(speech(u)) };
}

describe('the companion page and the microphone', () => {
  it('opens it when she starts listening, passes frames on, keeps it through hearing, and closes it as she stops', async () => {
    const r = rig();
    await tick();
    expect(r.captures).toHaveLength(0);
    r.change('listening');
    expect(r.captures).toHaveLength(1);
    r.captures[0]!.resolve({ stop: r.captures[0]!.stop });
    await tick();
    const frame = new Float32Array(512);
    r.captures[0]!.push(frame);
    expect(r.pushed).toEqual([frame]);

    r.change('hearing');
    expect(r.captures).toHaveLength(1);
    expect(r.captures[0]!.stop).not.toHaveBeenCalled();
    r.change('transcribing');
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it('does not open it for any other phase, and not twice for one listening session', async () => {
    const r = rig();
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'transcribing', 'speaking', 'failed'] as const) r.change(phase);
    expect(r.captures).toHaveLength(0);
    r.change('listening');
    r.change('listening');
    r.change('hearing');
    expect(r.captures).toHaveLength(1);
  });

  it('closes a microphone that comes up after she has already stopped listening', async () => {
    const r = rig();
    r.change('listening');
    r.change('ready');
    r.captures[0]!.resolve({ stop: r.captures[0]!.stop });
    await tick();
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it('tells main when the microphone cannot be opened, once', async () => {
    const r = rig();
    r.change('listening');
    r.captures[0]!.reject(new DOMException('denied', 'NotAllowedError'));
    await tick();
    expect(r.link.microphoneFailed).toHaveBeenCalledTimes(1);
    r.change('ready');
    r.change('listening');
    r.change('ready');
    r.captures[1]!.reject(new Error('late'));
    await tick();
    expect(r.link.microphoneFailed).toHaveBeenCalledTimes(1);
  });

  it('opens it again for the next utterance', async () => {
    const r = rig();
    r.change('listening');
    r.captures[0]!.resolve({ stop: r.captures[0]!.stop });
    await tick();
    r.change('ready');
    r.change('listening');
    expect(r.captures).toHaveLength(2);
  });

  it('starts from the status it asks for when no event has come, and from the event when one has', async () => {
    const r = rig({ initial: 'listening' });
    await tick();
    expect(r.captures).toHaveLength(1);

    let resolveStatus: (s: VoiceStatus) => void = () => undefined;
    let onChange: (s: VoiceStatus) => void = () => undefined;
    const link = {
      status: () => new Promise<VoiceStatus>((resolve) => (resolveStatus = resolve)),
      onChange: (l: (s: VoiceStatus) => void) => ((onChange = l), () => undefined),
      onSpeech: () => () => undefined,
      pushAudio: () => undefined,
      microphoneFailed: async () => undefined,
    } as unknown as VoiceLink;
    const opened: number[] = [];
    startVoiceSession({ link, capture: async () => (opened.push(1), { stop: () => undefined, onDefault: true }), playback: { enqueue: vi.fn(), drop: vi.fn(), analyser: vi.fn() as never } });
    onChange(status('ready'));
    resolveStatus(status('listening'));
    await tick();
    expect(opened).toEqual([]);
  });
});

describe('the microphone for the wake word, interruption and the test', () => {
  const open = async (r: ReturnType<typeof rig>, at = 0) => {
    r.captures[at]!.resolve({ stop: r.captures[at]!.stop });
    await tick();
  };

  it('opens for the wake word while she is ready, sends its frames on, and closes when the status says none', async () => {
    const r = rig();
    await tick();
    r.use('wake-word');
    expect(r.captures).toHaveLength(1);
    await open(r);
    const frame = new Float32Array(512);
    r.captures[0]!.push(frame);
    expect(r.pushed).toEqual([frame]);
    r.use('none');
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it('stays open, on one capture, when the wake word is heard and she starts listening', async () => {
    const r = rig();
    r.use('wake-word');
    await open(r);
    r.use('utterance', 'listening');
    r.use('utterance', 'hearing');
    expect(r.captures).toHaveLength(1);
    expect(r.captures[0]!.stop).not.toHaveBeenCalled();
  });

  it('opens while she talks when the status says so, and plays her voice meanwhile', async () => {
    const r = rig();
    r.use('interrupt', 'speaking');
    expect(r.captures).toHaveLength(1);
    r.say(1);
    expect(r.playback.enqueue).toHaveBeenCalledTimes(1);
    await open(r);
    r.use('none', 'ready');
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
  });

  it('turns frames into a level about ten times a second during a test, and sends no audio', async () => {
    const r = rig();
    r.use('test');
    await open(r);
    const loud = new Float32Array(512).fill(0.1);
    for (let i = 0; i < 6; i++) r.captures[0]!.push(loud);
    expect(r.pushed).toEqual([]);
    expect(vi.mocked(r.link.reportLevel)).toHaveBeenCalledTimes(2);
    expect(vi.mocked(r.link.reportLevel).mock.calls[0]![0]).toBeCloseTo(0.4, 5);
  });

  it('opens the device the status names, and reopens when it changes without closing for a moment between', async () => {
    const r = rig();
    r.use('wake-word', 'ready', 'mic-a');
    expect(r.captures[0]!.options.device).toBe('mic-a');
    await open(r);
    r.use('wake-word', 'ready', 'mic-a');
    expect(r.captures).toHaveLength(1);
    r.use('wake-word', 'ready', null);
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
    expect(r.captures).toHaveLength(2);
    expect(r.captures[1]!.options.device).toBeNull();
  });

  it('goes on at once on the system default when the chosen device is unplugged, for the same use, and back when it returns', async () => {
    const r = rig();
    r.use('wake-word', 'ready', 'headset');
    await open(r);
    r.captures[0]!.options.devices([{ id: 'headset', label: 'Headset' }, { id: 'built-in', label: 'Built-in' }]);
    r.captures[0]!.options.ended();
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
    expect(r.captures).toHaveLength(2);
    expect(r.captures[1]!.options.device).toBeNull();
    r.captures[1]!.resolve();
    await tick();
    const frame = new Float32Array(512);
    r.captures[1]!.push(frame);
    expect(r.pushed).toEqual([frame]);
    r.captures[1]!.options.devices([{ id: 'built-in', label: 'Built-in' }]);
    expect(r.captures).toHaveLength(2);
    r.captures[1]!.options.devices([{ id: 'built-in', label: 'Built-in' }, { id: 'headset', label: 'Headset' }]);
    expect(r.captures[1]!.stop).toHaveBeenCalledTimes(1);
    expect(r.captures).toHaveLength(3);
    expect(r.captures[2]!.options.device).toBe('headset');
    expect(vi.mocked(r.link.microphoneFailed)).not.toHaveBeenCalled();
  });

  it('does not bounce back to a chosen device that its first list already showed while it fell back', async () => {
    const r = rig();
    r.use('wake-word', 'ready', 'headset');
    r.captures[0]!.resolve({ onDefault: true });
    await tick();
    r.captures[0]!.options.devices([{ id: 'headset', label: 'Headset' }]);
    expect(r.captures).toHaveLength(1);
  });

  it('tells main the microphone failed when the default device ends too, and keeps nothing open', async () => {
    const r = rig();
    r.use('wake-word');
    await open(r);
    r.captures[0]!.options.ended();
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
    expect(r.captures).toHaveLength(1);
    expect(vi.mocked(r.link.microphoneFailed)).toHaveBeenCalledTimes(1);
  });

  it('ignores the end of a capture it has already replaced', async () => {
    const r = rig();
    r.use('wake-word', 'ready', 'headset');
    await open(r);
    r.use('wake-word', 'ready', null);
    r.captures[0]!.options.ended();
    expect(r.captures).toHaveLength(2);
    expect(vi.mocked(r.link.microphoneFailed)).not.toHaveBeenCalled();
  });

  it('hands the devices it saw to main', async () => {
    const r = rig();
    r.use('test');
    r.captures[0]!.options.devices([{ id: 'a', label: 'Fake' }]);
    expect(vi.mocked(r.link.reportDevices)).toHaveBeenCalledWith([{ id: 'a', label: 'Fake' }]);
  });
});

describe('the companion page and her voice', () => {
  it('plays what it is sent while she is speaking, and drops it when the status says anything else', async () => {
    const r = rig();
    r.change('speaking');
    r.say(1);
    r.say(2);
    expect(r.playback.enqueue).toHaveBeenCalledTimes(2);
    vi.mocked(r.playback.drop).mockClear();
    r.change('listening');
    expect(r.playback.drop).toHaveBeenCalled();
    r.say(3);
    expect(r.playback.enqueue).toHaveBeenCalledTimes(2);
  });

  it('plays nothing it is sent while she is not speaking', () => {
    const r = rig();
    r.change('ready');
    r.say(1);
    expect(r.playback.enqueue).not.toHaveBeenCalled();
  });

  it('closes the microphone and drops her voice when it ends', async () => {
    const r = rig();
    r.change('listening');
    r.captures[0]!.resolve({ stop: r.captures[0]!.stop });
    await tick();
    r.end();
    expect(r.captures[0]!.stop).toHaveBeenCalledTimes(1);
    expect(r.playback.drop).toHaveBeenCalled();
  });
});

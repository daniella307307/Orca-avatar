import { describe, expect, it, vi } from 'vitest';
import type { VoiceLink, VoicePhase, VoiceSpeech, VoiceStatus } from '../platform/contract';
import type { Capture } from './capture';
import type { Playback } from './playback';
import { startVoiceSession } from './session';

const status = (phase: VoicePhase): VoiceStatus => ({ enabled: phase !== 'off', phase, problem: null, models: [], rate: 1, saying: false });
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
  } as unknown as VoiceLink;

  const captures: { stop: ReturnType<typeof vi.fn>; resolve: (c: Capture) => void; reject: (e: unknown) => void; push: (f: Float32Array) => void }[] = [];
  const capture = (push: (f: Float32Array) => void) =>
    new Promise<Capture>((resolve, reject) => {
      const stop = vi.fn();
      captures.push({ stop, resolve: () => resolve({ stop }), reject, push });
    });
  const playback: Playback = { enqueue: vi.fn(), drop: vi.fn(), analyser: vi.fn() as never };
  const end = startVoiceSession({ link, capture, playback });
  resolveStatus(status(initial));
  return { link, captures, playback, pushed, end, change: (p: VoicePhase) => onChange(status(p)), say: (u: number) => onSpeech(speech(u)) };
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
    startVoiceSession({ link, capture: async () => (opened.push(1), { stop: () => undefined }), playback: { enqueue: vi.fn(), drop: vi.fn(), analyser: vi.fn() as never } });
    onChange(status('ready'));
    resolveStatus(status('listening'));
    await tick();
    expect(opened).toEqual([]);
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

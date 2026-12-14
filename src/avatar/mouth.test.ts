import { fakeVoice, status } from '../voice/testing';
import { CLOSED } from '../voice/lipsync';
import { lipSyncWhileSaying, mouthSource, setMouthSource } from './mouth';

const lips = { sample: () => ({ ...CLOSED, aa: 0.5 }) };
const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => setMouthSource(null));

describe('where her mouth comes from', () => {
  it('is her voice while main says she is saying a reply, and her pose before and after', async () => {
    const voice = fakeVoice();
    const stop = lipSyncWhileSaying(voice.link, lips);
    await settle();
    expect(mouthSource()).toBeNull();

    voice.change(status({ phase: 'speaking', saying: false }));
    expect(mouthSource()).toBeNull();
    voice.change(status({ phase: 'speaking', saying: true }));
    expect(mouthSource()?.(1 / 60).aa).toBe(0.5);
    voice.change(status({ phase: 'speaking', saying: true }));
    expect(mouthSource()).not.toBeNull();
    voice.change(status({ phase: 'ready' }));
    expect(mouthSource()).toBeNull();
    stop();
  });

  it('is given back when the session ends mid-sentence', async () => {
    const voice = fakeVoice(status({ phase: 'speaking', saying: true }));
    const stop = lipSyncWhileSaying(voice.link, lips);
    await settle();
    expect(mouthSource()).not.toBeNull();
    stop();
    expect(mouthSource()).toBeNull();
    voice.change(status({ phase: 'speaking', saying: true }));
    expect(mouthSource()).toBeNull();
  });
});

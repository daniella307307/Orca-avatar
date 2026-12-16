// @vitest-environment node
import type Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { demoScript } from './scripted';

const script = demoScript(() => Date.UTC(2026, 11, 11, 9));
const ask = (said: string, ...notes: string[]) =>
  script(
    {
      system: [],
      tools: [],
      messages: [
        ...notes.map((content): Anthropic.Beta.BetaMessageParam => ({ role: 'system' as 'user', content })),
        { role: 'user', content: [{ type: 'text', text: said }] },
      ],
    },
    0,
  );
const call = (reply: ReturnType<typeof ask>) => (reply instanceof Error ? null : reply.content.find((b) => b.type === 'tool_use'));

describe('the scripted twin', () => {
  it('sets a mode when told what they are doing', () => {
    expect(call(ask("I'm coding now"))).toMatchObject({ name: 'set_mode', input: { mode: 'coding' } });
    expect(call(ask('I’m relaxing now'))).toMatchObject({ name: 'set_mode', input: { mode: 'relaxing' } });
  });

  it('tries a piece on, or wears a saved outfit, by the name she is given', () => {
    expect(call(ask('Try on Mini handbag'))).toMatchObject({ name: 'try_item', input: { item: 'Mini handbag' } });
    expect(call(ask('wear my Picnic outfit.'))).toMatchObject({ name: 'wear_saved_outfit', input: { outfit: 'Picnic' } });
  });

  it('remembers a fact or a mood on request', () => {
    expect(call(ask('Remember that I like oat milk.'))).toMatchObject({ name: 'remember', input: { text: 'I like oat milk', kind: 'fact' } });
    expect(call(ask('remember mood: sounded tired'))).toMatchObject({ name: 'remember', input: { text: 'Sounded tired', kind: 'mood' } });
  });

  it('forgets the memory its notes list, by the id in the note', () => {
    const note = 'Local time: now.\nSaved memories:\n7: Likes oat milk [preference]\n9: Has a cat [fact]';
    expect(call(ask('forget the dog', note))).toBeFalsy();
    expect(call(ask('forget cat', note))).toMatchObject({ name: 'forget', input: { id: 9 } });
  });
});

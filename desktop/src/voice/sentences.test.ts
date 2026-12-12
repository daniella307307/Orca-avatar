// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseToWorker } from './protocol';
import { advance, FIRST_SENTENCE_MAX, FRESH, nextRound, speakable, type Cursor } from './sentences';
import { cleanTranscript } from './transcript';

describe('what a voice may read', () => {
  it.each([
    ['**Good** news, _really_ good.', 'Good news, really good.'],
    ['Try the [Inbox page](https://example.com/inbox) now.', 'Try the Inbox page now.'],
    ['See https://example.com/a?b=1 for more', 'See for more'],
    ['Set `add_reminder` for nine', 'Set add_reminder for nine'],
    ['## A heading', 'A heading'],
    ['> a quote', 'a quote'],
    ['- first item', 'first item'],
    ['2. second item', 'second item'],
    ['I love it 😀🎉 so much', 'I love it so much'],
    ['Family 👨‍👩‍👧 time ❤️', 'Family time'],
    ['Press 1️⃣ now', 'Press 1 now'],
    ['a | b | c', 'a b c'],
    ['my_snake_case stays', 'my_snake_case stays'],
    ['Unclosed **bold and more', 'Unclosed bold and more'],
    ['<b>tagged</b> text', 'tagged text'],
  ])('%j becomes %j', (raw, said) => {
    expect(speakable(raw)).toBe(said);
  });

  it('says nothing for a code block, or for text with nothing to say', () => {
    expect(speakable('```ts\nconst a = 1;\n```')).toBe('');
    expect(speakable('```ts\nunfinished')).toBe('');
    expect(speakable('😀😀')).toBe('');
    expect(speakable('---')).toBe('');
    expect(speakable('   ')).toBe('');
  });
});

function stream(reply: string, step: number, from: Cursor = FRESH) {
  const said: { sentence: string; after: number }[] = [];
  let cursor = from;
  for (let n = step; n < reply.length + step; n += step) {
    const text = reply.slice(0, Math.min(n, reply.length));
    const done = n >= reply.length;
    const next = advance(text, cursor, { final: done });
    for (const sentence of next.sentences) said.push({ sentence, after: text.length });
    cursor = next.cursor;
  }
  return { said, cursor };
}

describe('splitting a reply into sentences as it streams', () => {
  const reply = 'Sure, I can do that. It is Dr. Smith’s plan, version 3.5! Are you ready? Great.';
  const whole = ['Sure, I can do that.', 'It is Dr. Smith’s plan, version 3.5!', 'Are you ready?', 'Great.'];

  it('splits at . ! ? but not inside Dr., a version number or a list marker', () => {
    expect(stream(reply, reply.length).said.map((s) => s.sentence)).toEqual(whole);
    expect(advance('1. First thing. 2. Second thing. ', FRESH).sentences).toEqual(['First thing.', 'Second thing.']);
    expect(advance('Use e.g. a pen. Then go. ', FRESH).sentences).toEqual(['Use e.g. a pen.', 'Then go.']);
    expect(advance('J. K. Rowling wrote it. ', FRESH).sentences).toEqual(['J. K. Rowling wrote it.']);
  });

  it('ends a sentence at a plain "No."', () => {
    expect(advance('No. That is wrong.', FRESH, { final: true }).sentences).toEqual(['No.', 'That is wrong.']);
  });

  it.each([1, 2, 3, 7, 19])('says the same sentences, once each, however the text arrives (%i characters at a time)', (step) => {
    expect(stream(reply, step).said.map((s) => s.sentence)).toEqual(whole);
  });

  it('speaks a sentence as soon as the character after its stop arrives, not at the end of the reply', () => {
    const { said } = stream(reply, 1);
    expect(said[0]).toEqual({ sentence: 'Sure, I can do that.', after: 'Sure, I can do that. '.length });
    expect(said[0]!.after).toBeLessThan(reply.length / 2);
  });

  it('holds a trailing full stop until it is clear it is not part of a number', () => {
    expect(advance('The answer is 3.', FRESH).sentences).toEqual([]);
    expect(advance('The answer is 3.5 today. ', FRESH).sentences).toEqual(['The answer is 3.5 today.']);
  });

  it('speaks the unfinished rest once the reply is final, and nothing before', () => {
    expect(advance('Hello there. And one more', FRESH).sentences).toEqual(['Hello there.']);
    const end = advance('Hello there. And one more', FRESH, { final: true });
    expect(end.sentences).toEqual(['Hello there.', 'And one more']);
    expect(advance('Hello there. And one more', end.cursor, { final: true }).sentences).toEqual([]);
  });

  it('treats a line break as the end of a sentence, so list lines are separate phrases', () => {
    expect(advance('Here is a list\n- apples\n- pears\n', FRESH).sentences).toEqual(['Here is a list', 'apples', 'pears']);
  });

  it('keeps a code block silent, and waits for an unfinished one', () => {
    expect(advance('Try this.\n```js\nlet a = 1.\n```\nDone. ', FRESH).sentences).toEqual(['Try this.', 'Done.']);
    expect(advance('Try this.\n```js\nlet a = 1. ', FRESH).sentences).toEqual(['Try this.']);
  });

  it('drops a sentence with nothing to say, such as only an emoji, without losing its place', () => {
    const next = advance('Hi! 🎉 Bye. ', FRESH);
    expect(next.sentences).toEqual(['Hi!', 'Bye.']);
  });

  it('starts each round of a tool-using reply from empty text, and is not the first sentence again', () => {
    const first = advance('On it. ', FRESH, { final: true });
    expect(first.sentences).toEqual(['On it.']);
    const round = nextRound(first.cursor);
    expect(round).toEqual({ consumed: '', started: true });
    expect(advance('Done. It is set. ', round).sentences).toEqual(['Done.', 'It is set.']);
  });
});

describe('a first sentence that is too long', () => {
  const long = 'Well, there are a great many things worth knowing about the way tides work around the coast, starting with the moon pulling on the sea, then the sun adding its own smaller pull, and then the shape of every bay changing what you see from the shore.';

  it('is cut at a comma so her first audio is quick, before the sentence is even finished', () => {
    expect(long.length).toBeGreaterThan(FIRST_SENTENCE_MAX);
    const early = advance(long.slice(0, FIRST_SENTENCE_MAX + 5), FRESH);
    expect(early.sentences).toHaveLength(1);
    expect(early.sentences[0]!.length).toBeLessThanOrEqual(FIRST_SENTENCE_MAX);
    expect(early.sentences[0]!.endsWith(',')).toBe(true);
    const all = stream(long, 5).said.map((s) => s.sentence).join(' ');
    expect(all).toBe(long);
  });

  it('is left whole when it has no comma to cut at', () => {
    const plain = `${'word '.repeat(50).trim()}.`;
    expect(advance(plain + ' ', FRESH).sentences).toEqual([plain]);
  });

  it('is cut only for the first sentence of a reply, never a later one', () => {
    const later = advance(long + ' ', { consumed: '', started: true });
    expect(later.sentences).toEqual([long]);
  });
});

describe('a sentence too long for the speech process', () => {
  it('is said in pieces the process accepts, cut between words, with nothing lost', () => {
    const text = `${Array.from({ length: 1_500 }, (_, i) => `word${i}`).join(' ')}.`;
    const { sentences } = advance(text, FRESH, { final: true });
    expect(sentences.length).toBeGreaterThan(1);
    for (const [utterance, sentence] of sentences.entries()) expect(() => parseToWorker({ type: 'speak', utterance, text: sentence, speed: 1 })).not.toThrow();
    expect(sentences.join(' ')).toBe(text);
  });
});

describe('text that changed after it was spoken', () => {
  it('speaks nothing until the text carries on past what was said, then only the new part', () => {
    const first = advance('The weather is nice today. It will', FRESH);
    expect(first.sentences).toEqual(['The weather is nice today.']);

    const retried = advance('Today looks sunny. It will', first.cursor);
    expect(retried).toEqual({ sentences: [], cursor: first.cursor });
    expect(advance('Today looks sunny. It will be warm. ', first.cursor).sentences).toEqual([]);

    const resumed = advance('The weather is nice today. It will be warm. ', first.cursor);
    expect(resumed.sentences).toEqual(['It will be warm.']);
  });

  it('says nothing new for text that shrinks back to what was spoken', () => {
    const first = advance('One. Two. ', FRESH);
    expect(advance('One. ', first.cursor).sentences).toEqual([]);
    expect(advance('', first.cursor).sentences).toEqual([]);
  });
});

describe('what she heard', () => {
  it.each([
    ['What should I wear today?', 'What should I wear today?'],
    ['  remind me   to stretch \n', 'remind me to stretch'],
    ['[BLANK_AUDIO] set a timer', 'set a timer'],
    ['(music) hello', 'hello'],
    ['*coughs* hello there', 'hello there'],
  ])('keeps the words of %j', (raw, text) => {
    expect(cleanTranscript(raw)).toBe(text);
  });

  it.each(['', '   ', '[BLANK_AUDIO]', '(silence)', '♪♪', '...', 'uh', 'Um.', 'hmm, hmm', 'Mm-hm', '[Music] (applause)'])('is not a message: %j', (raw) => {
    expect(cleanTranscript(raw)).toBeNull();
  });

  it('keeps a real "oh" and numbers', () => {
    expect(cleanTranscript('Oh!')).toBe('Oh!');
    expect(cleanTranscript('42')).toBe('42');
  });
});

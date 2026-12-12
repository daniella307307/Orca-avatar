// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Dream } from '../../../src/modules/dreams/model';
import { pickDream, readDreams, writeDreams } from './dreams';

const dream = (id: string, text: string, done = false): Dream => ({ id, text, done, createdAt: 1 });

describe('the persisted value', () => {
  it('keeps the envelope and every other field when the list is replaced', () => {
    const stored = JSON.stringify({ state: { dreams: [], filter: 'open' }, version: 3 });
    const next = JSON.parse(writeDreams(stored, [dream('a', 'Swim in the sea')]));
    expect(next).toEqual({ state: { dreams: [dream('a', 'Swim in the sea')], filter: 'open' }, version: 3 });
  });

  it('reads a missing or damaged value as no dreams, and writes a valid one over it', () => {
    expect(readDreams(null)).toEqual([]);
    expect(readDreams('{not json')).toEqual([]);
    expect(JSON.parse(writeDreams('{not json', [dream('a', 'Swim')]))).toEqual({ state: { dreams: [dream('a', 'Swim')] }, version: 0 });
  });
});

describe('picking the dream a phrase names', () => {
  const dreams = [dream('a', 'Run a marathon'), dream('b', 'Visit Kyoto'), dream('c', 'Visit Lisbon'), dream('d', 'Learn to juggle', true)];

  it('prefers an exact match, ignoring case and spacing', () => {
    expect(pickDream(dreams, '  visit   KYOTO ')).toEqual({ ok: true, dream: dreams[1] });
  });

  it('takes the only dream whose words include the phrase', () => {
    expect(pickDream(dreams, 'marathon')).toMatchObject({ ok: true, dream: { id: 'a' } });
    expect(pickDream(dreams, 'a Marathon')).toMatchObject({ ok: true, dream: { id: 'a' } });
    expect(pickDream([dream('g', 'Start a garden!')], 'garden')).toMatchObject({ ok: true, dream: { id: 'g' } });
  });

  it('never picks a short dream out of a longer phrase, or a word out of a longer word', () => {
    const goAndPiano = [dream('go', 'Go'), dream('p', 'Learn piano')];
    expect(pickDream(goAndPiano, 'Go to Japan')).toEqual({ ok: false, error: 'not-found', open: 2 });
    expect(pickDream(dreams, 'I finally did it: run a marathon!')).toMatchObject({ ok: false, error: 'not-found' });
    expect(pickDream([dream('g', 'Start a garden')], 'art')).toMatchObject({ ok: false, error: 'not-found' });
  });

  it('says why it cannot choose', () => {
    expect(pickDream(dreams, 'visit')).toEqual({ ok: false, error: 'ambiguous', candidates: ['Visit Kyoto', 'Visit Lisbon'] });
    expect(pickDream(dreams, 'learn to juggle')).toEqual({ ok: false, error: 'already-done', candidates: ['Learn to juggle'] });
    // No match names no dream: only how many are open, so she asks which one they meant.
    expect(pickDream(dreams, 'Climb Kilimanjaro')).toEqual({ ok: false, error: 'not-found', open: 3 });
    expect(pickDream(dreams, '   ')).toMatchObject({ ok: false, error: 'not-found' });
  });
});

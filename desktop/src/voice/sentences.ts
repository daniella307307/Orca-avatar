import { TEXT_MAX } from './protocol';

export const FIRST_SENTENCE_MAX = 180;
const FIRST_CUT_MIN = 24;

export function speakable(text: string): string {
  const spoken = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<https?:[^>]*>/g, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/\b(?:https?:\/\/|www\.)\S+/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>+\s?/gm, '')
    .replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+/gm, '')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![A-Za-z0-9_])_(?=\S)(.+?)(?<=\S)_(?![A-Za-z0-9_])/g, '$1')
    .replace(/\*+/g, '')
    .replace(/~~/g, '')
    .replace(/(?<![A-Za-z0-9])_+|_+(?![A-Za-z0-9])/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|[‍️⃣]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(spoken) ? spoken : '';
}

export interface Cursor {
  readonly consumed: string;
  readonly started: boolean;
}

export const FRESH: Cursor = { consumed: '', started: false };

export const nextRound = (cursor: Cursor): Cursor => ({ consumed: '', started: cursor.started });

export interface Advance {
  /** What to say now, in order. Each is already `speakable`. */
  readonly sentences: readonly string[];
  readonly cursor: Cursor;
}

const LIST_MARKER = /^(?:\d{1,3}|[A-Za-z])[.)]$/;
const LONE_INITIAL = /(?:^|\s)[A-Za-z]\.$/;
const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'e.g', 'i.e', 'approx']);

function sentenceEnd(rest: string): number | null {
  const lead = rest.length - rest.trimStart().length;
  if (rest.startsWith('```', lead)) {
    const close = rest.indexOf('```', lead + 3);
    return close === -1 ? null : close + 3 + (/^[ \t]*\n?/.exec(rest.slice(close + 3))?.[0].length ?? 0);
  }
  const mark = /[.!?…]+["'”’)\]]*(?=\s)|\n+/g;
  mark.lastIndex = lead;
  for (let hit = mark.exec(rest); hit; hit = mark.exec(rest)) {
    const end = hit.index + hit[0].length;
    if (hit[0].startsWith('\n')) return end;
    const sentence = rest.slice(lead, hit.index + 1);
    if (LIST_MARKER.test(sentence.trim()) || LONE_INITIAL.test(sentence)) continue;
    const word = /([A-Za-z][A-Za-z.]*)\.$/.exec(sentence)?.[1]?.toLowerCase();
    if (hit[0] === '.' && word && ABBREVIATIONS.has(word)) continue;
    return end + (/^[ \t]*/.exec(rest.slice(end))?.[0].length ?? 0);
  }
  return null;
}

function firstCut(rest: string): number | null {
  let cut: number | null = null;
  for (const comma of rest.slice(0, FIRST_SENTENCE_MAX + 1).matchAll(/,\s+/g)) {
    if (comma.index >= FIRST_CUT_MIN) cut = comma.index + comma[0].length;
  }
  return cut;
}

function cutBetweenWords(sentence: string, max: number): string[] {
  const said: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const space = rest.lastIndexOf(' ', max);
    const cut = space > 0 ? space : max;
    said.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  return [...said, rest];
}

/**
 * The sentences that became complete since `cursor`, given the reply so far. With `final` (the turn
 * settled or a tool call ended the round) the unfinished rest is spoken too.
 *
 * If the text no longer begins with what was already spoken (a retried request changed it), nothing is
 * spoken until the text carries on past what was said: speech that has gone out cannot be taken back, and
 * saying the new text from its start would repeat her.
 */
export function advance(text: string, cursor: Cursor, { final = false }: { final?: boolean } = {}): Advance {
  if (!text.startsWith(cursor.consumed)) return { sentences: [], cursor };
  const sentences: string[] = [];
  let taken = cursor.consumed.length;
  let started = cursor.started;
  for (;;) {
    const rest = text.slice(taken);
    if (!rest.trim()) break;
    let end = sentenceEnd(rest);
    if (!started && (end === null ? rest.length : end) > FIRST_SENTENCE_MAX) end = firstCut(rest) ?? end;
    if (end === null) {
      if (!final) break;
      end = rest.length;
    }
    const sentence = speakable(rest.slice(0, end));
    if (sentence) {
      sentences.push(...cutBetweenWords(sentence, TEXT_MAX));
      started = true;
    }
    taken += end;
  }
  return { sentences, cursor: { consumed: text.slice(0, taken), started } };
}

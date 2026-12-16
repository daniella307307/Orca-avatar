export const MEMORY_KINDS = ['fact', 'preference', 'mood'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const isMemoryKind = (v: unknown): v is MemoryKind => MEMORY_KINDS.includes(v as MemoryKind);

export const MEMORY_KIND_LABELS: Readonly<Record<MemoryKind, string>> = { fact: 'Facts', preference: 'Preferences', mood: 'Moods she guessed' };

export const MEMORY_TEXT_MAX = 200;
export const MEMORY_LIMIT = 200;

export interface Memory {
  readonly id: number;
  readonly text: string;
  readonly kind: MemoryKind;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export type MemoryError = 'empty' | 'too-long' | 'health' | 'secret' | 'full' | 'paused' | 'guessing-off' | 'not-found';

/** A backstop for the persona's rule, wide on purpose: a refused memory costs one sentence, a kept diagnosis costs trust. */
const HEALTH =
  /\b(?:diagnos\w*|antidepress\w*|prescri\w*|medicat\w*|symptom\w*|disorders?|syndromes?|therap(?:y|ies|ist|ists)|psychiatr\w*|cancer|diabet\w*|hiv|pregnan\w*|chemo\w*|dementia|schizophren\w*|bipolar|adhd|autis\w*|anorexi\w*|bulimi\w*|depress\w*|anxiety|panic attacks?|suicid\w*|self[- ]harm|illness(?:es)?|diseases?|insulin|migraines?|asthma|allerg\w*|blood pressure|health conditions?|my doctor|medical (?:history|condition|record)s?)\b/i;

const SECRET = new RegExp(
  [
    String.raw`\b(?:passwords?|passcodes?|passphrases?|pin(?: code| number)?|secrets?|api[ _-]?keys?|access keys?|tokens?|credentials?|private keys?|recovery (?:codes?|phrases?)|seed phrases?|cvv|otp|2fa codes?)\b`,
    String.raw`-----BEGIN`,
    String.raw`\bssh-(?:rsa|ed25519)\b`,
    String.raw`\b(?:sk|pk|ghp|gho|xox[bp])[-_][A-Za-z0-9_-]{8,}`,
    String.raw`\bAKIA[0-9A-Z]{16}\b`,
    String.raw`\b(?:\d[ -]?){13,19}\b`,
    String.raw`\b\d{3}-\d{2}-\d{4}\b`,
    String.raw`[A-Za-z0-9+/_=-]{32,}`,
  ].join('|'),
  'i',
);

export type TextCheck = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly error: 'empty' | 'too-long' | 'health' | 'secret' };

/** One line, because each memory is one line of a context note. */
export function checkMemoryText(raw: string): TextCheck {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text === '') return { ok: false, error: 'empty' };
  if (text.length > MEMORY_TEXT_MAX) return { ok: false, error: 'too-long' };
  if (SECRET.test(text)) return { ok: false, error: 'secret' };
  if (HEALTH.test(text)) return { ok: false, error: 'health' };
  return { ok: true, text };
}

export const MEMORY_PROBLEMS: Readonly<Record<MemoryError, string>> = {
  empty: 'A memory cannot be empty.',
  'too-long': `A memory can be at most ${MEMORY_TEXT_MAX} characters.`,
  health: 'ORCA keeps no health or clinical details, so this was not saved.',
  secret: 'ORCA keeps no passwords, keys or other secrets, so this was not saved.',
  full: `${MEMORY_LIMIT} memories are saved already, which is the most she keeps. Delete some on the Memory page first.`,
  paused: 'Memory is paused, so nothing is saved or used until it is resumed.',
  'guessing-off': 'Guessing moods is turned off, so a mood is not saved.',
  'not-found': 'That memory no longer exists.',
};

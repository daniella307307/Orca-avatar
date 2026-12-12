const FILLER = /^(?:(?:u+h+|u+m+|h+m+|m{2,}|e+r+m?)[\s.,!?…-]*)+$/i;

/**
 * What the person said, ready to send as a chat message, or null when there is nothing in it: silence, an
 * annotation such as `[BLANK_AUDIO]` or `(music)`, a note symbol, or only "uh" and "hmm".
 */
export function cleanTranscript(raw: string): string | null {
  const text = raw
    .replace(/\[[^\]]*\]|\([^)]*\)|<[^>]*>|\*[^*]*\*/g, ' ')
    .replace(/[♪♫]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(text) || FILLER.test(text)) return null;
  return text;
}

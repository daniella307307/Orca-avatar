const normal = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase();

const words = (text: string) => text.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** True when `part`'s words appear in `whole`'s words, together and in order. */
const hasWords = (whole: readonly string[], part: readonly string[]) => part.length > 0 && whole.some((_, i) => part.every((word, j) => whole[i + j] === word));

export const sameName = (name: string, query: string) => normal(name) === normal(query);

export type NameMatch<T> =
  | { readonly kind: 'one'; readonly value: T; /** The whole name matched, not only some of its words. */ readonly exact: boolean }
  | { readonly kind: 'several'; readonly values: readonly T[] }
  | { readonly kind: 'none' };

/**
 * The one entry of `pool` that `query` names: an exact match (ignoring case and spacing), or else the only
 * entry whose words include the query's words. An entry is never picked out of a longer query ("Go" is
 * not "Go to Japan"), nor a word out of a longer word. Several partial matches are all returned.
 */
export function matchName<T>(pool: readonly T[], query: string, nameOf: (entry: T) => string): NameMatch<T> {
  const exact = pool.find((entry) => sameName(nameOf(entry), query));
  if (exact) return { kind: 'one', value: exact, exact: true };
  const asked = words(query);
  const partial = pool.filter((entry) => hasWords(words(nameOf(entry)), asked));
  if (partial.length === 1) return { kind: 'one', value: partial[0]!, exact: false };
  return partial.length > 1 ? { kind: 'several', values: partial } : { kind: 'none' };
}

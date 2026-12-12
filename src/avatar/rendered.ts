/**
 * What is on screen, without reading pixels: the document element carries one
 * comma-separated id list per live avatar rig. Kept outside the three.js chunk so
 * a page can wait for her before three.js has even loaded.
 */
const live = new Map<object, readonly string[]>();
let waiting: (() => void)[] = [];

export function publishRendered(owner: object, ids: readonly string[] | null): void {
  if (ids) live.set(owner, ids);
  else live.delete(owner);
  document.documentElement.dataset.wardrobeItems = [...live.values()].map((l) => l.join(',')).join('|');
  if (ids) {
    const ready = waiting;
    waiting = [];
    ready.forEach((run) => run());
  }
}

/** Runs `listener` once an avatar is on screen: now if one already is, else on the first render. */
export function onceRendered(listener: () => void): void {
  if (live.size > 0) listener();
  else waiting.push(listener);
}

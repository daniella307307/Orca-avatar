import type { ChatEvent, ChatLink } from '../../platform/contract';
import { EMPTY_CHAT, fromSnapshot, reduceChat, type ChatState } from './model';

/**
 * Calls `apply` with the chat as main tells it: a snapshot, then every later event. Events that arrive before
 * the snapshot wait for it, and those it already holds are skipped, so the order they arrive in does not matter.
 * Returns what ends it.
 */
export function followChat(link: ChatLink, apply: (state: ChatState) => void): () => void {
  let live = true;
  let early: ChatEvent[] | null = [];
  let state = EMPTY_CHAT;
  const off = link.onEvent((event) => {
    if (early) early.push(event);
    else apply((state = reduceChat(state, event)));
  });
  void link
    .view()
    .then(fromSnapshot, () => EMPTY_CHAT)
    .then((start) => {
      if (live && early) apply((state = early.reduce(reduceChat, start)));
      early = null;
    });
  return () => {
    live = false;
    off();
  };
}

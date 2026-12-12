import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { platform } from '../platform';
import { jsonStorage, shareStore } from '../platform/storage';
import type { ActivityBus } from './bus';
import { clearLog, foldActivity, initialHistory, type HistoryState, type ModuleSpan } from './historyLog';
import type { ModuleNames } from './labels';

/** In a browser this tab folds history itself; on desktop main folds every window's records and this store follows it. */
export const useActivityHistory = shareStore(
  create<HistoryState>()(persist(() => initialHistory, { name: 'orca.activity.v1', storage: jsonStorage })),
);

/** A browser tab is the only window that feeds its history. */
const TAB = 'tab';

/** The span currently being measured. Module-level so clearing history can restart it. */
let span: ModuleSpan | null = null;

export function clearActivityHistory(now = Date.now()) {
  if (platform.kind === 'desktop') return platform.desktop.activity.clearHistory();
  const log = clearLog({ history: useActivityHistory.getState(), span }, now);
  span = log.span;
  useActivityHistory.setState(log.history);
}

/** Subscribes history to a bus. */
export function connectHistory(bus: ActivityBus, modules: ModuleNames): () => void {
  span = null;
  const unsubscribe = bus.subscribe((record) => {
    useActivityHistory.setState((history) => {
      const log = foldActivity({ history, span }, record, modules, TAB);
      span = log.span;
      return log.history;
    });
  });
  return () => {
    unsubscribe();
    span = null;
  };
}

import { create } from 'zustand';
import type { ActivityBus } from '../../activity/bus';
import { currentState, initialMachine, step, type EndedPerformance, type MachineInput, type MachineState } from './machine';
import type { AvatarState, ConversationMode } from './states';

export interface AvatarSnapshot {
  readonly state: AvatarState;
  /** Changes on every new performance, so renderers can restart a clip of the same state. */
  readonly token: number;
  readonly since: number;
  readonly machine: MachineState;
}

const snapshot = (machine: MachineState, prev: AvatarSnapshot | null, at: number): AvatarSnapshot => {
  const state = currentState(machine);
  const token = machine.performing?.token ?? 0;
  if (prev && prev.state === state && prev.token === token) return { ...prev, machine };
  return { state, token, since: at, machine };
};

/** Read-only store renderers subscribe to with selectors. */
export const useAvatarEngine = create<AvatarSnapshot>(() => snapshot(initialMachine, null, Date.now()));

type CompletionListener = (ended: EndedPerformance) => void;
const completionListeners = new Set<CompletionListener>();

/** Called when a one-shot performance finishes or is interrupted. */
export function onPerformanceEnd(listener: CompletionListener): () => void {
  completionListeners.add(listener);
  return () => completionListeners.delete(listener);
}

export function dispatchAvatar(input: MachineInput): void {
  const prev = useAvatarEngine.getState();
  const machine = step(prev.machine, input);
  if (machine === prev.machine) return;
  const at = input.type === 'activity' ? input.record.at : input.at;
  useAvatarEngine.setState(snapshot(machine, prev, at), true);
  if (machine.ended) completionListeners.forEach((l) => l(machine.ended!));
}

/** How voice and chat put her into a conversation. Not activity: it never reaches the bus, main or history. */
export const setConversationMode = (mode: ConversationMode | null) => dispatchAvatar({ type: 'conversation', mode, at: Date.now() });

/** Renderers with real clips call this when a clip ends, instead of waiting for the timer. */
export const reportClipFinished = (token: number) => dispatchAvatar({ type: 'finished', token, at: Date.now() });

/**
 * Connects the engine to an activity bus and drives time. One tick per second
 * handles sustained-state timeouts; an exact timer ends each performance.
 */
export function connectAvatarEngine(bus: Pick<ActivityBus, 'subscribe'>): () => void {
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleFinish = () => {
    clearTimeout(finishTimer);
    const performing = useAvatarEngine.getState().machine.performing;
    if (performing) finishTimer = setTimeout(() => dispatchAvatar({ type: 'tick', at: Date.now() }), performing.until - Date.now() + 5);
  };
  const unsubBus = bus.subscribe((record) => dispatchAvatar({ type: 'activity', record }));
  const unsubStore = useAvatarEngine.subscribe((s, p) => {
    if (s.token !== p.token) scheduleFinish();
  });
  const interval = setInterval(() => dispatchAvatar({ type: 'tick', at: Date.now() }), 1000);
  return () => {
    unsubBus();
    unsubStore();
    clearInterval(interval);
    clearTimeout(finishTimer);
  };
}

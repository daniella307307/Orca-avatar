import { create } from 'zustand';
import { RUNWAY } from './layout';
import { planShow, showAt, type ShowPhase, type ShowPlan, type ShowSnapshot } from './runway';

interface ShowStore {
  /** Bumped by every `start`; the sampler begins a fresh show when it changes. */
  runId: number;
  phase: ShowPhase;
  /** Bumped once per show, at the turn, when she should change into the next look. */
  lookCue: number;
  /** The collection whose outfits the show cycles through. Null means every saved outfit. */
  lookCollection: string | null;
  start: () => void;
  report: (phase: ShowPhase) => void;
  cueLook: () => void;
  setLookCollection: (id: string | null) => void;
}

const BUSY: readonly ShowPhase[] = ['walkingOut', 'posing', 'turning', 'walkingBack'];
export const isShowRunning = (phase: ShowPhase) => BUSY.includes(phase);

/** The show's public state. Idle and done both mean "ready for another". */
export const useRunwayShow = create<ShowStore>((set, get) => ({
  runId: 0,
  phase: 'idle',
  lookCue: 0,
  lookCollection: null,
  start: () => {
    if (isShowRunning(get().phase)) return;
    set((s) => ({ runId: s.runId + 1, phase: 'walkingOut' }));
  },
  report: (phase) => {
    if (get().phase !== phase) set({ phase });
  },
  cueLook: () => set((s) => ({ lookCue: s.lookCue + 1 })),
  setLookCollection: (lookCollection) => set({ lookCollection }),
}));

/**
 * Turns the show store plus the render clock into where she is right now.
 * Sampling is pure in the clock, so any number of views can ask in one frame.
 */
export interface ShowSampler {
  /** The current snapshot, or null when no show is running. */
  sample: (now: number, reducedMotion: boolean) => ShowSnapshot | null;
  /** Where the follow camera should aim. Null when she is not on a show. */
  anchor: () => { x: number; z: number } | null;
}

export function createShowSampler(): ShowSampler {
  let seen = useRunwayShow.getState().runId;
  let startedAt = 0;
  let plan: ShowPlan | null = null;
  let current: ShowSnapshot | null = null;
  let cued = false;

  return {
    sample(now, reducedMotion) {
      const { runId, report } = useRunwayShow.getState();
      if (runId !== seen) {
        seen = runId;
        startedAt = now;
        plan = planShow(RUNWAY.path, { reducedMotion });
        cued = false;
      }
      if (!plan) return null;
      const snap = showAt(plan, now - startedAt);
      if (snap.phase === 'done') {
        plan = null;
        current = null;
        report('done');
        return null;
      }
      current = snap;
      if (snap.nextLook && !cued) {
        cued = true;
        useRunwayShow.getState().cueLook();
      }
      report(snap.phase === 'idle' ? 'walkingOut' : snap.phase);
      return snap;
    },
    anchor: () => (current ? { x: current.x, z: current.z } : null),
  };
}

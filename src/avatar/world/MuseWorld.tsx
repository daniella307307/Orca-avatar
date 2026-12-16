import { useMemo, useState } from 'react';
import type { ModuleNames } from '../../activity/labels';
import { useMusePreferences } from '../customization/preferences';
import { useAvatarEngine } from '../engine/controller';
import { STATE_LABELS } from '../engine/states';
import { MuseSurface } from '../MuseSurface';
import { useMode } from '../../context/hooks';
import { MODE_LABELS } from '../../context/model';
import { platform } from '../../platform';
import { useSaid } from '../useSaid';
import { hasWebGL, usePrefersReducedMotion } from '../three/capabilities';
import { MuseView } from '../three/Stage';
import { ActivityPanel } from './ActivityPanel';
import { ChatTab } from './ChatTab';
import { CameraDirector } from './CameraDirector';
import { useCameraDirector } from './camera';
import { useCompare } from './compare';
import { CompareStage } from './CompareStage';
import { LookCue } from './LookCue';
import { MilestonesPanel } from './MilestonesPanel';
import s from './MuseWorld.module.css';
import { CameraBar } from './StageControls';
import { WardrobePanel } from './Wardrobe';
import { ENVIRONMENT_SCENES } from './environments';
import { WorldScene } from './WorldScene';
import { createShowSampler, useRunwayShow } from './runwayShow';

type Tab = 'wardrobe' | 'activity' | 'milestones' | 'chat';
const TABS: { id: Tab; label: string }[] = [
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'activity', label: 'Activity' },
  { id: 'milestones', label: 'Milestones' },
];
const CHAT_TAB: { id: Tab; label: string } = { id: 'chat', label: 'Chat' };

/** The dedicated Muse environment. Lazy-loaded as its own route chunk. */
export default function MuseWorld({ modules, twinName = 'Muse' }: { modules: ModuleNames; twinName?: string }) {
  const [tab, setTab] = useState<Tab>('wardrobe');
  const environment = useMusePreferences((p) => p.look.environment);
  const state = useAvatarEngine((e) => e.state);
  const reducedMotion = usePrefersReducedMotion();
  const nudge = useCameraDirector((c) => c.nudge);
  const desktop = platform.kind === 'desktop' ? platform.desktop : null;
  const tabs = desktop ? [...TABS, CHAT_TAB] : TABS;
  const webgl = hasWebGL();
  const { mode } = useMode();
  const said = useSaid();
  const showPhase = useRunwayShow((r) => r.phase);
  const compare = useCompare((c) => c.sides);
  const sampler = useMemo(createShowSampler, []);
  // Arrow keys and +/- steer the camera when the stage itself has focus.
  const onStageKey = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const steps: Record<string, [Parameters<typeof nudge>[0], number]> = { ArrowLeft: ['rotate', -15], ArrowRight: ['rotate', 15], '+': ['zoom', 0.6], '=': ['zoom', 0.6], '-': ['zoom', -0.6] };
    const step = steps[e.key];
    if (!step) return;
    e.preventDefault();
    nudge(...step);
  };

  return (
    <div className={s.world}>
      <header className={s.head}>
        <div>
          <h1 className={s.title}>
            {twinName}
            <em>’s world</em>
          </h1>
          <p className={s.sub}>Your digital twin, in her own little universe.</p>
        </div>
      </header>

      <div className={s.stageBackdrop} aria-hidden />
      <section className={s.stage} aria-label={`${twinName}’s world. Drag to look around, tap objects to play.`} data-show={showPhase} tabIndex={webgl ? 0 : undefined} onKeyDown={onStageKey}>
        <div className={s.stageView} data-muse-stage>
          {compare ? (
            <CompareStage sides={compare} />
          ) : webgl ? (
            <MuseView framing="world" standY={ENVIRONMENT_SCENES[environment].standY} performer={sampler}>
              <CameraDirector reducedMotion={reducedMotion} anchor={sampler.anchor} />
              <WorldScene environment={environment} onOpenWardrobe={() => setTab('wardrobe')} />
            </MuseView>
          ) : (
            <MuseSurface framing="world" />
          )}
        </div>
        {webgl && !compare && <CameraBar showsRunway={environment === 'pastel-atelier'} />}
        <LookCue />
        {!compare && (
          <div className={s.stageHud} role="status" data-state={state}>
            <span aria-hidden>✦</span> {STATE_LABELS[state]}
            {mode && <span data-testid="world-mode">Mode: {MODE_LABELS[mode]}</span>}
            {said && <span data-testid="world-said">{said}</span>}
          </div>
        )}
        {!compare && <div className={s.hint}>Drag to orbit · scroll or pinch to zoom · tap {twinName}, the orb, lamp, plant or mirror</div>}
      </section>

      <aside className={s.side}>
        <div className={`${s.panel} ${s.mirror}`}>
          <div className={s.mirrorFrame}>
            <MuseSurface framing="portrait" interactive={false} />
          </div>
          <div className={s.mirrorInfo}>
            <h2>Mirror</h2>
            <p className={s.note}>Every change you make is saved and follows her everywhere in ORCA.</p>
          </div>
        </div>

        <div className={s.panel}>
          <div className={s.tabs} role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" className={s.tab} aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={tab}>
            {tab === 'wardrobe' && <WardrobePanel />}
            {tab === 'activity' && <ActivityPanel modules={modules} turnOn={desktop ? () => void desktop.context.set('recording', true) : undefined} />}
            {tab === 'milestones' && <MilestonesPanel />}
            {tab === 'chat' && desktop && <ChatTab desktop={desktop} twinName={twinName} />}
          </div>
        </div>
      </aside>
    </div>
  );
}

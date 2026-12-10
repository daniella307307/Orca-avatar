import { useState } from 'react';
import type { ModuleNames } from '../../activity/labels';
import { useMusePreferences } from '../customization/preferences';
import { useAvatarEngine } from '../engine/controller';
import { STATE_LABELS } from '../engine/states';
import { MuseSurface } from '../MuseSurface';
import { hasWebGL } from '../three/capabilities';
import { MuseView } from '../three/Stage';
import { ActivityPanel } from './ActivityPanel';
import { MilestonesPanel } from './MilestonesPanel';
import s from './MuseWorld.module.css';
import { WardrobePanel } from './Wardrobe';
import { ENVIRONMENT_SCENES } from './environments';
import { WorldScene } from './WorldScene';

type Tab = 'wardrobe' | 'activity' | 'milestones';
const TABS: { id: Tab; label: string }[] = [
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'activity', label: 'Activity' },
  { id: 'milestones', label: 'Milestones' },
];

/** The dedicated Muse environment. Lazy-loaded as its own route chunk. */
export default function MuseWorld({ modules, twinName = 'Muse' }: { modules: ModuleNames; twinName?: string }) {
  const [tab, setTab] = useState<Tab>('wardrobe');
  const environment = useMusePreferences((p) => p.look.environment);
  const state = useAvatarEngine((e) => e.state);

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

      <section className={s.stage} aria-label={`${twinName}’s world. Drag to look around, tap objects to play.`}>
        <div className={s.stageView}>
          {hasWebGL() ? (
            <MuseView framing="world" standY={ENVIRONMENT_SCENES[environment].standY}>
              <WorldScene environment={environment} onOpenWardrobe={() => setTab('wardrobe')} />
            </MuseView>
          ) : (
            <MuseSurface framing="world" />
          )}
        </div>
        <div className={s.stageHud} role="status">
          <span aria-hidden>✦</span> {STATE_LABELS[state]}
        </div>
        <div className={s.hint}>Drag to orbit · tap {twinName}, the orb, lamp, plant or mirror</div>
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
            {TABS.map((t) => (
              <button key={t.id} role="tab" className={s.tab} aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={tab}>
            {tab === 'wardrobe' && <WardrobePanel />}
            {tab === 'activity' && <ActivityPanel modules={modules} />}
            {tab === 'milestones' && <MilestonesPanel />}
          </div>
        </div>
      </aside>
    </div>
  );
}

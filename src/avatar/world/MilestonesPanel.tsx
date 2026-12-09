import { ACCESSORIES, ENVIRONMENTS, HAIRSTYLES, JEWELRY, OUTFITS, POSES, type CatalogItem } from '../customization/catalog';
import { ACHIEVEMENTS } from '../customization/achievements';
import { useMilestones } from '../customization/useMilestones';
import s from './MuseWorld.module.css';

const ALL_ITEMS: readonly CatalogItem<string>[] = [...HAIRSTYLES, ...OUTFITS, ...JEWELRY, ...ACCESSORIES, ...POSES, ...ENVIRONMENTS];

export function MilestonesPanel() {
  const { stats, reached } = useMilestones();
  return (
    <div className={s.scroll}>
      <div className={s.badges}>
        {ACHIEVEMENTS.map((a) => {
          const done = reached.has(a.id);
          const [have, need] = a.progress(stats);
          const rewards = ALL_ITEMS.filter((i) => i.unlock === a.id).map((i) => i.name);
          return (
            <div key={a.id} className={`${s.badge} ${done ? s.reached : ''}`}>
              <div className={s.badgeIcon} aria-hidden>{done ? '✦' : '✧'}</div>
              <div className={s.badgeName}>{a.name}</div>
              <div className={s.badgeDesc}>{a.description}</div>
              {!done && (
                <div className={s.bar} aria-label={`${have} of ${need}`}>
                  <span style={{ width: `${(have / need) * 100}%` }} />
                </div>
              )}
              {rewards.length > 0 && <div className={s.badgeDesc}>Unlocks {rewards.join(', ')}</div>}
            </div>
          );
        })}
      </div>
      <p className={s.note}>Milestones reward exploring and playing, never how much work you do.</p>
    </div>
  );
}

import { ENVIRONMENTS, HAIR_COLORS, POSES, SKIN_TONES, type AvatarLook, type CatalogItem, type Swatch } from '../customization/catalog';
import { ACHIEVEMENTS } from '../customization/achievements';
import { useMusePreferences } from '../customization/preferences';
import { useMilestones } from '../customization/useMilestones';
import s from './MuseWorld.module.css';

const unlockHint = (item: CatalogItem<string>) => {
  const a = ACHIEVEMENTS.find((x) => x.id === item.unlock);
  return a ? `Unlock: ${a.name}. ${a.description}` : undefined;
};

function Choice<Id extends string>({ title, items, value, onPick }: { title: string; items: readonly CatalogItem<Id>[]; value: Id; onPick: (id: Id) => void }) {
  const { isUnlocked } = useMilestones();
  return (
    <div className={s.section} role="group" aria-label={title}>
      <div className={s.sectionTitle}>{title}</div>
      <div className={s.chips}>
        {items.map((item) => {
          const open = isUnlocked(item);
          return (
            <button key={item.id} className={s.chip} aria-pressed={value === item.id} disabled={!open} title={open ? item.name : unlockHint(item)} onClick={() => onPick(item.id)}>
              {open ? item.name : `🔒 ${item.name}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Swatches({ title, swatches, value, onPick }: { title: string; swatches: readonly Swatch[]; value: string; onPick: (hex: string) => void }) {
  return (
    <div className={s.section} role="group" aria-label={title}>
      <div className={s.sectionTitle}>{title}</div>
      <div className={s.chips}>
        {swatches.map((sw) => (
          <button key={sw.id} className={s.swatch} style={{ background: sw.hex }} aria-pressed={value === sw.hex} aria-label={sw.name} title={sw.name} onClick={() => onPick(sw.hex)} />
        ))}
      </div>
    </div>
  );
}

/** The parts of her look that are not clothes: skin, hair colour, pose and room. */
export function BasicsPanel() {
  const look = useMusePreferences((p) => p.look);
  const update = useMusePreferences((p) => p.updateLook);
  const set = <K extends keyof AvatarLook>(key: K) => (value: AvatarLook[K]) => update({ [key]: value } as Partial<AvatarLook>);
  return (
    <>
      <Swatches title="Skin tone" swatches={SKIN_TONES} value={look.skinTone} onPick={set('skinTone')} />
      <Swatches title="Hair colour" swatches={HAIR_COLORS} value={look.hairColor} onPick={set('hairColor')} />
      <Choice title="Pose" items={POSES} value={look.pose} onPick={set('pose')} />
      <Choice title="Environment" items={ENVIRONMENTS} value={look.environment} onPick={set('environment')} />
    </>
  );
}

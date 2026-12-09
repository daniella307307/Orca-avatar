import {
  ACCESSORIES, ENVIRONMENTS, HAIR_COLORS, HAIRSTYLES, JEWELRY, OUTFIT_COLORS, OUTFITS, POSES, SHOES, SKIN_TONES,
  type AvatarLook, type CatalogItem, type Swatch,
} from '../customization/catalog';
import { ACHIEVEMENTS } from '../customization/achievements';
import { CHARACTER } from '../customization/character';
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

export function WardrobePanel() {
  const look = useMusePreferences((p) => p.look);
  const update = useMusePreferences((p) => p.updateLook);
  const { isUnlocked } = useMilestones();
  const set = <K extends keyof AvatarLook>(key: K) => (value: AvatarLook[K]) => update({ [key]: value } as Partial<AvatarLook>);
  const toggleJewelry = (id: AvatarLook['jewelry'][number]) =>
    update({ jewelry: look.jewelry.includes(id) ? look.jewelry.filter((j) => j !== id) : [...look.jewelry, id] });

  return (
    <div className={s.scroll}>
      {CHARACTER.swappable.outfit && <Choice title="Outfit" items={OUTFITS} value={look.outfit} onPick={set('outfit')} />}
      <Swatches title="Outfit colour" swatches={OUTFIT_COLORS} value={look.outfitColor} onPick={set('outfitColor')} />
      {CHARACTER.swappable.hair && <Choice title="Hair" items={HAIRSTYLES} value={look.hair} onPick={set('hair')} />}
      <Swatches title="Hair colour" swatches={HAIR_COLORS} value={look.hairColor} onPick={set('hairColor')} />
      {CHARACTER.swappable.shoes && <Choice title="Shoes" items={SHOES} value={look.shoes} onPick={set('shoes')} />}
      <div className={s.section} role="group" aria-label="Jewelry">
        <div className={s.sectionTitle}>Jewelry</div>
        <div className={s.chips}>
          {JEWELRY.map((item) => {
            const open = isUnlocked(item);
            return (
              <button key={item.id} className={s.chip} aria-pressed={look.jewelry.includes(item.id)} disabled={!open} title={open ? item.name : unlockHint(item)} onClick={() => toggleJewelry(item.id)}>
                {open ? item.name : `🔒 ${item.name}`}
              </button>
            );
          })}
        </div>
      </div>
      <Choice title="Accessory" items={ACCESSORIES} value={look.accessory} onPick={set('accessory')} />
      <Swatches title="Skin tone" swatches={SKIN_TONES} value={look.skinTone} onPick={set('skinTone')} />
      <Choice title="Pose" items={POSES} value={look.pose} onPick={set('pose')} />
      <Choice title="Environment" items={ENVIRONMENTS} value={look.environment} onPick={set('environment')} />
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useActivityHistory } from '../../activity/history';
import { Button, Card } from '../../design/ui';
import { FAVORITE_SLOTS, LIMITS, useName, useProfile, useTwinName, VIBES } from '../../me/profile';
import { useDiary } from '../diary/store';
import { useDreamsCameTrue } from '../dreams/store';
import p from '../pages.module.css';
import m from './me.module.css';

export default function MePage() {
  const name = useName();
  const twinName = useTwinName();
  const vibe = useProfile((s) => s.vibe);
  const sticker = VIBES.find((v) => v.id === vibe)?.emoji ?? '✨';

  return (
    <div className={p.page} data-vibe={vibe}>
      {name ? (
        <section className={m.hero}>
          <span className={m.heroSticker} aria-hidden>{sticker}</span>
          <h1 className={m.heroTitle}>Hi, {name} ✨</h1>
          <p>{twinName} is so happy you’re here. This little corner of the internet is all yours.</p>
          <Link className={m.heroLink} to="/muse">Visit {twinName}’s world →</Link>
        </section>
      ) : (
        <Welcome twinName={twinName} />
      )}
      <YouInNumbers />
      <ProfileCard />
    </div>
  );
}

function Welcome({ twinName }: { twinName: string }) {
  const update = useProfile((s) => s.update);
  const [draft, setDraft] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft.trim()) update({ name: draft.trim() });
  };
  return (
    <section className={m.hero}>
      <span className={m.heroSticker} aria-hidden>👋</span>
      <h1 className={m.heroTitle}>Hello, I’m {twinName} ✨</h1>
      <p>I’m your digital twin, and this place is all about you. What should I call you?</p>
      <form className={m.nameForm} onSubmit={submit}>
        <label className={m.nameLabel}>
          <span className="visually-hidden">What should I call you?</span>
          <input className={m.nameInput} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={LIMITS.name} placeholder="Your name" autoComplete="given-name" />
        </label>
        <Button variant="primary" type="submit" disabled={!draft.trim()}>Say hi</Button>
      </form>
    </section>
  );
}

function YouInNumbers() {
  const days = useActivityHistory((s) => s.daysActive.length);
  const places = useActivityHistory((s) => s.modulesVisited.length);
  const pages = useDiary((s) => s.entries.length);
  const dreams = useDreamsCameTrue();
  const stats = [
    { label: days === 1 ? 'day you’ve visited' : 'days you’ve visited', value: days, emoji: '🗓️' },
    { label: pages === 1 ? 'diary page' : 'diary pages', value: pages, emoji: '📖' },
    { label: dreams === 1 ? 'dream come true' : 'dreams come true', value: dreams, emoji: '🌠' },
    { label: places === 1 ? 'place explored' : 'places explored', value: places, emoji: '🧭' },
  ];
  return (
    <section aria-labelledby="numbers-title">
      <h2 id="numbers-title" className={p.sectionTitle}>You in numbers</h2>
      <ul className={m.stats}>
        {stats.map((s) => (
          <li key={s.label} className={m.stat}>
            <span aria-hidden>{s.emoji}</span>
            <strong>{s.value}</strong>
            <span>{s.label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProfileCard() {
  const profile = useProfile();
  return (
    <Card>
      <h2 className={p.sectionTitle}>All about you</h2>
      <div className={m.fields}>
        <label className={m.field}>
          <span>Your name</span>
          <input value={profile.name} maxLength={LIMITS.name} onChange={(e) => profile.update({ name: e.target.value })} autoComplete="off" />
        </label>
        <label className={m.field}>
          <span>Your twin’s name</span>
          <input value={profile.twinName} maxLength={LIMITS.twinName} onChange={(e) => profile.update({ twinName: e.target.value })} autoComplete="off" />
        </label>
        <label className={`${m.field} ${m.wide}`}>
          <span>A little about you</span>
          <textarea value={profile.about} maxLength={LIMITS.about} rows={3} placeholder="What makes you, you?" onChange={(e) => profile.update({ about: e.target.value })} />
        </label>
      </div>

      <div role="group" aria-label="Your vibe" className={m.vibes}>
        <span className={m.groupLabel}>Your vibe</span>
        <div className={m.vibeRow}>
          {VIBES.map((v) => (
            <button key={v.id} type="button" className={m.vibe} aria-pressed={profile.vibe === v.id} onClick={() => profile.update({ vibe: v.id })}>
              <span aria-hidden>{v.emoji}</span> {v.label}
            </button>
          ))}
        </div>
      </div>

      <div className={m.fields}>
        {FAVORITE_SLOTS.map((slot) => (
          <label key={slot.id} className={m.field}>
            <span><span aria-hidden>{slot.emoji}</span> {slot.label}</span>
            <input value={profile.favorites[slot.id]} maxLength={LIMITS.favorite} onChange={(e) => profile.setFavorite(slot.id, e.target.value)} autoComplete="off" />
          </label>
        ))}
      </div>
      <p className={p.muted}>Everything here stays in this browser. Nobody else sees it.</p>
    </Card>
  );
}

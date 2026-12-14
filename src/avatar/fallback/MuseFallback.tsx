import { usePrefersReducedMotion } from '../three/capabilities';
import { useAvatarEngine } from '../engine/controller';
import { STATE_LABELS } from '../engine/states';
import { useMusePreferences } from '../customization/preferences';
import { useCloset } from '../../wardrobe/closet';
import { outfitAccent } from '../../wardrobe/looks';

/** Shown when WebGL is unavailable: a 2D portrait in her colours, still driven by the engine. */
export function MuseFallback({ framing }: { framing: 'portrait' | 'full' | 'world' }) {
  const state = useAvatarEngine((s) => s.state);
  const { hairColor, skinTone } = useMusePreferences((s) => s.look);
  const outfitColor = outfitAccent(useCloset((s) => s.current));
  const reducedMotion = usePrefersReducedMotion();
  const full = framing !== 'portrait';
  return (
    <figure style={{ margin: 0, width: '100%', height: '100%', display: 'grid', placeItems: 'center' }} aria-label={`Muse is ${STATE_LABELS[state].toLowerCase()}`}>
      <svg viewBox={full ? '0 0 120 260' : '0 0 120 120'} style={{ height: '100%', maxWidth: '100%' }} role="img">
        <defs>
          <radialGradient id="mf-glow" cx="50%" cy="35%" r="65%">
            <stop offset="0" stopColor="#d9a7ff" stopOpacity="0.35" />
            <stop offset="1" stopColor="#d9a7ff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="60" cy={full ? 70 : 60} r="58" fill="url(#mf-glow)" />
        <g transform={full ? 'translate(0,0)' : 'translate(0,8) scale(1)'}>
          <path d="M34 60 C30 20 90 20 86 60 L92 120 C70 130 50 130 28 120 Z" fill={hairColor} />
          <ellipse cx="60" cy="52" rx="20" ry="24" fill={skinTone} />
          <ellipse cx="52" cy="52" rx="3.4" ry="2.6" fill="#2a0d29" />
          <ellipse cx="68" cy="52" rx="3.4" ry="2.6" fill="#2a0d29" />
          {state === 'talking' ? (
          <ellipse cx="60" cy="65" rx="4.5" ry="2" fill="#8c1f4b">
            {!reducedMotion && <animate attributeName="ry" values="1.2;3.8;2;4.2;1.2" dur="0.8s" repeatCount="indefinite" />}
          </ellipse>
        ) : (
          <path d="M54 64 Q60 69 66 64" stroke="#8c1f4b" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        )}
        {state === 'listening' && (
          <>
            <path d="M47 44 Q52 41 57 44" stroke="#2a0d29" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            <path d="M63 44 Q68 41 73 44" stroke="#2a0d29" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          </>
        )}
          <path d="M38 40 C44 24 76 24 82 40 C74 32 46 32 38 40 Z" fill={hairColor} />
          {full && (
            <>
              <rect x="54" y="74" width="12" height="10" fill={skinTone} />
              <path d="M36 92 C40 80 80 80 84 92 L78 140 C84 150 92 170 96 196 L24 196 C28 170 36 150 42 140 Z" fill={outfitColor} />
              <rect x="44" y="196" width="10" height="56" rx="5" fill={skinTone} />
              <rect x="66" y="196" width="10" height="56" rx="5" fill={skinTone} />
            </>
          )}
          {!full && <path d="M30 120 C34 92 86 92 90 120 Z" fill={outfitColor} />}
        </g>
      </svg>
    </figure>
  );
}

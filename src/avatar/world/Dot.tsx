import type { CSSProperties } from 'react';
import c from './Closet.module.css';

/** A colour dot. A multi-colour variant is split down the middle. */
export const swatchBackground = (colors: readonly string[]): string =>
  colors.length > 1 ? `linear-gradient(135deg, ${colors[0]} 50%, ${colors[1]} 50%)` : (colors[0] ?? 'transparent');

export function Dot({ colors, className = '', style }: { colors: readonly string[]; className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={`${c.dot} ${className}`} style={{ background: swatchBackground(colors), ...style }} />;
}

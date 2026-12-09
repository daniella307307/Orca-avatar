import { lazy, Suspense } from 'react';
import { hasWebGL } from './three/capabilities';
import { MuseFallback } from './fallback/MuseFallback';
import type { MuseViewProps } from './three/Stage';

const LazyView = lazy(() => import('./three/Stage').then((m) => ({ default: m.MuseView })));
const LazyCanvas = lazy(() => import('./three/Stage'));

/** Mount once near the app root. Loads three.js only when the app first renders. */
export function MuseCanvasHost() {
  if (!hasWebGL()) return null;
  return (
    <Suspense fallback={null}>
      <LazyCanvas />
    </Suspense>
  );
}

/** Shows Muse in the box this element occupies, in 3D or as a 2D fallback. */
export function MuseSurface(props: MuseViewProps) {
  if (!hasWebGL()) return <MuseFallback framing={props.framing} />;
  return (
    <Suspense fallback={<MuseFallback framing={props.framing} />}>
      <LazyView {...props} />
    </Suspense>
  );
}

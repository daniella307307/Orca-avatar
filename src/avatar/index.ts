/**
 * Digital twin public API. Everything a host app needs; internals stay private.
 *
 *   connectMuse(bus, moduleNames)     once at startup
 *   <MuseCanvasHost />                once near the root (the single WebGL context)
 *   <FloatingMuse />                  in the authenticated layout
 *   <MuseWorld modules={...} />       as a lazy route
 */
import type { ActivityBus } from '../activity/bus';
import { connectHistory } from '../activity/history';
import type { ModuleNames } from '../activity/labels';
import { connectAvatarEngine } from './engine/controller';

export { FloatingMuse } from './floating/FloatingMuse';
export { MuseCanvasHost, MuseSurface } from './MuseSurface';
export { useAvatarEngine, onPerformanceEnd, reportClipFinished } from './engine/controller';
export { useMusePreferences } from './customization/preferences';
export { STATE_LABELS, type AvatarState } from './engine/states';

export function connectMuse(bus: ActivityBus, modules: ModuleNames): () => void {
  const stopEngine = connectAvatarEngine(bus);
  const stopHistory = connectHistory(bus, modules);
  return () => {
    stopEngine();
    stopHistory();
  };
}

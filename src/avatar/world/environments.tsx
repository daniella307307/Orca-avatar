import type { ComponentType } from 'react';
import type { EnvironmentId } from '../customization/catalog';
import { PALETTES, type Palette } from './palettes';
import { AtelierScene } from './scene/atelier';
import { LoftScene, StudioScene, TerraceScene } from './scene/legacy';

export interface SceneProps {
  palette: Palette;
  onOpenWardrobe: () => void;
}

export interface EnvironmentScene {
  readonly palette: Palette;
  readonly Scene: ComponentType<SceneProps>;
  /** Height of the surface she stands on, in metres. */
  readonly standY: number;
}

/**
 * One row per environment. Adding a room means adding a row here and an id in
 * the catalog, not another branch in the scene component.
 */
export const ENVIRONMENT_SCENES: Record<EnvironmentId, EnvironmentScene> = {
  'pastel-atelier': { palette: PALETTES['pastel-atelier'], Scene: AtelierScene, standY: 0.1 },
  'midnight-loft': { palette: PALETTES['midnight-loft'], Scene: LoftScene, standY: 0 },
  'plum-studio': { palette: PALETTES['plum-studio'], Scene: StudioScene, standY: 0.08 },
  'celestial-terrace': { palette: PALETTES['celestial-terrace'], Scene: TerraceScene, standY: 0 },
};

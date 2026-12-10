import type { EnvironmentId } from '../customization/catalog';
import { ENVIRONMENT_SCENES } from './environments';
import { SceneLights } from './scene/Lighting';

/** The 3D room around her. The registry decides what each environment is made of. */
export function WorldScene({ environment, onOpenWardrobe }: { environment: EnvironmentId; onOpenWardrobe: () => void }) {
  const { palette, Scene, standY } = ENVIRONMENT_SCENES[environment];
  return (
    <>
      <SceneLights palette={palette} standY={standY} />
      <Scene palette={palette} onOpenWardrobe={onOpenWardrobe} />
    </>
  );
}

import type { EnvironmentId } from '../customization/catalog';
import { ENVIRONMENT_SCENES } from './environments';
import { SceneLights } from './scene/Lighting';

/** The 3D room around her. The registry decides what each environment is made of. */
export function WorldScene({ environment, onOpenWardrobe }: { environment: EnvironmentId; onOpenWardrobe: () => void }) {
  const { palette, Scene } = ENVIRONMENT_SCENES[environment];
  return (
    <>
      <SceneLights palette={palette} />
      <Scene palette={palette} onOpenWardrobe={onOpenWardrobe} />
    </>
  );
}

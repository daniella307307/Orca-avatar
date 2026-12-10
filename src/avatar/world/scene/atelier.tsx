import type { SceneProps } from '../environments';
import { RUNWAY } from '../layout';
import { ArchWindow, BackdropArch, Balloons, FairyLights, Flowers, StarGarland } from './Decor';
import { Console, Pouf, RoundRug, ShoeBagShelf, Sofa, SideTable, WardrobeWall } from './Furniture';
import { FullLengthMirror } from './Mirror';
import { useWorldMaterials } from './materials';
import { Lamp, Plant, StarOrb, Vanity } from './props';
import { RoomShell } from './Room';
import { SpotRig } from './Rig';
import { ReflectCull } from './Reflection';
import { Runway } from './Runway';

const BALLOONS_L = ['#ffc6dd', '#d9c8f5', '#ffffff', '#cfe6ff', '#ffd6bd'] as const;
const BALLOONS_R = ['#d9c8f5', '#ffd6bd', '#ffc6dd', '#ffffff', '#cfe6ff'] as const;
const BUNTING = ['#ffc6dd', '#d9c8f5', '#cfe6ff', '#ffd6bd'] as const;

/** The default room: a pastel fashion studio built around a runway. */
export function AtelierScene({ palette, onOpenWardrobe }: SceneProps) {
  const m = useWorldMaterials(palette);
  const backZ = -4.2;
  return (
    <group>
      <RoomShell materials={m} palette={palette} />
      <Runway materials={m} palette={palette} />
      <BackdropArch m={m} position={[0, RUNWAY.height, -3.7]} />
      <ReflectCull>
        <SpotRig m={m} position={[0, 3.3, 1.3]} />
      </ReflectCull>

      <ReflectCull>
        {/* left: window, wardrobe, lounge */}
        <ArchWindow m={m} palette={palette} position={[-3.45, 0.55, backZ + 0.02]} />
        <WardrobeWall m={m} palette={palette} position={[-4.1, 0, -1.6]} rotationY={Math.PI / 2} />
        <FullLengthMirror m={m} position={[-2.75, 0, -2.6]} rotationY={0.6} />
        <RoundRug m={m} position={[-3.0, 0, 1.0]} radius={1.45} />
        <Sofa m={m} position={[-3.85, 0, 1.0]} rotationY={Math.PI / 2} />
        <Pouf m={m} position={[-2.45, 0, 1.6]} color={0} />
        <Pouf m={m} position={[-2.35, 0, 0.55]} color={3} />
        <SideTable m={m} position={[-3.85, 0, 2.35]}>
          <Flowers palette={palette} position={[0, 0, 0]} />
        </SideTable>
        <Lamp position={[-1.7, 0, -0.5]} palette={palette} />
        <Plant position={[-1.7, 0, 1.6]} palette={palette} scale={1.1} />
        <Balloons position={[-2.6, 0, -3.5]} colors={BALLOONS_L} seed={0.4} />

        {/* right: vanity, shelves, console */}
        <ShoeBagShelf m={m} palette={palette} position={[3.4, 0, backZ + 0.25]} />
        <FullLengthMirror m={m} position={[2.75, 0, -2.6]} rotationY={-0.6} />
        <Vanity position={[3.05, 0, -0.7]} rotationY={-0.95} onOpen={onOpenWardrobe} palette={palette} />
        <Console m={m} palette={palette} position={[4.15, 0, 1.3]} rotationY={-Math.PI / 2} />
        <StarOrb position={[1.6, 0, 0.9]} palette={palette} />
        <Plant position={[2.6, 0, 2.1]} palette={palette} scale={1.45} />
        <Balloons position={[2.7, 0, -3.5]} colors={BALLOONS_R} seed={1.9} />

        {/* overhead cosiness */}
        <FairyLights from={[-4.5, 3.4, -4.1]} to={[-4.5, 3.4, 1.5]} sag={0.4} count={26} />
        <FairyLights from={[-4.5, 3.5, -4.1]} to={[4.5, 3.5, -4.1]} sag={0.55} count={34} />
        <FairyLights from={[4.5, 3.4, -4.1]} to={[4.5, 3.4, 1.5]} sag={0.4} count={26} />
        <StarGarland from={[-4.4, 3.9, -4.05]} to={[4.4, 3.9, -4.05]} colors={BUNTING} sag={0.3} />
      </ReflectCull>
    </group>
  );
}

/**
 * Which character model Muse wears.
 * Swap `modelUrl` for your own VRoid export; nothing else needs to move.
 */
export interface CharacterModel {
  readonly modelUrl: string;
  readonly name: string;
  readonly credit: string;
  /** Height of the top of her head in metres, after scaling. Cameras are framed for this. */
  readonly height: number;
}

export const CHARACTER: CharacterModel = {
  modelUrl: '/models/muse-standin.vrm',
  name: 'Stand-in (VRoid sample "Victoria Rubin")',
  credit: 'VRoid Project sample model. Commercial use, modification and redistribution allowed; credit not required.',
  height: 1.72,
};

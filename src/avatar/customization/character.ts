/**
 * Which character model Muse wears, and what that model can change.
 * Swap `modelUrl` for your own VRoid export; nothing else needs to move.
 */
export interface CharacterModel {
  readonly modelUrl: string;
  readonly name: string;
  readonly credit: string;
  /** Wardrobe sections that change mesh shape. A single-outfit model can only recolour. */
  readonly swappable: { readonly outfit: boolean; readonly hair: boolean; readonly shoes: boolean };
  /** Height of the top of her head in metres, after scaling. Cameras are framed for this. */
  readonly height: number;
}

export const CHARACTER: CharacterModel = {
  modelUrl: '/models/muse-standin.vrm',
  name: 'Stand-in (VRoid sample "Victoria Rubin")',
  credit: 'VRoid Project sample model. Commercial use, modification and redistribution allowed; credit not required.',
  swappable: { outfit: false, hair: false, shoes: false },
  height: 1.72,
};

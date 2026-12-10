import type { EnvironmentId } from '../customization/catalog';

/**
 * Every colour a world scene may use. Scenes read colours from here and
 * nowhere else, so re-skinning a room means editing one row of the table.
 */
export interface Palette {
  readonly floor: string;
  readonly floorAlt: string;
  readonly wall: string;
  readonly wallTrim: string;
  readonly rug: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly glow: string;
  /** Champagne / rose-gold hardware. */
  readonly metal: string;
  readonly sky: { readonly top: string; readonly mid: string; readonly bottom: string };
  readonly light: {
    readonly key: string;
    readonly fill: string;
    readonly rim: string;
    readonly hemiSky: string;
    readonly hemiGround: string;
    readonly spot: string;
  };
  /** Velvet, linen and ceramic colours for sofas, curtains and decor. */
  readonly fabric: readonly [string, string, string, string];
}

export const PASTEL = {
  pink: '#ffc6dd',
  pinkDeep: '#f7a1c4',
  lavender: '#d9c8f5',
  lilac: '#b79ce8',
  babyBlue: '#cfe6ff',
  cream: '#fff6ea',
  ivory: '#fffaf2',
  peach: '#ffd6bd',
  purple: '#a98be0',
  white: '#ffffff',
  leaf: '#9fd4b4',
} as const;

export const PALETTES: Record<EnvironmentId, Palette> = {
  'pastel-atelier': {
    floor: '#f7e6da',
    floorAlt: '#f0d8c9',
    wall: '#fcecf3',
    wallTrim: '#ffffff',
    rug: '#e4d8fa',
    accent: '#f9b4d2',
    accentSoft: '#ffd9e8',
    glow: '#ffd1e6',
    metal: '#f1c4b2',
    sky: { top: '#bddcff', mid: '#e7dcff', bottom: '#ffe4ee' },
    light: { key: '#fff0e4', fill: '#d6e6ff', rim: '#ead2ff', hemiSky: '#fff3fb', hemiGround: '#f3dccf', spot: '#fff4ee' },
    fabric: ['#f9b4d2', '#cdbcf3', '#bcdcff', '#ffd3b6'],
  },
  'midnight-loft': {
    floor: '#ddd3f0',
    floorAlt: '#cfc3e8',
    wall: '#cabdec',
    wallTrim: '#f4eeff',
    rug: '#f3d3e6',
    accent: '#a98be0',
    accentSoft: '#e3d6fa',
    glow: '#eadfff',
    metal: '#e8cdb9',
    sky: { top: '#7f84d4', mid: '#b3a3ea', bottom: '#e9c9ef' },
    light: { key: '#f2ebff', fill: '#c4d6ff', rim: '#e3c8ff', hemiSky: '#efe8ff', hemiGround: '#cbbfe6', spot: '#efe4ff' },
    fabric: ['#a98be0', '#f2b4d4', '#bcd6ff', '#fff0d6'],
  },
  'plum-studio': {
    floor: '#f1e3f6',
    floorAlt: '#e5d2ee',
    wall: '#dcc6ef',
    wallTrim: '#fbf3ff',
    rug: '#f6c8de',
    accent: '#f1a6cc',
    accentSoft: '#f9d9ea',
    glow: '#ffd6ee',
    metal: '#efc7b8',
    sky: { top: '#c8d4ff', mid: '#e6cff6', bottom: '#ffd9ec' },
    light: { key: '#fff0f8', fill: '#d9d2ff', rim: '#ffc9e6', hemiSky: '#fff0fb', hemiGround: '#e3cdef', spot: '#ffeaf6' },
    fabric: ['#f1a6cc', '#c9b2f0', '#c3defa', '#ffd9bf'],
  },
  'celestial-terrace': {
    floor: '#eadff4',
    floorAlt: '#decfee',
    wall: '#e9dcf8',
    wallTrim: '#ffffff',
    rug: '#cfe3fb',
    accent: '#c3a8ee',
    accentSoft: '#eadcfb',
    glow: '#dcecff',
    metal: '#f0cdbd',
    sky: { top: '#a9c8f5', mid: '#e0c9f5', bottom: '#ffd3c4' },
    light: { key: '#fff1e8', fill: '#cfe0ff', rim: '#f1c8ff', hemiSky: '#f1f0ff', hemiGround: '#e8d4ec', spot: '#fff0ea' },
    fabric: ['#c3a8ee', '#ffc2d9', '#bddcff', '#ffe0c4'],
  },
};

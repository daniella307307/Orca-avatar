import { BODY_REGIONS, type BodyRegion } from '../types';

/**
 * Parametric garment recipes. A recipe is plain data (it lives in JSON files
 * under wardrobe-private/) that the generator turns into a skinned mesh. The
 * union is discriminated by `shape`; `parseRecipe` is the only way untrusted
 * JSON becomes one.
 */

export const PATTERNS = ['solid', 'stripes', 'gingham', 'plaid', 'polka', 'denim', 'knit', 'satin', 'floral-simple'] as const;
export type Pattern = (typeof PATTERNS)[number];

/** Pattern colours come from the variant: colors[0] is the base, colors[1..] the secondary and tertiary. */
export interface Fabric {
  readonly pattern: Pattern;
  /** Size of one pattern repeat in metres. Each pattern has its own default. */
  readonly scale?: number;
}

/**
 * Heights are given as levels so recipes fit the body they are worn on. A level
 * is a position along the body's landmarks: 0 floor, 1 ankle, 2 knee, 3 crotch,
 * 4 waist, 5 underbust, 6 armpit, 7 base of the neck. 3.4 is the hip, 4.5 is a
 * crop top's hem, and fractions interpolate between landmarks.
 */
export type Level = number;
export const LEVEL_MAX = 7.5;

export const SLEEVES = ['none', 'cap', 'short', 'elbow', 'long'] as const;
export type Sleeve = (typeof SLEEVES)[number];

export const LEG_LENGTHS = ['none', 'brief', 'shorts', 'knee', 'capri', 'full'] as const;
export type LegLength = (typeof LEG_LENGTHS)[number];

export const SHOULDERS = ['full', 'straps', 'strapless'] as const;
export type Shoulders = (typeof SHOULDERS)[number];

export interface Neckline {
  /** Metres the front neckline dips below the base of the neck. 0 is a crew neck. */
  readonly depth: number;
  /** Metres the back neckline dips. */
  readonly backDepth: number;
  /** Half-width of the opening in metres. */
  readonly width: number;
}

/** A garment hugging the body: tops, bodysuits, leggings, jeans, shorts, socks, swimwear, base layer. */
export interface ShellRecipe {
  readonly shape: 'shell';
  /** The most the garment can cover. The cut fields below trim the edges precisely inside this set. */
  readonly regions: readonly BodyRegion[];
  /** Gap between skin and cloth in metres. */
  readonly offset: number;
  /** 0 is a snug knit, 1 is loose and boxy. Adds to `offset` away from the waist. */
  readonly looseness: number;
  readonly neckline: Neckline;
  readonly shoulders: Shoulders;
  readonly sleeve: Sleeve;
  /** Extra offset at the sleeve cuff in metres (bell and puff sleeves). */
  readonly sleeveFlare: number;
  readonly legLength: LegLength;
  /** How far the leg opening rises on the outer hip in metres (high-cut swimwear and bodysuits). */
  readonly legCut: number;
  /** Extra offset at the leg hem in metres, growing from the knee down (flares, wide legs). */
  readonly legFlare: number;
  /** Lower edge of the torso. Ignored when `legLength` is not 'none', since the legs then end the garment. */
  readonly hem: Level;
  /** Upper edge: 7 (the default) runs up to the neckline; lower makes a waistband (jeans, shorts) or a sock top. */
  readonly top: Level;
  /** 0..1: how far the cloth bridges the concave places (under-bust, cleavage, gluteal cleft, between the thighs) instead of hugging them. 0 is shrink-wrapped, 1 is fully draped. */
  readonly drape?: number;
  /** How a top meets the bottom worn with it: 'in' is tucked under the waistband, 'out' hangs over it. Omitted: loose cloth (`looseness` of 0.5 or more) hangs out, the rest is tucked in. */
  readonly tuck?: Tuck;
  /** Which of the variant's colours this part is painted with (0 is the first). Lets one composite mix colours. */
  readonly colorIndex?: number;
  readonly fabric: Fabric;
}

export const TUCKS = ['in', 'out'] as const;
export type Tuck = (typeof TUCKS)[number];

/** Looseness from which a top, left to its default, hangs over the waistband. */
export const LOOSE_TOP = 0.5;

/** Whether a garment is tucked into the bottom worn with it. Only tops (a shell, or a composite's shell) can hang out; everything else is 'in'. */
export function tuckOf(recipe: GarmentRecipe): Tuck {
  const shell = recipe.shape === 'shell' ? recipe : recipe.shape === 'composite' ? recipe.parts.find((p) => p.shape === 'shell') : undefined;
  if (!shell || shell.shape !== 'shell') return 'in';
  return shell.tuck ?? (shell.looseness >= LOOSE_TOP ? 'out' : 'in');
}

export const SKIRT_LENGTHS = ['mini', 'midi', 'maxi', 'floor'] as const;
export type SkirtLength = (typeof SKIRT_LENGTHS)[number];

export interface SkirtRecipe {
  readonly shape: 'skirt';
  readonly length: SkirtLength;
  /** How much wider the hem is than the hips, in metres. */
  readonly flare: number;
  /** Number of pleats around the skirt; 0 for smooth. */
  readonly pleats: number;
  /** Depth of each pleat in metres. */
  readonly pleatDepth: number;
  /** Number of stacked ruffle tiers; 0 or 1 for one plain layer. */
  readonly tiers: number;
  /** Where the waistband sits. */
  readonly waist: Level;
  /** As `ShellRecipe.colorIndex`. */
  readonly colorIndex?: number;
  readonly fabric: Fabric;
}

export const OUTER_LENGTHS = ['hip', 'thigh', 'knee', 'calf', 'ankle'] as const;
export type OuterLength = (typeof OUTER_LENGTHS)[number];

export const COLLARS = ['none', 'band', 'peter-pan', 'notch'] as const;
export type Collar = (typeof COLLARS)[number];

/** Looser, open-front layer: jackets, coats, blazers, cardigans, hoodies. */
export interface OuterRecipe {
  readonly shape: 'outer';
  readonly offset: number;
  readonly sleeve: Sleeve;
  /** Lower edge of the body, like ShellRecipe.hem. */
  readonly hem: Level;
  /** Width of the open front in metres; 0 is closed. */
  readonly open: number;
  readonly collar: Collar;
  readonly lapels: boolean;
  readonly hood: boolean;
  /** As `ShellRecipe.drape`. */
  readonly drape?: number;
  /** How far down the coat falls. 'hip' (the default) ends at `hem`; longer lengths continue as an open-front panel hung from the hips down to the thigh, knee, calf or ankle. */
  readonly length?: OuterLength;
  /** As `ShellRecipe.colorIndex`. */
  readonly colorIndex?: number;
  readonly fabric: Fabric;
}

export const HEELS = ['flat', 'block', 'stiletto', 'platform', 'sneaker', 'wedge'] as const;
export type Heel = (typeof HEELS)[number];

export const SHAFTS = ['none', 'ankle', 'calf', 'knee'] as const;
export type Shaft = (typeof SHAFTS)[number];

export interface ShoeRecipe {
  readonly shape: 'shoe';
  readonly heel: Heel;
  readonly shaft: Shaft;
  /** Outsole thickness at the toe in metres. */
  readonly sole: number;
  readonly fabric: Fabric;
}

export const RIGID_KINDS = [
  'beret',
  'bucket-hat',
  'sun-hat',
  'cap',
  'tote-bag',
  'shoulder-bag',
  'clutch',
  'mini-backpack',
  'watch',
  'round-glasses',
  'square-glasses',
  'cat-eye-glasses',
  'studs',
  'drop-earrings',
  'chain-necklace',
  'pearl-necklace',
  'bangle',
  'bow',
  'scrunchie',
  'hair-clip',
  'headband',
  'bun',
] as const;
export type RigidKind = (typeof RIGID_KINDS)[number];

/** A mesh built from primitives and mounted on a humanoid bone. Colours come from the variant. */
export interface RigidRecipe {
  readonly shape: 'rigid';
  readonly kind: RigidKind;
  /** Uniform size multiplier. */
  readonly size: number;
  readonly fabric: Fabric;
}

export const COMPOSITE_PART_SHAPES = ['shell', 'skirt', 'outer'] as const;
export type CompositePart = ShellRecipe | SkirtRecipe | OuterRecipe;

/** Several body-fitted parts worn as one item, such as a gown's bodice and skirt. */
export interface CompositeRecipe {
  readonly shape: 'composite';
  readonly parts: readonly CompositePart[];
}

export type GarmentRecipe = ShellRecipe | SkirtRecipe | OuterRecipe | ShoeRecipe | RigidRecipe | CompositeRecipe;
export type RecipeShape = GarmentRecipe['shape'];

const SOLID: Fabric = { pattern: 'solid' };

export const SHELL_DEFAULTS: Omit<ShellRecipe, 'shape' | 'regions'> = {
  offset: 0.006,
  looseness: 0,
  neckline: { depth: 0.03, backDepth: 0.02, width: 0.07 },
  shoulders: 'full',
  sleeve: 'short',
  sleeveFlare: 0,
  legLength: 'none',
  legCut: 0,
  legFlare: 0,
  hem: 3.4,
  top: 7,
  drape: 0.7,
  fabric: SOLID,
};

export const SKIRT_DEFAULTS: Omit<SkirtRecipe, 'shape'> = {
  length: 'mini',
  flare: 0.1,
  pleats: 0,
  pleatDepth: 0.02,
  tiers: 1,
  waist: 4,
  fabric: SOLID,
};

export const OUTER_DEFAULTS: Omit<OuterRecipe, 'shape'> = {
  offset: 0.022,
  sleeve: 'long',
  hem: 3.2,
  open: 0.03,
  collar: 'notch',
  lapels: true,
  hood: false,
  drape: 0.7,
  fabric: SOLID,
};

export const SHOE_DEFAULTS: Omit<ShoeRecipe, 'shape'> = { heel: 'flat', shaft: 'none', sole: 0.012, fabric: SOLID };

// ---------------------------------------------------------------------------
// Parsing. Anything present but invalid rejects the whole recipe; anything
// absent takes its default.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

/** Reads an optional field. Returns `undefined` for a malformed value so callers can reject. */
type Reader<T> = (v: unknown) => T | undefined;
const num =
  (min: number, max: number): Reader<number> =>
  (v) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const bool: Reader<boolean> = (v) => (typeof v === 'boolean' ? v : undefined);
const choice =
  <T extends string>(list: readonly T[]): Reader<T> =>
  (v) =>
    oneOf(list, v) ? v : undefined;

const readFabric: Reader<Fabric> = (v) => {
  if (!isObj(v)) return undefined;
  const pattern = choice(PATTERNS)(v.pattern);
  if (!pattern) return undefined;
  if (v.scale === undefined) return { pattern };
  const scale = num(0.004, 0.5)(v.scale);
  return scale === undefined ? undefined : { pattern, scale };
};

const readNeckline: Reader<Neckline> = (v) => {
  if (!isObj(v)) return undefined;
  const depth = v.depth === undefined ? SHELL_DEFAULTS.neckline.depth : num(0, 0.3)(v.depth);
  const backDepth = v.backDepth === undefined ? SHELL_DEFAULTS.neckline.backDepth : num(0, 0.3)(v.backDepth);
  const width = v.width === undefined ? SHELL_DEFAULTS.neckline.width : num(0.02, 0.2)(v.width);
  return depth === undefined || backDepth === undefined || width === undefined ? undefined : { depth, backDepth, width };
};

const readRegions: Reader<BodyRegion[]> = (v) => {
  if (!Array.isArray(v) || v.length === 0 || v.length > BODY_REGIONS.length) return undefined;
  return v.every((r) => oneOf(BODY_REGIONS, r)) ? [...new Set(v as BodyRegion[])] : undefined;
};

/** Reads `key` from `o`, falling back to `fallback` when absent; `undefined` marks a malformed value. */
function field<T>(o: Obj, key: string, read: Reader<T>, fallback: T): T | undefined {
  return o[key] === undefined ? fallback : read(o[key]);
}

const ok = <T extends object>(v: { [K in keyof T]: T[K] | undefined }): T | null => (Object.values(v).some((x) => x === undefined) ? null : (v as T));

function parseShell(o: Obj): ShellRecipe | null {
  const d = SHELL_DEFAULTS;
  const regions = readRegions(o.regions);
  if (!regions) return null;
  const tuck = 'tuck' in o ? choice(TUCKS)(o.tuck) : null;
  if (tuck === undefined) return null;
  const shell = ok<ShellRecipe>({
    shape: 'shell',
    regions,
    offset: field(o, 'offset', num(0, 0.08), d.offset),
    looseness: field(o, 'looseness', num(0, 2.5), d.looseness),
    neckline: field(o, 'neckline', readNeckline, d.neckline),
    shoulders: field(o, 'shoulders', choice(SHOULDERS), d.shoulders),
    sleeve: field(o, 'sleeve', choice(SLEEVES), d.sleeve),
    sleeveFlare: field(o, 'sleeveFlare', num(0, 0.1), d.sleeveFlare),
    legLength: field(o, 'legLength', choice(LEG_LENGTHS), d.legLength),
    legCut: field(o, 'legCut', num(0, 0.15), d.legCut),
    legFlare: field(o, 'legFlare', num(0, 0.15), d.legFlare),
    hem: field(o, 'hem', num(0, LEVEL_MAX), d.hem),
    top: field(o, 'top', num(0, LEVEL_MAX), d.top),
    drape: field(o, 'drape', num(0, 1), d.drape),
    fabric: field(o, 'fabric', readFabric, d.fabric),
  });
  return shell && tuck ? { ...shell, tuck } : shell;
}

function parseSkirt(o: Obj): SkirtRecipe | null {
  const d = SKIRT_DEFAULTS;
  return ok<SkirtRecipe>({
    shape: 'skirt',
    length: field(o, 'length', choice(SKIRT_LENGTHS), d.length),
    flare: field(o, 'flare', num(0, 0.8), d.flare),
    pleats: field(o, 'pleats', (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 48 ? v : undefined), d.pleats),
    pleatDepth: field(o, 'pleatDepth', num(0, 0.08), d.pleatDepth),
    tiers: field(o, 'tiers', (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6 ? v : undefined), d.tiers),
    waist: field(o, 'waist', num(2, 6), d.waist),
    fabric: field(o, 'fabric', readFabric, d.fabric),
  });
}

function parseOuter(o: Obj): OuterRecipe | null {
  const d = OUTER_DEFAULTS;
  return ok<OuterRecipe>({
    shape: 'outer',
    offset: field(o, 'offset', num(0.008, 0.08), d.offset),
    sleeve: field(o, 'sleeve', choice(SLEEVES), d.sleeve),
    hem: field(o, 'hem', num(0, LEVEL_MAX), d.hem),
    open: field(o, 'open', num(0, 0.3), d.open),
    collar: field(o, 'collar', choice(COLLARS), d.collar),
    lapels: field(o, 'lapels', bool, d.lapels),
    hood: field(o, 'hood', bool, d.hood),
    drape: field(o, 'drape', num(0, 1), d.drape),
    length: field(o, 'length', choice(OUTER_LENGTHS), 'hip'),
    fabric: field(o, 'fabric', readFabric, d.fabric),
  });
}

function parseShoe(o: Obj): ShoeRecipe | null {
  const d = SHOE_DEFAULTS;
  return ok<ShoeRecipe>({
    shape: 'shoe',
    heel: field(o, 'heel', choice(HEELS), d.heel),
    shaft: field(o, 'shaft', choice(SHAFTS), d.shaft),
    sole: field(o, 'sole', num(0.002, 0.05), d.sole),
    fabric: field(o, 'fabric', readFabric, d.fabric),
  });
}

function parseRigid(o: Obj): RigidRecipe | null {
  const kind = choice(RIGID_KINDS)(o.kind);
  if (!kind) return null;
  return ok<RigidRecipe>({ shape: 'rigid', kind, size: field(o, 'size', num(0.3, 3), 1), fabric: field(o, 'fabric', readFabric, SOLID) });
}

/** Adds the optional per-part `colorIndex` (0..3); a present but invalid one rejects the recipe. */
function withColor<T extends ShellRecipe | SkirtRecipe | OuterRecipe>(o: Obj, parsed: T | null): T | null {
  if (!parsed || o.colorIndex === undefined) return parsed;
  const i = o.colorIndex;
  return typeof i === 'number' && Number.isInteger(i) && i >= 0 && i <= 3 ? { ...parsed, colorIndex: i } : null;
}

function parseComposite(o: Obj): CompositeRecipe | null {
  if (!Array.isArray(o.parts) || o.parts.length === 0 || o.parts.length > 4) return null;
  const parts: CompositePart[] = [];
  for (const raw of o.parts) {
    const part = parseRecipe(raw);
    if (!part || (part.shape !== 'shell' && part.shape !== 'skirt' && part.shape !== 'outer')) return null;
    parts.push(part);
  }
  return { shape: 'composite', parts };
}

/** Turns untrusted JSON into a recipe, or null when it is malformed in any way. */
export function parseRecipe(raw: unknown): GarmentRecipe | null {
  if (!isObj(raw)) return null;
  switch (raw.shape) {
    case 'shell':
      return withColor(raw, parseShell(raw));
    case 'skirt':
      return withColor(raw, parseSkirt(raw));
    case 'outer':
      return withColor(raw, parseOuter(raw));
    case 'shoe':
      return parseShoe(raw);
    case 'rigid':
      return parseRigid(raw);
    case 'composite':
      return parseComposite(raw);
    default:
      return null;
  }
}

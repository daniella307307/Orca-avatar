// @vitest-environment node
import { readFileSync } from 'node:fs';
import { VRMExpressionLoaderPlugin } from '@pixiv/three-vrm';
import { CHARACTER } from '../../customization/character';
import type { MouthSource } from '../../mouth';
import { CLOSED } from '../../../voice/lipsync';
import { computePose } from '../poses';
import { BLANK_FACE, FACE, faceExpressionNames, nextFace } from './face';

interface Gltf {
  readonly extensions: {
    readonly VRMC_vrm?: { readonly expressions: { readonly preset?: object; readonly custom?: object } };
    readonly VRM?: { readonly blendShapeMaster: { readonly blendShapeGroups: readonly { readonly name: string; readonly presetName: string }[] } };
  };
}

/** The expression names three-vrm gives the model she wears, read off its glTF JSON the way its loader names them. */
function expressionsOfHerModel(): string[] {
  const glb = readFileSync(new URL(`../../../../public${CHARACTER.modelUrl}`, import.meta.url));
  const { extensions } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as Gltf;
  if (extensions.VRMC_vrm) return [...Object.keys(extensions.VRMC_vrm.expressions.preset ?? {}), ...Object.keys(extensions.VRMC_vrm.expressions.custom ?? {})];
  const v0ToV1: Readonly<Record<string, string | undefined>> = VRMExpressionLoaderPlugin.v0v1PresetNameMap;
  return extensions.VRM!.blendShapeMaster.blendShapeGroups.map((group) => v0ToV1[group.presetName] ?? group.name);
}

describe('her face on the model she wears', () => {
  it('drives every expression it moves, her raised brows included', () => {
    const names = expressionsOfHerModel();
    const named = faceExpressionNames(names);
    for (const expression of FACE) expect(names, expression).toContain(named[expression]);
  });

  it('uses the preset name on a model that has the preset', () => {
    expect(faceExpressionNames(['Surprised', 'surprised', 'aa']).surprised).toBe('surprised');
  });
});

describe('her mouth while she talks', () => {
  const loud: MouthSource = () => ({ ...CLOSED, aa: 0.3, oh: 0.9 });
  const silent: MouthSource = () => CLOSED;
  const talkingFace = (voice: MouthSource | null, reducedMotion: boolean, clock = 1) =>
    nextFace(BLANK_FACE, {
      expression: computePose({ state: 'talking', style: 'confident', t: clock, clock, reducedMotion }).expression,
      blink: 0,
      voice,
      dt: 1 / 60,
      ease: 1,
      reducedMotion,
    });

  it('holds one steady, slightly open shape under reduced motion, whether or not the window plays her voice', () => {
    const world = talkingFace(null, true);
    expect(world.aa).toBeGreaterThan(0);
    for (const clock of [1, 2.7]) {
      expect(talkingFace(loud, true, clock)).toEqual(world);
      expect(talkingFace(silent, true, clock)).toEqual(world);
    }
  });

  it('follows her voice in the window that plays it', () => {
    expect(talkingFace(loud, false)).toMatchObject({ aa: 0.3, oh: 0.9 });
    expect(talkingFace(silent, false)).toMatchObject(CLOSED);
  });
});

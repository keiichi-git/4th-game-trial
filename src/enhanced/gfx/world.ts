import * as THREE from 'three';
import { bakeLightmap } from '../core/lightmap';
import type { Lantern, Town } from '../core/town';
import { buildBuilding, GlassMesher, type Parts } from './buildings';
import { Mesher } from './mesher';
import { buildHalos, buildSteam } from './particles';
import { buildFootBridge, buildGuardRails, buildKamakura, buildLamp, buildProp, buildQuay, buildRoadBridges, buildWires, haloSpots } from './props';
import { initNight, makeSnowMaterial, night, NIGHT_GLSL } from './shading';
import { buildSky } from './sky';
import { buildMountains, buildRiver, buildTerrain } from './terrain';
import { makeTownTextures, type TownTextures } from './textures';
import { makeGlassMaterial, makeSolidMaterial } from './townMaterials';
import { Forest } from './trees';

export interface WorldOptions {
  terrainSegments: number;
  nearTrees: number;
  anisotropy: number;
}

export interface WorldScene {
  scene: THREE.Scene;
  forest: Forest;
  textures: TownTextures;
  solid: THREE.MeshStandardMaterial;
  snow: THREE.MeshStandardMaterial;
  front: THREE.DataArrayTexture;
  /** かまくら内側の明るさ（0〜1） */
  setLantern(i: number, level: number): void;
}

const BLOCK = 48;

/** 町をまとめて組み立てる。progress は読み込み表示用 */
export async function buildWorld(town: Town, options: WorldOptions, progress: (ratio: number) => Promise<void>): Promise<WorldScene> {
  const scene = new THREE.Scene();
  initNight(bakeLightmap(town));
  await progress(0.25);
  const textures = makeTownTextures(options.anisotropy);
  textures.front.sign('12-27', 'plate');
  const solid = makeSolidMaterial(textures.detail);
  const snow = makeSnowMaterial();
  await progress(0.4);

  scene.add(buildSky(), buildMountains(), buildTerrain(options.terrainSegments), buildRiver());
  await progress(0.65);

  // 画面外を描かずに済むよう、48m 四方ごとにまとめる
  const blocks = new Map<string, Parts>();
  const vents: Parts['vents'] = [];
  const block = (x: number, z: number): Parts => {
    const key = `${Math.floor(x / BLOCK)},${Math.floor(z / BLOCK)}`;
    let b = blocks.get(key);
    if (!b) {
      b = { solid: new Mesher(), snow: new Mesher(), glass: new GlassMesher(), vents };
      blocks.set(key, b);
    }
    return b;
  };
  for (const b of town.buildings) buildBuilding(b, block(b.x, b.z), textures);
  for (const l of town.lamps) buildLamp(l, block(l.x, l.z));
  for (const p of town.props) buildProp(p, block(p.x, p.z), textures);
  for (const f of town.footBridges) buildFootBridge(f, block(f.x, f.z), textures);
  const wide: Parts = { solid: new Mesher(), snow: new Mesher(), glass: new GlassMesher(), vents };
  buildQuay(wide);
  buildRoadBridges(wide);
  buildGuardRails(town, wide);
  buildWires(town, wide);
  await progress(0.8);

  const glows = town.lanterns.map((l) => buildGlow(l, block(l.x, l.z)));
  const front = textures.front.build(options.anisotropy);
  const glass = makeGlassMaterial(front, textures.inner);
  for (const part of [...blocks.values(), wide]) {
    for (const [mesher, material] of [[part.solid, solid], [part.snow, snow], [part.glass, glass]] as const) {
      if (mesher.empty) continue;
      const mesh = new THREE.Mesh(mesher.build(), material);
      mesh.castShadow = material !== glass;
      mesh.receiveShadow = material !== glass;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
    }
  }
  for (const g of glows) scene.add(g);
  const forest = new Forest(town.trees, solid, options.nearTrees);
  scene.add(forest.group, buildSteam(vents), buildHalos(haloSpots(town)));
  await progress(0.95);

  return {
    scene,
    forest,
    textures,
    solid,
    snow,
    front,
    setLantern(i, level) {
      (glows[i]!.material as THREE.ShaderMaterial).uniforms.uLevel!.value = level;
    },
  };
}

function buildGlow(l: Lantern, out: Parts): THREE.Mesh {
  const m = new Mesher();
  buildKamakura(l, out, m);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...night, uLevel: { value: 0 }, uFlame: { value: new THREE.Vector3(l.x, l.y + 0.55, l.z) } },
    side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      uniform float uLevel;
      uniform vec3 uFlame;
      ${NIGHT_GLSL}
      void main() {
        float d = length(vP - uFlame);
        float flick = 0.93 + 0.07 * sin(uTime * 9.0 + uFlame.x) * sin(uTime * 5.3);
        float pulse = 0.10 + 0.05 * sin(uTime * 2.2 + uFlame.z);
        float e = mix(pulse, 2.3 * flick, uLevel) / (0.35 + d * d * 0.9);
        vec3 warm = mix(vec3(1.0, 0.40, 0.11), vec3(1.0, 0.66, 0.30), exp(-d * 1.1));
        float grain = 0.86 + 0.28 * texture2D(uNoise, vP.xz * 0.8 + vP.y).g;
        gl_FragColor = vec4(applyFog((warm * e + vec3(0.012, 0.018, 0.032)) * grain, vP), 1.0);
      }`,
  });
  return new THREE.Mesh(m.build(), material);
}

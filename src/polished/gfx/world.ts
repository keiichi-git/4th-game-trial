import * as THREE from 'three';
import { bakeLightmap } from '../core/lightmap';
import type { Town } from '../core/town';
import { sampleHeights } from '../core/world';
import { buildBuilding, GlassMesher, type Parts } from './buildings';
import { Mesher } from './mesher';
import { buildHalos, buildSteam } from './particles';
import { buildFootBridge, buildGuardRails, buildLamp, buildProp, buildQuay, buildRoadBridges, buildWires, haloSpots } from './props';
import { initNight, makeSnowMaterial } from './shading';
import { buildKamakura } from './kamakura';
import { buildSky } from './sky';
import { buildMountains, buildRiver, buildTerrain } from './terrain';
import { makeTownTextures, type TownTextures } from './textures';
import { makeGlassMaterial, makeSolidMaterial } from './townMaterials';
import { Forest } from './trees';

export interface WorldOptions {
  terrainSegments: number;
  nearTrees: number;
  /** 細かな部品を描く距離 */
  fineDistance: number;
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
  updateDetail(x: number, z: number): void;
}

const BLOCK = 48;

/** 町をまとめて組み立てる。stage は段階ごとの時間の記録用 */
export function buildWorld(town: Town, options: WorldOptions, stage: (name: string) => void): WorldScene {
  const scene = new THREE.Scene();
  const heights = sampleHeights();
  initNight(bakeLightmap(town, 1024, heights), heights);
  stage('light');
  const textures = makeTownTextures(options.anisotropy);
  textures.front.sign('12-27', 'plate');
  const solid = makeSolidMaterial(textures.detail);
  const snow = makeSnowMaterial();
  stage('textures');

  scene.add(buildSky(), buildMountains(), buildTerrain(options.terrainSegments), buildRiver());
  stage('terrain');

  // 画面外を描かずに済むよう、48m 四方ごとにまとめる
  const blocks = new Map<string, Parts>();
  const vents: Parts['vents'] = [];
  const block = (x: number, z: number): Parts => {
    const key = `${Math.floor(x / BLOCK)},${Math.floor(z / BLOCK)}`;
    let b = blocks.get(key);
    if (!b) {
      b = { solid: new Mesher(), snow: new Mesher(), glass: new GlassMesher(), fine: new Mesher(), vents };
      blocks.set(key, b);
    }
    return b;
  };
  for (const b of town.buildings) buildBuilding(b, block(b.x, b.z), textures);
  for (const l of town.lamps) buildLamp(l, block(l.x, l.z));
  for (const p of town.props) buildProp(p, block(p.x, p.z), textures);
  for (const f of town.footBridges) buildFootBridge(f, block(f.x, f.z), textures);
  const wide: Parts = { solid: new Mesher(), snow: new Mesher(), glass: new GlassMesher(), fine: new Mesher(), vents };
  buildQuay(wide);
  buildRoadBridges(wide);
  buildGuardRails(town, wide);
  buildWires(town, wide);
  stage('buildings');

  const front = textures.front.build(options.anisotropy);
  const glass = makeGlassMaterial(front, textures.inner);
  const fine: { mesh: THREE.Mesh; x: number; z: number }[] = [];
  for (const [key, part] of blocks) {
    if (part.fine.empty) continue;
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    const mesh = new THREE.Mesh(part.fine.build(), solid);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    fine.push({ mesh, x: (cx + 0.5) * BLOCK, z: (cz + 0.5) * BLOCK });
  }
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
  const kamakura = buildKamakura(town.lanterns, solid);
  scene.add(kamakura.group);
  const forest = new Forest(town.trees, solid, options.nearTrees);
  scene.add(forest.group, buildSteam(vents), buildHalos(haloSpots(town)));
  stage('meshes');

  return {
    scene,
    forest,
    textures,
    solid,
    snow,
    front,
    setLantern: kamakura.setLevel,
    updateDetail(x, z) {
      for (const f of fine) f.mesh.visible = Math.hypot(Math.max(0, Math.abs(f.x - x) - BLOCK / 2), Math.max(0, Math.abs(f.z - z) - BLOCK / 2)) < options.fineDistance;
    },
  };
}

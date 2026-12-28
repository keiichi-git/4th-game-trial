import * as THREE from 'three';
import { carMaterials } from './car';
import { makeKamakuraMaterial } from './kamakura';
import { makeSnowMaterial, MOON_COLOR } from './shading';
import { makeSkyMaterial } from './sky';
import { makeGroundMaterial, makeMountainMaterial, makeRiverMaterial } from './terrain';
import { makeGlassMaterial, makeSolidMaterial } from './townMaterials';
import { makeLeafMaterial } from './trees';

/**
 * ready はすでに出来ている部品（雪・雪煙など）で、そのまま一緒に翻訳へ回す。
 * 重い描画プログラム（シェーダー）の翻訳を、町を組み立て始める前に GPU 側へ頼んでおく。
 * 翻訳は別の処理系で進むので、CPU が地形や建物を作っている時間とそのまま重ねられる。
 * 同じ中身の素材は three.js の中でプログラムを共有するため、本番の素材ではもう翻訳が起きない。
 */
export function warmUp(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, carShadow: boolean, env: THREE.Texture, ready: readonly THREE.Object3D[]): void {
  const scene = new THREE.Scene();
  // プログラムは灯りの数と影の有無で変わるので、本番と同じ構成にそろえる
  const moon = new THREE.DirectionalLight(MOON_COLOR, 1);
  moon.castShadow = true;
  const headlight = new THREE.SpotLight(0xffffff, 1);
  headlight.castShadow = carShadow;
  headlight.map = new THREE.Texture();
  scene.add(moon, headlight);

  // 頂点と法線の有無でもプログラムが変わるので、中身のない配列だけ付けておく
  const empty = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) empty.setAttribute(name, new THREE.Float32BufferAttribute([], 3));
  const add = (material: THREE.Material, receiveShadow: boolean): void => {
    const mesh = new THREE.Mesh(empty, material);
    mesh.receiveShadow = receiveShadow;
    scene.add(mesh);
  };
  const addInstanced = (material: THREE.Material, receiveShadow: boolean): void => {
    const mesh = new THREE.InstancedMesh(empty, material, 1);
    mesh.receiveShadow = receiveShadow;
    scene.add(mesh);
  };
  const solid = makeSolidMaterial(null);
  const leaf = makeLeafMaterial();
  add(makeGroundMaterial(), true);
  add(solid, true);
  add(makeSnowMaterial(), true);
  add(makeGlassMaterial(null, null), false);
  add(makeMountainMaterial(), false);
  add(makeSkyMaterial(), false);
  add(makeRiverMaterial(), false);
  addInstanced(solid, true);
  addInstanced(solid, false);
  addInstanced(leaf, true);
  addInstanced(leaf, false);
  addInstanced(makeKamakuraMaterial(), true);

  const car = carMaterials(env);
  add(car.paint, true);
  add(car.glass, false);
  add(car.chrome, false);
  scene.add(...ready);

  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.compile(scene, new THREE.PerspectiveCamera());
  renderer.setRenderTarget(before);
  // ためずにすぐ GPU 側へ渡す
  renderer.getContext().flush();
}

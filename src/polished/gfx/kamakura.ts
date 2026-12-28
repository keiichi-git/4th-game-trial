import * as THREE from 'three';
import { ellipsoid, smax, smin } from '../core/carShape';
import { noise2 } from '../core/noise';
import { meshField } from '../core/surfaceNets';
import type { Lantern } from '../core/town';
import { Mesher, type Surface } from './mesher';
import { buildHalos } from './particles';
import { patchNight } from './shading';
import { DETAIL } from './textures';

/** かまくら（入口は +x）。厚い雪の壁をくり抜いた形を距離関数で作る */
function kamakuraDistance(x: number, y: number, z: number): number {
  const lump = noise2(x * 1.7 + 9, y * 1.9 + z * z * 0.6, 7) * 0.07 + noise2(x * 4.1, y * 4.3 + z * z, 8) * 0.018;
  let d = ellipsoid(x, y + 0.1, z, 1.62, 1.88, 1.62) - lump;
  // 入口のまわりに寄せた雪と、裾の広がり
  d = smin(d, ellipsoid(x - 1.25, y - 0.1, Math.abs(z) - 0.82, 0.42, 0.42, 0.34) - lump, 0.3);
  d = smin(d, ellipsoid(x, y + 0.05, z, 2.0, 0.34, 1.95), 0.35);
  const room = ellipsoid(x, y - 0.12, z, 1.12, 1.22, 1.12);
  // 上が丸い入口の穴
  const arch = Math.max(Math.hypot(z, Math.max(0, y - 0.62)) - 0.5, -x);
  return smax(d, -smin(room, arch, 0.12), 0.1);
}

export function buildKamakura(lanterns: readonly Lantern[], solid: THREE.Material): { group: THREE.Group; setLevel(i: number, level: number): void } {
  const mesh = meshField(kamakuraDistance, { x0: -2.15, y0: -0.3, sizeX: 4.4, sizeY: 2.25, halfZ: 2.2, cell: 0.085 });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  const level = new THREE.InstancedBufferAttribute(new Float32Array(lanterns.length), 1);
  g.setAttribute('aLevel', level);

  const material = makeKamakuraMaterial();
  // 目印：入口脇の竿に下げた紙灯籠。ともる前は雪明かりのような青白さ、ともると暖かい色に変わる
  const pole = new Mesher();
  const bamboo: Surface = { color: new THREE.Color(0x6d5a34), rough: 0.6, snow: 0.8 };
  pole.rod([1.25, -0.5, 1.75], [1.33, 2.75, 1.72], 0.032, 7, bamboo, 0.022);
  pole.rod([1.33, 2.72, 1.72], [1.95, 2.62, 1.6], 0.018, 5, bamboo, 0.012);
  pole.rod([1.92, 2.62, 1.6], [1.92, 2.5, 1.6], 0.008, 4, bamboo);
  for (const y of [1.93, 2.46]) pole.box(1.92, y, 1.6, 0.3, 0.035, 0.3, bamboo);
  const shade = new Mesher();
  shade.at(1.92, 1.96, 1.6);
  shade.lathe([[0.1, 0], [0.15, 0.06], [0.17, 0.25], [0.15, 0.44], [0.1, 0.5]], 14, { color: new THREE.Color(0xffffff) });
  shade.pop();
  const poles = new THREE.InstancedMesh(pole.build(), solid, lanterns.length);
  const shades = new THREE.InstancedMesh(shade.build(), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }), lanterns.length);
  const halo = buildHalos(lanterns.map((l) => {
    const a = l.yaw - Math.PI / 2;
    return { x: l.x + Math.cos(a) * 1.92 + Math.sin(a) * 1.6, y: l.y + 2.2, z: l.z - Math.sin(a) * 1.92 + Math.cos(a) * 1.6, size: 2.6, color: [1, 1, 1] as const };
  }));
  const haloColor = (halo.geometry as THREE.BufferGeometry).getAttribute('aColor') as THREE.InstancedBufferAttribute;

  const domes = new THREE.InstancedMesh(g, material, lanterns.length);

  // 中の台・火鉢・座布団、入口脇のつらら灯籠
  const m = new Mesher();
  const wood: Surface = { color: new THREE.Color(0x6a452c), layer: DETAIL.wood, rough: 0.8, snow: 0 };
  m.box(-0.3, -0.05, 0, 0.5, 0.36, 0.8, wood);
  m.at(-0.25, 0.31, 0);
  m.lathe([[0.1, 0], [0.13, 0.04], [0.13, 0.2], [0.11, 0.24]], 14, { color: new THREE.Color(0xc8b28a), rough: 0.5 });
  m.pop();
  for (const s of [-1, 1]) {
    m.at(-0.3, 0.31, s * 0.27);
    m.lathe([[0.035, 0], [0.05, 0.05], [0.045, 0.07]], 10, { color: new THREE.Color(0x35506e), rough: 0.4 });
    m.pop();
  }
  const things = new THREE.InstancedMesh(m.build(), solid, lanterns.length);

  const flameMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const flame = new Mesher();
  flame.at(-0.25, 0.44, 0);
  flame.lathe([[0.001, 0], [0.045, 0.05], [0.05, 0.1], [0.025, 0.18], [0.001, 0.25]], 10, { color: new THREE.Color(0xffffff) });
  flame.pop();
  const flames = new THREE.InstancedMesh(flame.build(), flameMaterial, lanterns.length);
  const group = new THREE.Group();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const setLevel = (i: number, value: number): void => {
    level.setX(i, value);
    level.needsUpdate = true;
    flames.setColorAt(i, color.setRGB(0.3 + 11 * value, 0.09 + 5.2 * value, 0.02 + 1.5 * value));
    flames.instanceColor!.needsUpdate = true;
    const mixed = (cold: number, warm: number): number => cold + (warm - cold) * value;
    shades.setColorAt(i, color.setRGB(mixed(0.26, 4.6), mixed(0.6, 2.1), mixed(1.35, 0.6)));
    shades.instanceColor!.needsUpdate = true;
    haloColor.setXYZ(i, mixed(0.13, 1.5), mixed(0.3, 0.78), mixed(0.7, 0.3));
    haloColor.needsUpdate = true;
  };
  lanterns.forEach((l, i) => {
    matrix.makeRotationY(l.yaw - Math.PI / 2).setPosition(l.x, l.y, l.z);
    for (const o of [domes, things, flames, poles, shades]) o.setMatrixAt(i, matrix);
    setLevel(i, 0);
  });
  domes.castShadow = domes.receiveShadow = things.receiveShadow = true;
  poles.castShadow = true;
  group.add(halo);
  for (const o of [domes, things, flames, poles, shades]) {
    o.computeBoundingSphere();
    group.add(o);
  }
  return { group, setLevel };
}

export function makeKamakuraMaterial(): THREE.MeshStandardMaterial {
  return patchNight(new THREE.MeshStandardMaterial({ roughness: 0.93 }), {
    key: 'kamakura',
    vertexHead: 'attribute float aLevel; varying float vLevel; varying vec3 vL; varying vec3 vLN;',
    vertexBody: 'vLevel = aLevel; vL = position; vLN = normal;',
    head: 'varying float vLevel; varying vec3 vL; varying vec3 vLN;',
    surface: /* glsl */ `
      diffuseColor.rgb = vec3(0.83, 0.88, 0.95);
      wN = snowNormal(vWPos, wN, 0.7 * smoothstep(40.0, 5.0, wDist) + 0.1);
      float room = smoothstep(1.50, 1.25, length(vL * vec3(1.0, 0.92, 1.0))) * smoothstep(-0.1, 0.3, dot(normalize(vLN), normalize(vec3(-0.25, 0.5, 0.0) - vL)));
      moonShade = 1.0 - room * 0.75;`,
    light: /* glsl */ `
      vec3 flame = vec3(-0.25, 0.62, 0.0);
      vec3 to = flame - vL;
      float d = length(to);
      float flick = 0.93 + 0.07 * sin(uTime * 9.0 + vWPos.x * 0.01) * sin(uTime * 5.3);
      float ember = 0.05 + 0.03 * sin(uTime * 2.2);
      float power = mix(ember, 1.0, vLevel) * flick;
      vec3 warm = mix(vec3(1.0, 0.36, 0.09), vec3(1.0, 0.62, 0.26), exp(-d * 0.8));
      float face = max(0.0, dot(normalize(vLN), to / d) * 0.8 + 0.2);
      float inner = room;
      extra += warm * power * face * 3.0 / (0.25 + d * d) * max(inner, step(0.2, vL.x) * 0.55);
      // 雪の壁を透ける淡い光
      extra += vec3(1.0, 0.42, 0.15) * power * 0.16 * smoothstep(2.0, 0.2, vL.y) * (1.0 - inner);
      float lit = lum(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + extra);
      extra += snowGlint(vWPos, wV, wDist) * lit * 7.0;`,
  });
}

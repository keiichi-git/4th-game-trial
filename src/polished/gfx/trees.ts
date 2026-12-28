import * as THREE from 'three';
import { makeRng } from '../core/noise';
import type { Tree } from '../core/town';
import { Mesher, type Surface, type V3 } from './mesher';
import { patchNight } from './shading';
import { DETAIL, makeFrondTexture } from './textures';

const CELL = 40;

interface Detail {
  branches: number;
  segments: number;
  widen: number;
}

/** 雪をかぶった杉。枝 1 本ごとに、重みで垂れた「へ」の字断面の葉を付ける */
function cedar(seed: number, detail: Detail): { leaves: THREE.BufferGeometry; trunk: Mesher } {
  const rng = makeRng(seed);
  const H = 12.5 + rng() * 2;
  const trunk = new Mesher();
  const bark: Surface = { color: new THREE.Color(0x5a4336), layer: DETAIL.bark, rough: 0.95, snow: 0.4 };
  trunk.cylinder(0.24, 0.03, -0.6, H - 0.3, detail.segments > 2 ? 7 : 4, bark, false);

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const { branches, segments, widen } = detail;
  for (let i = 0; i < branches; i++) {
    const t = (i + 0.5) / branches;
    // 下枝ほど間隔を広く、梢は密に
    const y = 1.5 + (H - 1.9) * t ** 0.92;
    const f = (y - 1.5) / (H - 1.5);
    const crown = Math.min(1, (f + 0.05) * 7) * (1 - f) ** 0.8;
    const len = (2.75 * crown + 0.42) * (0.78 + rng() * 0.44);
    const a = i * 2.39996 + rng() * 0.5;
    const rise = 0.34 - (1 - f) * 0.42 + (rng() - 0.5) * 0.16;
    const sag = 0.17 + (1 - f) * 0.12 + rng() * 0.08;
    const half = (0.27 * len + 0.17) * widen;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const base = position.length / 3;
    for (let k = 0; k <= segments; k++) {
      const u = k / segments;
      const r = 0.05 + u * len;
      const cy = y + rise * r - (sag * r * r) / Math.max(0.8, len * 0.62);
      const w = half * (u < 0.35 ? 0.62 + u * 1.1 : 1);
      for (const s of [-1, 0, 1]) {
        const px = dx * r - dz * s * w;
        const pz = dz * r + dx * s * w;
        const py = cy - Math.abs(s) * w * 0.52;
        position.push(px, py, pz);
        // 房全体が丸く見えるよう、幹から外向きと上向きを混ぜた法線にする
        const nx = dx * 0.55 - dz * s * 0.5;
        const nz = dz * 0.55 + dx * s * 0.5;
        const l = Math.hypot(nx, 0.85, nz);
        normal.push(nx / l, 0.85 / l, nz / l);
        uv.push(0.5 + s * 0.5, 0.02 + u * 0.96);
      }
    }
    for (let k = 0; k < segments; k++) {
      const p = base + k * 3;
      for (const o of [0, 1]) index.push(p + o, p + o + 1, p + o + 4, p + o, p + o + 4, p + o + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return { leaves: g, trunk };
}

/** 葉を落とした広葉樹。枝の上側だけに細く雪が積もる */
function bareTree(seed: number, depth: number): THREE.BufferGeometry {
  const rng = makeRng(seed);
  const m = new Mesher();
  const bark: Surface = { color: new THREE.Color(0x4a3c34), layer: DETAIL.bark, rough: 0.95, snow: 1 };
  const snow: Surface = { color: new THREE.Color(0xd4dcea), rough: 0.95, snow: 0 };
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, level: number): void => {
    let p = from;
    const d = dir.clone();
    const parts = level === 0 ? 3 : level < depth ? 2 : 1;
    for (let i = 0; i < parts; i++) {
      d.x += (rng() - 0.5) * 0.3;
      d.z += (rng() - 0.5) * 0.3;
      d.y += level > 0 ? 0.08 : 0;
      d.normalize();
      const q = p.clone().addScaledVector(d, len / parts);
      const r0 = r * (1 - (i / parts) * 0.35);
      const r1 = r * (1 - ((i + 1) / parts) * 0.35);
      const a: V3 = [p.x, p.y, p.z];
      const b: V3 = [q.x, q.y, q.z];
      m.rod(a, b, r0, level < 2 ? 6 : 3, bark, r1);
      if (level > 0 && d.y < 0.9) {
        const lift = r0 * 0.55 + 0.012;
        m.rod([a[0], a[1] + lift, a[2]], [b[0], b[1] + lift, b[2]], r0 * 0.8 + 0.014, 4, snow, r1 * 0.8 + 0.01);
      }
      p = q;
      if (level < depth && (i > 0 || level > 0)) {
        const n = level === 0 || level === depth - 1 ? 3 : 2;
        for (let k = 0; k < n; k++) {
          const az = rng() * Math.PI * 2;
          const side = new THREE.Vector3(Math.cos(az), 0.05 + rng() * 0.4, Math.sin(az));
          grow(p, side.multiplyScalar(0.85).add(d.clone().multiplyScalar(0.5)).normalize(), len * (0.52 + rng() * 0.18), r1 * 0.58, level + 1);
        }
      }
    }
  };
  grow(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, 1, 0), 4.6, 0.17, 0);
  return m.build();
}

export class Forest {
  readonly group = new THREE.Group();
  private cells: { x: number; z: number; near: THREE.Object3D; far: THREE.Object3D; distant: THREE.Object3D }[] = [];

  constructor(trees: readonly Tree[], solid: THREE.Material, private nearDistance: number) {
    const leaf = makeLeafMaterial();
    const near = [11, 23, 37].map((s) => cedar(s, { branches: 128, segments: 3, widen: 1 }));
    const far = [11, 23, 37].map((s) => cedar(s, { branches: 46, segments: 2, widen: 1.6 }));
    const distant = [11, 23, 37].map((s) => cedar(s, { branches: 24, segments: 1, widen: 2.3 }).leaves);
    const nearTrunk = near.map((n) => n.trunk.build());
    const farTrunk = far.map((n) => n.trunk.build());
    const bareNear = [5, 6].map((s) => bareTree(s, 3));
    const bareFar = [5, 6].map((s) => bareTree(s, 2));

    const map = new Map<string, Tree[]>();
    for (const t of trees) {
      const key = `${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    let n = 0;
    for (const [key, list] of map) {
      const [cx, cz] = key.split(',').map(Number) as [number, number];
      const v = n++ % 3;
      const cedars = list.filter((t) => !t.bare);
      const bares = list.filter((t) => t.bare);
      const nearGroup = new THREE.Group();
      const farGroup = new THREE.Group();
      const distantGroup = new THREE.Group();
      if (cedars.length) {
        nearGroup.add(instances(near[v]!.leaves, leaf, cedars, true), instances(nearTrunk[v]!, solid, cedars, true));
        farGroup.add(instances(far[v]!.leaves, leaf, cedars, false), instances(farTrunk[v]!, solid, cedars, false));
        distantGroup.add(instances(distant[v]!, leaf, cedars, false));
      }
      if (bares.length) {
        nearGroup.add(instances(bareNear[v % 2]!, solid, bares, true));
        farGroup.add(instances(bareFar[v % 2]!, solid, bares, false));
      }
      this.group.add(nearGroup, farGroup, distantGroup);
      this.cells.push({ x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL, near: nearGroup, far: farGroup, distant: distantGroup });
    }
  }

  update(x: number, z: number): void {
    for (const c of this.cells) {
      const d = Math.hypot(Math.max(0, Math.abs(c.x - x) - CELL / 2), Math.max(0, Math.abs(c.z - z) - CELL / 2));
      // 行き来でぱたつかないよう、切り替え距離に幅を持たせる
      const near = d < this.nearDistance + (c.near.visible ? 6 : 0);
      c.near.visible = near;
      const middle = d < 125 + (c.far.visible ? 8 : 0);
      c.far.visible = !near && middle;
      c.distant.visible = !near && !middle;
    }
  }
}

function instances(g: THREE.BufferGeometry, material: THREE.Material, trees: readonly Tree[], shadow: boolean): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(g, material, trees.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  trees.forEach((t, i) => {
    const lean = Math.sin(t.x * 3.1 + t.z) * 0.035;
    q.setFromEuler(e.set(lean, t.yaw, lean * 0.7));
    const wide = 0.9 + 0.2 * Math.abs(Math.sin(t.z * 7.7));
    m.compose(p.set(t.x, t.y, t.z), q, s.set(t.scale * wide, t.scale * (1.06 - (wide - 1) * 0.6), t.scale * wide));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = shadow;
  mesh.computeBoundingSphere();
  return mesh;
}

export function makeLeafMaterial(): THREE.MeshStandardMaterial {
  return patchNight(
    new THREE.MeshStandardMaterial({ map: makeFrondTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.95, alphaToCoverage: true }),
    {
      key: 'frond',
      surface: /* glsl */ `
        wN = normalize(vWNrm);
        // 裏から見上げた枝は、雪でなく影になった葉が見える
        float under = gl_FrontFacing ? 0.0 : 1.0;
        float white = smoothstep(0.12, 0.6, lum(diffuseColor.rgb));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.030, 0.046, 0.040), under * 0.82);
        diffuseColor.rgb = mix(diffuseColor.rgb * 1.15, diffuseColor.rgb, white);
        moonShade = mix(0.55, 1.0, white);`,
    },
  );
}

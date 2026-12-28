import { smoothstep } from './noise';
import { toWorld, type Town } from './town';
import { sampleHeights, WORLD_HALF, type HeightGrid } from './world';

/**
 * 動かない灯り（ガス灯・窓・ナイター照明など数百個）を、真上から見た 1 枚の光の地図に焼き込む。
 * 実行時のライト数を増やさずに、すべての灯りが雪や壁や車を照らせるようにするため。
 * RGB＝灯りの明るさ、A＝建物や木の足元の暗がり（1 で遮りなし）。
 */
export interface Lightmap {
  size: number;
  /** 1 テクセルの大きさ（m） */
  texel: number;
  data: Float32Array;
}

const HEIGHTS: Record<string, number> = { gas: 3.3, street: 5.6, ski: 9, window: 4, vending: 3, toro: 1.5 };
export const lampHeadHeight = (kind: string): number => HEIGHTS[kind] ?? 4;

export function bakeLightmap(town: Town, size = 1024, heights: HeightGrid = sampleHeights()): Lightmap {
  const texel = (WORLD_HALF * 2) / size;
  const data = new Float32Array(size * size * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 1;
  const index = (v: number): number => Math.floor((v + WORLD_HALF) / texel);

  // 遮蔽判定用に、建物を面積どおりのマスクへ
  const solid = new Uint16Array(size * size);
  const walls: { x: number; z: number; r: number }[] = [];
  town.buildings.forEach((b, n) => {
    const r = Math.hypot(b.width, b.depth) / 2;
    walls.push({ x: b.x, z: b.z, r });
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    for (let j = index(b.z - r); j <= index(b.z + r); j++) {
      for (let i = index(b.x - r); i <= index(b.x + r); i++) {
        if (i < 0 || j < 0 || i >= size || j >= size) continue;
        const dx = (i + 0.5) * texel - WORLD_HALF - b.x;
        const dz = (j + 0.5) * texel - WORLD_HALF - b.z;
        if (Math.abs(dx * c - dz * s) < b.width / 2 - 0.35 && Math.abs(dx * s + dz * c) < b.depth / 2 - 0.35) {
          solid[j * size + i] = n + 1;
        }
      }
    }
  });

  for (const lamp of town.lamps) {
    const h = lampHeadHeight(lamp.kind);
    const head = lamp.y + h;
    const radius = Math.min(46, Math.sqrt(lamp.power / 0.012));
    const i0 = Math.max(0, index(lamp.x - radius));
    const i1 = Math.min(size - 1, index(lamp.x + radius));
    const j0 = Math.max(0, index(lamp.z - radius));
    const j1 = Math.min(size - 1, index(lamp.z + radius));
    // 光の届く範囲に建物がなければ、遮りは調べなくてよい
    const shaded = walls.some((b) => Math.hypot(b.x - lamp.x, b.z - lamp.z) < radius + b.r);
    const sloped = lamp.kind === 'ski' || lamp.kind === 'street';
    for (let j = j0; j <= j1; j++) {
      const z = (j + 0.5) * texel - WORLD_HALF;
      for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) * texel - WORLD_HALF;
        const dx = x - lamp.x;
        const dz = z - lamp.z;
        const r2 = dx * dx + dz * dz;
        if (r2 > radius * radius) continue;
        const d = Math.sqrt(r2);
        const dy = sloped ? Math.max(1.2, head - heights.at(x, z)) : Math.max(1, h - Math.max(0, d - 14) * 0.02);
        const d2 = d * d + dy * dy;
        let e = (lamp.power * (dy + 0.9)) / (d2 * Math.sqrt(d2) + 1);
        e *= smoothstep(radius, radius * 0.55, d);
        if (e < 0.002) continue;
        // 建物の向こう側へは光を通さない
        const steps = shaded ? Math.min(24, Math.ceil(d / 1.1)) : 0;
        let blocked = 0;
        const own = solid[j * size + i];
        for (let k = 1; k < steps; k++) {
          const t = k / steps;
          const at = solid[index(lamp.z + dz * t) * size + index(lamp.x + dx * t)]!;
          if (at && at !== own) blocked++;
        }
        if (blocked) e *= Math.max(0.06, 1 - blocked * 0.34);
        const o = (j * size + i) * 4;
        data[o]! += e * lamp.color[0];
        data[o + 1]! += e * lamp.color[1];
        data[o + 2]! += e * lamp.color[2];
      }
    }
  }

  const darken = (x: number, z: number, r: number, amount: number): void => {
    for (let j = Math.max(0, index(z - r)); j <= Math.min(size - 1, index(z + r)); j++) {
      for (let i = Math.max(0, index(x - r)); i <= Math.min(size - 1, index(x + r)); i++) {
        const dx = (i + 0.5) * texel - WORLD_HALF - x;
        const dz = (j + 0.5) * texel - WORLD_HALF - z;
        const d = Math.sqrt(dx * dx + dz * dz);
        const o = (j * size + i) * 4 + 3;
        data[o] = data[o]! * (1 - amount * smoothstep(r, r * 0.15, d));
      }
    }
  };
  for (const t of town.trees) darken(t.x, t.z, t.bare ? 1.2 : 3.1 * t.scale + 0.6, t.bare ? 0.25 : 0.62);
  for (const b of town.buildings) {
    const r = 2.6;
    for (let j = index(b.z - b.width); j <= index(b.z + b.width); j++) {
      for (let i = index(b.x - b.width); i <= index(b.x + b.width); i++) {
        if (i < 0 || j < 0 || i >= size || j >= size) continue;
        const dx = (i + 0.5) * texel - WORLD_HALF - b.x;
        const dz = (j + 0.5) * texel - WORLD_HALF - b.z;
        const c = Math.cos(b.yaw);
        const s = Math.sin(b.yaw);
        const ex = Math.max(0, Math.abs(dx * c - dz * s) - b.width / 2);
        const ez = Math.max(0, Math.abs(dx * s + dz * c) - b.depth / 2);
        const o = (j * size + i) * 4 + 3;
        data[o] = data[o]! * (0.42 + 0.58 * smoothstep(-0.2, r, Math.hypot(ex, ez)));
      }
    }
  }
  return { size, texel, data };
}

/** 任意地点の光（双線形補間なしの簡易版）。車やカメラの露出計算に使う。 */
export function sampleLight(map: Lightmap, x: number, z: number): [number, number, number, number] {
  const i = Math.floor((x + WORLD_HALF) / map.texel);
  const j = Math.floor((z + WORLD_HALF) / map.texel);
  if (i < 0 || j < 0 || i >= map.size || j >= map.size) return [0, 0, 0, 1];
  const o = (j * map.size + i) * 4;
  return [map.data[o]!, map.data[o + 1]!, map.data[o + 2]!, map.data[o + 3]!];
}

/** 街灯の柱の上端の位置（道路側へ張り出した灯具） */
export function lampHead(lamp: { x: number; y: number; z: number; yaw: number; kind: string }): { x: number; y: number; z: number } {
  const reach = lamp.kind === 'street' ? 1.35 : 0;
  const p = toWorld(lamp, 0, reach);
  return { x: p.x, y: lamp.y + lampHeadHeight(lamp.kind), z: p.z };
}

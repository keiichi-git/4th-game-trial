import { describe, expect, it } from 'vitest';
import { buildColliders, resolveCollisions } from '../../src/baseline/core/collision';
import { generateTown, isOnRoad, ROAD_END, ROAD_LINES, ROAD_WIDTH } from '../../src/baseline/core/town';
import { createVehicle } from '../../src/baseline/core/vehicle';

const town = generateTown();
const seeds = [1, 2, 3, 20, 99, 1234];

/** 軸平行な矩形（中心と半幅）が道路と重なるか */
function overlapsRoad(x: number, z: number, hw: number, hd: number): boolean {
  const half = ROAD_WIDTH / 2;
  return ROAD_LINES.some(
    (r) =>
      // z 方向に伸びる道路（x = r）
      (Math.abs(x - r) < half + hw && Math.abs(z) < ROAD_END + hd) ||
      // x 方向に伸びる道路（z = r）
      (Math.abs(z - r) < half + hd && Math.abs(x) < ROAD_END + hw),
  );
}

describe('町の生成', () => {
  it('同じシードなら同じ町になり、違うシードなら変わる', () => {
    expect(generateTown(5)).toEqual(generateTown(5));
    expect(generateTown(5).houses).not.toEqual(generateTown(6).houses);
  });

  it('道路の中央は道路、区画の中と町の外は道路ではない', () => {
    expect(isOnRoad(0, 10)).toBe(true);
    expect(isOnRoad(20, 46)).toBe(true);
    expect(isOnRoad(23, 23)).toBe(false);
    expect(isOnRoad(0, ROAD_END + 1)).toBe(false);
  });

  it('家は幅を考慮しても道路にはみ出さない', () => {
    for (const seed of seeds) {
      for (const h of generateTown(seed).houses) {
        expect(overlapsRoad(h.x, h.z, h.w / 2, h.d / 2)).toBe(false);
      }
    }
  });

  it('街灯は道路に出ていない', () => {
    for (const l of town.lamps) expect(overlapsRoad(l.x, l.z, 0.2, 0.2)).toBe(false);
  });

  it('木（外周の森を含む）は太さを考慮しても道路に出ていない', () => {
    for (const seed of seeds) {
      for (const t of generateTown(seed).trees) {
        const r = 0.45 * t.scale;
        expect(overlapsRoad(t.x, t.z, r, r)).toBe(false);
      }
    }
  });

  it('結晶とスポーン地点は道路上にあり、障害物と重ならない', () => {
    for (const seed of seeds) {
      const t = generateTown(seed);
      const colliders = buildColliders(t);
      expect(t.crystals.length).toBeGreaterThan(0);
      for (const p of [t.spawn, ...t.crystals]) {
        expect(isOnRoad(p.x, p.z)).toBe(true);
        const car = createVehicle(p.x, p.z, 0);
        expect(resolveCollisions(car, colliders).state).toEqual(car);
      }
    }
  });
});

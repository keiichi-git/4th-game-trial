import { describe, expect, it } from 'vitest';
import { LOOKOUT_S, nearestRoad, RIVER_HALF, riverZ, roadAt, roads, surfaceHeight, terrainHeight } from '../../src/polished/core/world';

const loop = roads[0]!;

describe('world', () => {
  it('環状路は閉じている', () => {
    const a = loop.samples[0]!;
    const b = loop.samples.at(-1)!;
    expect(loop.closed).toBe(true);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.01);
    expect(Math.abs(a.h - b.h)).toBeLessThan(0.01);
    expect(roadAt(loop, loop.length + 10).x).toBeCloseTo(roadAt(loop, 10).x, 6);
  });

  it.each(roads)('$id の勾配は 18% 以下', (road) => {
    let max = 0;
    for (let i = 1; i < road.samples.length; i++) {
      const a = road.samples[i - 1]!;
      const b = road.samples[i]!;
      max = Math.max(max, Math.abs(b.h - a.h) / Math.hypot(b.x - a.x, b.z - a.z));
    }
    expect(max).toBeLessThanOrEqual(0.18);
  });

  it.each(roads)('$id の中心線上では nearestRoad の edge が負', (road) => {
    for (let s = 0; s < road.length; s += 2) {
      const p = roadAt(road, s);
      expect(nearestRoad(p.x, p.z)!.edge).toBeLessThan(0);
    }
  });

  it('川と交わる所は橋になっている', () => {
    const over = roads.flatMap((r) => r.samples.filter((p) => Math.abs(p.z - riverZ(p.x)) < RIVER_HALF));
    expect(over.length).toBeGreaterThan(0);
    for (const p of over) {
      expect(p.bridge).toBe(true);
      expect(nearestRoad(p.x, p.z)!.bridge).toBe(true);
    }
  });

  it.each(roads)('$id を 0.1m ずつ進んで路面の段差が 0.12m 未満', (road) => {
    for (const offset of [-1.45, 0, 1.45]) {
      let prev: number | null = null;
      let worst = { d: 0, s: 0 };
      for (let s = 0; s <= road.length; s += 0.1) {
        const p = roadAt(road, s);
        const h = surfaceHeight(p.x + p.tz * offset, p.z - p.tx * offset);
        if (prev !== null && Math.abs(h - prev) > worst.d) worst = { d: Math.abs(h - prev), s };
        prev = h;
      }
      expect(worst.d, `offset=${offset} s=${worst.s.toFixed(1)}`).toBeLessThan(0.12);
    }
  });

  it('LOOKOUT_S は環状路の最も南の点', () => {
    const p = roadAt(loop, LOOKOUT_S);
    expect(p.z).toBeCloseTo(Math.max(...loop.samples.map((q) => q.z)), 3);
  });

  it('道を探すのをやめる距離の境目で、地面に段差ができない', () => {
    const step = 0.25;
    let worst = 0;
    let borders = 0;
    for (let x = -300; x < 300; x += 1) {
      for (let z = -300; z < 300; z += step) {
        if (!nearestRoad(x, z) === !nearestRoad(x, z + step)) continue;
        borders++;
        worst = Math.max(worst, Math.abs(terrainHeight(x, z) - terrainHeight(x, z + step)));
      }
    }
    expect(borders).toBeGreaterThan(100);
    // 0.25m 進む間の、もとの斜面による高低差だけが残る
    expect(worst).toBeLessThan(0.3);
  });
});

import { describe, expect, it } from 'vitest';
import {
  fieldEdge,
  icePatches,
  nearestRoad,
  roadAt,
  roads,
  snowFields,
  surfaceAt,
  surfaceType,
  type Road,
  type SnowField,
  type SurfaceMix,
} from '../../src/polished/core/world';

const loop = roads[0]!;

/** 中心線から左(+)・右(-)へ off だけ離れた点 */
const beside = (road: Road, s: number, off: number): [number, number] => {
  const p = roadAt(road, s);
  return [p.x + p.tz * off, p.z - p.tx * off];
};

const onIce = (s: number): boolean => icePatches.some(([a, b]) => s > a - 6 && s < b + 6);
const nearField = (x: number, z: number): boolean => snowFields.some((f) => fieldEdge(f, x, z) < 6);

/** 橋・凍った区間・雪原のいずれでもない、ふつうの道の地点 */
const plainStations = (road: Road): number[] => {
  const list: number[] = [];
  for (let s = 6; s < road.length - 6; s += 4) {
    const p = roadAt(road, s);
    const hit = nearestRoad(p.x, p.z)!;
    if (hit.bridge || hit.road !== road || (road.id === 'loop' && onIce(s)) || nearField(p.x, p.z)) continue;
    list.push(s);
  }
  return list;
};

/** 雪原の中の格子点 */
const inside = (f: SnowField, depth: number): [number, number][] => {
  const list: [number, number][] = [];
  for (let x = Math.min(f.ax, f.bx) - f.r; x <= Math.max(f.ax, f.bx) + f.r; x += 2) {
    for (let z = Math.min(f.az, f.bz) - f.r; z <= Math.max(f.az, f.bz) + f.r; z += 2) {
      if (fieldEdge(f, x, z) < depth) list.push([x, z]);
    }
  }
  return list;
};

const inRange = (m: SurfaceMix): boolean => m.powder >= 0 && m.powder <= 1 && m.ice >= 0 && m.ice <= 1;

describe('surface', () => {
  it.each(roads)('$id の中央は、凍った所を除けば圧雪', (road) => {
    const list = plainStations(road);
    expect(list.length).toBeGreaterThan(30);
    for (const s of list) expect(surfaceType(...beside(road, s, 0)), `s=${s}`).toBe('packed');
  });

  it.each(roads)('$id の路肩のすぐ内側はふかふかの新雪', (road) => {
    for (const s of plainStations(road)) {
      for (const side of [1, -1]) {
        const [x, z] = beside(road, s, side * (roadAt(road, s).w - 0.4));
        // 道が合流する所は、別の道の中央寄りになるので除く
        if (nearestRoad(x, z)!.roadEdge < -0.7) continue;
        expect(surfaceType(x, z), `s=${s} side=${side}`).toBe('powder');
      }
    }
  });

  it('橋の中央は氷', () => {
    let count = 0;
    for (const road of roads) {
      for (let s = 0; s < road.length; s += 1) {
        const [x, z] = beside(road, s, 0);
        if (!nearestRoad(x, z)!.bridge) continue;
        count++;
        expect(surfaceType(x, z), `${road.id} s=${s}`).toBe('ice');
      }
    }
    expect(count).toBeGreaterThan(5);
  });

  it('凍った区間の真ん中は氷', () => {
    expect(icePatches.length).toBeGreaterThan(0);
    for (const [a, b] of icePatches) {
      expect(b - a).toBeGreaterThan(8);
      expect(surfaceType(...beside(loop, (a + b) / 2, 0)), `${a.toFixed(0)}-${b.toFixed(0)}`).toBe('ice');
    }
  });

  it('雪原の中はどこも走れて（edge<0）、真ん中は新雪', () => {
    for (const f of snowFields) {
      const points = inside(f, -1);
      expect(points.length, f.name).toBeGreaterThan(50);
      for (const [x, z] of points) {
        const hit = nearestRoad(x, z)!;
        expect(hit.edge, `${f.name} (${x},${z})`).toBeLessThan(0);
        // 道と重なる所は道の路面のまま
        if (hit.roadEdge > 0) expect(surfaceType(x, z), `${f.name} (${x},${z})`).toBe('powder');
      }
      expect(surfaceType((f.ax + f.bx) / 2, (f.az + f.bz) / 2), f.name).toBe('powder');
    }
  });

  it('路面の混ざり具合は 0〜1 で、道を横切っても段差なく変わる', () => {
    const stations = [...plainStations(loop).filter((_, i) => i % 6 === 0), ...icePatches.map(([a, b]) => (a + b) / 2)];
    for (const s of stations) {
      const w = roadAt(loop, s).w;
      let prev: SurfaceMix | null = null;
      for (let off = -w - 1; off <= w + 1; off += 0.05) {
        const m = surfaceAt(...beside(loop, s, off));
        expect(inRange(m), `s=${s} off=${off.toFixed(2)}`).toBe(true);
        if (prev) {
          expect(Math.abs(m.powder - prev.powder), `powder s=${s} off=${off.toFixed(2)}`).toBeLessThan(0.2);
          expect(Math.abs(m.ice - prev.ice), `ice s=${s} off=${off.toFixed(2)}`).toBeLessThan(0.2);
        }
        prev = m;
      }
    }
  });

  it('道に沿って進んでも、凍った区間の出入り口で段差がない', () => {
    for (const [a, b] of icePatches) {
      let prev = surfaceAt(...beside(loop, a - 6, 0)).ice;
      for (let s = a - 6; s <= b + 6; s += 0.1) {
        const { ice } = surfaceAt(...beside(loop, s, 0));
        expect(Math.abs(ice - prev), `s=${s.toFixed(1)}`).toBeLessThan(0.2);
        prev = ice;
      }
    }
  });

  it('雪原は 2〜3 か所あり、どれも道につながっている', () => {
    expect(snowFields.length).toBeGreaterThanOrEqual(2);
    expect(snowFields.length).toBeLessThanOrEqual(3);
    for (const f of snowFields) {
      const joined = inside(f, 0).some(([x, z]) => nearestRoad(x, z)!.roadEdge < 0);
      expect(joined, f.name).toBe(true);
    }
  });
});

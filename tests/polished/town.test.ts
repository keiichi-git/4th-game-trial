import { beforeAll, describe, expect, it } from 'vitest';
import { buildTown, overlaps, toWorld, type Town } from '../../src/polished/core/town';
import { fieldEdge, nearestRoad, snowFields } from '../../src/polished/core/world';

let town: Town;
let again: Town;
beforeAll(() => {
  town = buildTown();
  again = buildTown();
}, 60_000);

describe('town', () => {
  it('buildTown は毎回同じ町を作る', () => {
    expect(again).toEqual(town);
  });

  it('かまくら 12 個は路肩から 8.5m 以内で、道の上ではない', () => {
    expect(town.lanterns).toHaveLength(12);
    for (const [i, l] of town.lanterns.entries()) {
      const hit = nearestRoad(l.x, l.z)!;
      expect(hit.edge, `#${i}`).toBeGreaterThan(0);
      expect(hit.edge, `#${i}`).toBeLessThanOrEqual(8.5);
    }
  });

  it('建物同士は重ならない', () => {
    const b = town.buildings;
    expect(b.length).toBeGreaterThan(20);
    const bad: string[] = [];
    for (let i = 0; i < b.length; i++) {
      for (let j = i + 1; j < b.length; j++) if (overlaps(b[i]!, b[j]!, 0)) bad.push(`${i}-${j}`);
    }
    expect(bad).toEqual([]);
  });

  it('建物は道路にはみ出さない', () => {
    for (const [n, b] of town.buildings.entries()) {
      let min = Infinity;
      for (let i = -0.5; i <= 0.5; i += 0.05) {
        for (let k = -0.5; k <= 0.5; k += 0.05) {
          const p = toWorld(b, i * b.width, k * b.depth);
          min = Math.min(min, nearestRoad(p.x, p.z)?.edge ?? Infinity);
        }
      }
      expect(min, `#${n} ${b.style}`).toBeGreaterThan(0);
    }
  });

  it('木は道路上にない', () => {
    expect(town.trees.length).toBeGreaterThan(100);
    const on = town.trees.filter((t) => (nearestRoad(t.x, t.z)?.edge ?? 99) <= 0);
    expect(on).toEqual([]);
  });

  it('人の置き物はない', () => {
    expect(town.props.filter((p) => String(p.kind) === 'person')).toEqual([]);
  });

  it('雪原の中には建物・木・街灯・置き物がない', () => {
    for (const f of snowFields) {
      const within = (p: { x: number; z: number }): boolean => fieldEdge(f, p.x, p.z) < 0;
      const corners = town.buildings.flatMap((b) =>
        [-0.5, -0.25, 0, 0.25, 0.5].flatMap((i) => [-0.5, -0.25, 0, 0.25, 0.5].map((k) => toWorld(b, i * b.width, k * b.depth))),
      );
      expect(corners.filter(within), `${f.name} 建物`).toEqual([]);
      expect(town.trees.filter(within), `${f.name} 木`).toEqual([]);
      expect(town.lamps.filter(within), `${f.name} 灯り`).toEqual([]);
      expect(town.props.filter(within), `${f.name} 置き物`).toEqual([]);
    }
  });

  it('かまくらは雪原の外にある', () => {
    for (const f of snowFields) {
      for (const [i, l] of town.lanterns.entries()) expect(fieldEdge(f, l.x, l.z), `${f.name} #${i}`).toBeGreaterThan(0);
    }
  });

  it('どの雪原のまわりにも街灯が 3 本以上ある', () => {
    for (const f of snowFields) {
      const around = town.lamps.filter((l) => l.kind === 'street' && fieldEdge(f, l.x, l.z) >= 0 && fieldEdge(f, l.x, l.z) < 8);
      expect(around.length, f.name).toBeGreaterThanOrEqual(3);
    }
  });
});

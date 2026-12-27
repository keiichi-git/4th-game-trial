import { beforeAll, describe, expect, it } from 'vitest';
import { buildTown, overlaps, toWorld, type Town } from '../../src/enhanced/core/town';
import { nearestRoad } from '../../src/enhanced/core/world';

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
});

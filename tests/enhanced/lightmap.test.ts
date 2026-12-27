import { beforeAll, describe, expect, it } from 'vitest';
import { bakeLightmap, sampleLight, type Lightmap } from '../../src/enhanced/core/lightmap';
import { buildTown, type Town } from '../../src/enhanced/core/town';

let town: Town;
let map: Lightmap;
beforeAll(() => {
  town = buildTown();
  map = bakeLightmap(town, 256);
}, 60_000);

describe('lightmap', () => {
  it('値は有限で非負、遮り(A)は 0〜1', () => {
    let bad = 0;
    for (let i = 0; i < map.data.length; i++) {
      const v = map.data[i]!;
      if (!Number.isFinite(v) || v < 0 || (i % 4 === 3 && v > 1)) bad++;
    }
    expect(bad).toBe(0);
  });

  it('街灯の真下は明るい', () => {
    const lamps = town.lamps.filter((l) => l.kind === 'street');
    expect(lamps.length).toBeGreaterThan(0);
    for (const l of lamps) expect(sampleLight(map, l.x, l.z)[0], `(${l.x.toFixed(0)}, ${l.z.toFixed(0)})`).toBeGreaterThan(0.2);
  });

  it('灯りのない隅と範囲外は暗い', () => {
    expect(sampleLight(map, -315, 315).slice(0, 3)).toEqual([0, 0, 0]);
    expect(sampleLight(map, 999, 0)).toEqual([0, 0, 0, 1]);
  });
});

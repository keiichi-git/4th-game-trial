import { describe, expect, it } from 'vitest';
import { damp, fbm2, hash2, makeRng, noise2, ridged2 } from '../../src/polished/core/noise';

describe('noise', () => {
  it('同じ引数なら同じ値になる', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
    expect(noise2(1.3, -4.7, 5)).toBe(noise2(1.3, -4.7, 5));
    expect(fbm2(1.3, -4.7, 4, 5)).toBe(fbm2(1.3, -4.7, 4, 5));
    expect(makeRng(1)()).not.toBe(makeRng(2)());
  });

  it('乱数とノイズが範囲内に収まる', () => {
    const rng = makeRng(7);
    for (let i = 0; i < 5000; i++) {
      const x = (rng() - 0.5) * 200;
      const y = (rng() - 0.5) * 200;
      for (const v of [rng(), hash2(i, -i, 3), ridged2(x, y, 5, 1)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(Math.abs(noise2(x, y))).toBeLessThanOrEqual(1);
      expect(Math.abs(fbm2(x, y, 4))).toBeLessThanOrEqual(1);
    }
  });

  it('damp は dt を分割しても同じだけ減衰する', () => {
    const run = (steps: number): number => {
      let v = 0;
      for (let i = 0; i < steps; i++) v += (1 - v) * damp(8, 0.5 / steps);
      return v;
    };
    expect(run(15)).toBeCloseTo(run(60), 10);
    expect(run(1)).toBeCloseTo(run(60), 10);
  });
});

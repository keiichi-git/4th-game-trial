import { describe, expect, it } from 'vitest';
import { clamp, clampDt, createRng, damp, MAX_DT } from '../../src/baseline/core/math';

describe('math', () => {
  it('clamp は値を範囲内に収める', () => {
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
  });

  it('clampDt は大きな dt を上限に抑え、負の値は 0 にする', () => {
    expect(clampDt(3)).toBe(MAX_DT);
    expect(clampDt(-1)).toBe(0);
    expect(clampDt(0.016)).toBe(0.016);
  });

  it('damp は分割して適用しても同じ結果になる', () => {
    const once = 1 - damp(7, 0.04);
    const twice = (1 - damp(7, 0.02)) ** 2;
    expect(once).toBeCloseTo(twice, 10);
  });

  it('乱数は同じシードなら同じ列、違うシードなら違う列で、0 以上 1 未満', () => {
    const take = (seed: number) => {
      const rng = createRng(seed);
      return Array.from({ length: 100 }, () => rng());
    };
    expect(take(1)).toEqual(take(1));
    expect(take(1)).not.toEqual(take(2));
    expect(take(1).every((v) => v >= 0 && v < 1)).toBe(true);
  });
});

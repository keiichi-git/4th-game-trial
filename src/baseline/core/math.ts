export const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

/** フレームレートに依存しない指数減衰の補間係数（0〜1） */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** タブ復帰時などの大きな dt を抑える */
export const MAX_DT = 0.05;
export const clampDt = (rawDt: number): number => clamp(rawDt, 0, MAX_DT);

/** シード付き乱数（mulberry32）。同じシードなら毎回同じ町になる */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

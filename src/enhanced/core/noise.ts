/** 乱数とノイズ。すべて決定的（同じ引数なら同じ値）なので、町は毎回同じ形になる。 */

export type Rng = () => number;

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(ix: number, iy: number, seed = 0): number {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 値ノイズ（-1〜1、C2 連続補間） */
export function noise2(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

export function fbm2(x: number, y: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x, y, seed + i * 17);
    // 格子の向きがそろうと縞が見えるため、オクターブごとに回転させる
    const nx = (x * 0.8 - y * 0.6) * 2.03;
    y = (x * 0.6 + y * 0.8) * 2.03;
    x = nx;
    amp *= 0.5;
  }
  return sum;
}

/** 稜線ノイズ（0〜1）。尾根が鋭く、谷が丸い山並みになる。 */
export function ridged2(x: number, y: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let prev = 1;
  for (let i = 0; i < octaves; i++) {
    // 尾根の先を少し丸め、針のような峰ができるのを防ぐ
    const v = noise2(x, y, seed + i * 31);
    let n = 1.08 - Math.sqrt(v * v + 0.0064);
    n *= n;
    sum += n * amp * prev;
    prev = n;
    const nx = (x * 0.8 - y * 0.6) * 2.07;
    y = (x * 0.6 + y * 0.8) * 2.07;
    x = nx;
    amp *= 0.52;
  }
  return sum;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
/** フレームレートに依存しない追従係数 */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

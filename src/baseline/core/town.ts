import { createRng } from './math';

export interface House {
  x: number;
  z: number;
  /** x 方向・z 方向の幅 */
  w: number;
  d: number;
  h: number;
  /** 玄関の向き（0:+z, 1:+x, 2:-z, 3:-x） */
  facing: 0 | 1 | 2 | 3;
  color: number;
}

export interface Tree { x: number; z: number; scale: number }
export interface Lamp { x: number; z: number; /** 道路側へ伸びる向き */ dirX: number; dirZ: number }
export interface Point { x: number; z: number }

export interface Town {
  houses: House[];
  trees: Tree[];
  lamps: Lamp[];
  crystals: Point[];
  spawn: { x: number; z: number; heading: number };
}

export const BLOCK = 46;
export const ROAD_WIDTH = 11;
/** 道路の中心線（x と z で共通） */
export const ROAD_LINES: readonly number[] = [-92, -46, 0, 46, 92];
/** 道路が続く端 */
export const ROAD_END = 92 + ROAD_WIDTH / 2;
/** 車が動ける範囲（±） */
export const WORLD_HALF = 116;

/** 指定位置が道路の上か */
export function isOnRoad(x: number, z: number): boolean {
  if (Math.abs(x) > ROAD_END || Math.abs(z) > ROAD_END) return false;
  const near = (v: number) => ROAD_LINES.some((r) => Math.abs(v - r) <= ROAD_WIDTH / 2);
  return near(x) || near(z);
}

export function generateTown(seed = 20): Town {
  const rng = createRng(seed);
  const houses: House[] = [];
  const trees: Tree[] = [];
  const lamps: Lamp[] = [];
  const crystals: Point[] = [];
  const centers = [-69, -23, 23, 69];

  for (const cx of centers) {
    for (const cz of centers) {
      // 中央付近の 1 区画は広場（大きなツリー）にする
      if (cx === 23 && cz === 23) {
        for (const [dx, dz] of [[-12, -12], [12, -12], [-12, 12], [12, 12]] as const) {
          trees.push({ x: cx + dx, z: cz + dz, scale: 0.8 });
        }
        continue;
      }
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const x = cx + sx * 9;
          const z = cz + sz * 9;
          if (rng() < 0.14) {
            for (let i = 0; i < 3; i++) {
              trees.push({ x: x + (rng() - 0.5) * 9, z: z + (rng() - 0.5) * 9, scale: 0.8 + rng() * 0.5 });
            }
            continue;
          }
          const facesX = rng() < 0.5;
          houses.push({
            x, z,
            w: 8 + rng() * 3,
            d: 8 + rng() * 3,
            h: 4 + Math.floor(rng() * 2) * 2.4,
            facing: facesX ? (sx > 0 ? 1 : 3) : (sz > 0 ? 0 : 2),
            color: Math.floor(rng() * 6),
          });
        }
      }
      trees.push({ x: cx, z: cz, scale: 0.7 + rng() * 0.4 });
    }
  }

  // 交差点の間に街灯を左右交互に置く
  const edge = ROAD_WIDTH / 2 + 1;
  ROAD_LINES.forEach((line, li) => {
    centers.forEach((c, ci) => {
      const side = (li + ci) % 2 === 0 ? 1 : -1;
      lamps.push({ x: line + side * edge, z: c, dirX: -side, dirZ: 0 });
      lamps.push({ x: c, z: line - side * edge, dirX: 0, dirZ: side });
    });
  });

  // 町の外周の森
  for (let i = 0; i < 230; i++) {
    const along = (rng() * 2 - 1) * 122;
    const out = 101 + rng() * 26;
    const s = Math.floor(rng() * 4);
    const x = s === 0 ? along : s === 1 ? out : s === 2 ? along : -out;
    const z = s === 0 ? out : s === 1 ? along : s === 2 ? -out : along;
    trees.push({ x, z, scale: 0.9 + rng() * 0.9 });
  }

  // 集める雪の結晶：各道路上に分散して配置
  for (const [x, z] of [
    [0, 23], [46, 69], [92, 23], [69, 0], [92, -69], [23, -46],
    [0, -92], [-46, -69], [-92, -23], [-69, 0], [-46, 46], [-23, 92],
  ] as const) {
    crystals.push({ x, z });
  }

  return { houses, trees, lamps, crystals, spawn: { x: 0, z: -23, heading: 0 } };
}

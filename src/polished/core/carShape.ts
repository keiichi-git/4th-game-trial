import { meshField, type FieldMesh } from './surfaceNets';
import { clamp, smoothstep } from './noise';

/**
 * 小さな車の外形を距離関数（SDF）で定義し、滑らかなメッシュに変換する。
 * 前=+x、上=+y、右=+z。寸法は 1950〜60 年代の超小型車（全長約 3m・全幅約 1.3m）を参考にした。
 */

type P2 = readonly [number, number];

/** 横から見た下半身 */
const LOWER: readonly P2[] = [
  [-1.3, 0.25],
  [-1.43, 0.36],
  [-1.47, 0.5],
  [-1.42, 0.67],
  [-1.27, 0.81],
  [-1.0, 0.875],
  [0.5, 0.875],
  [0.86, 0.835],
  [1.18, 0.735],
  [1.4, 0.57],
  [1.44, 0.42],
  [1.38, 0.29],
  [1.28, 0.24],
];
/** 横から見た客室 */
const CABIN: readonly P2[] = [
  [-1.2, 0.8],
  [-1.05, 1.0],
  [-0.82, 1.2],
  [-0.5, 1.325],
  [-0.12, 1.365],
  [0.12, 1.33],
  [0.27, 1.235],
  [0.47, 1.03],
  [0.67, 0.8],
];

function polygon(px: number, py: number, pts: readonly P2[]): number {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const wx = px - a[0];
    const wy = py - a[1];
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
    d = Math.min(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    if (a[1] > py !== b[1] > py && px < ((b[0] - a[0]) * (py - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return Math.sqrt(d) * (inside ? -1 : 1);
}

export const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

export const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number): number => {
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

export const AXLE = { front: 0.93, rear: -0.91, y: 0.27, arch: 0.335, track: 0.575 } as const;

/** ヘッドライトの中心 */
export const LAMP = { x: 1.385, y: 0.625, z: 0.425 } as const;

function cabin(x: number, y: number, z: number): number {
  const side = polygon(x, y, CABIN);
  const h = clamp((y - 0.85) / 0.5, 0, 1);
  const plan = 1 - 0.16 * smoothstep(-0.35, -1.15, x) - 0.1 * smoothstep(0.1, 0.65, x);
  const half = (0.585 - 0.115 * h ** 1.4) * plan;
  return smax(side, z - half, 0.17);
}

export function carDistance(x: number, y: number, zz: number): number {
  const z = Math.abs(zz);
  const plan = 1 - 0.2 * smoothstep(0.55, 1.5, x) - 0.15 * smoothstep(-0.7, -1.5, x);
  // 側面は中ほどが最も張り出し、裾と肩で絞る
  const barrel = 0.66 - 0.055 * ((y - 0.6) / 0.3) ** 2;
  let d = smax(polygon(x, y, LOWER), z - barrel * plan, 0.2);
  // 表面の形に効かないほど遠い部品は計算を省く（客室は床より下、フェンダーは車輪から離れた所）
  const high = y > 0.55;
  const room = high ? cabin(x, y, z) : 1;
  if (high) d = smin(d, room, 0.055);
  const front = Math.abs(x - AXLE.front) < 0.75;
  const rear = Math.abs(x - AXLE.rear) < 0.75;
  // 前後のフェンダー
  if (front) d = smin(d, ellipsoid(x - AXLE.front, y - 0.44, z - 0.5, 0.45, 0.3, 0.19), 0.1);
  if (rear) d = smin(d, ellipsoid(x - AXLE.rear, y - 0.45, z - 0.51, 0.47, 0.31, 0.185), 0.1);
  // ヘッドライトの台座
  const eye = Math.hypot(y - LAMP.y, z - LAMP.z);
  d = smin(d, smax(eye - 0.118, Math.abs(x - LAMP.x + 0.08) - 0.092, 0.03), 0.075);
  // 灯具の収まる丸い窪み。レンズが車体に埋もれないよう、前を平らにえぐる
  d = smax(d, -Math.max(eye - 0.101, LAMP.x - x, x - 1.7), 0.012);
  // くり抜き：タイヤハウスと車内
  for (const ax of [AXLE.front, AXLE.rear]) {
    d = smax(d, -Math.max(Math.hypot(x - ax, y - AXLE.y) - AXLE.arch, 0.36 - z), 0.025);
  }
  const inner = Math.max(room + 0.05, 0.6 - y);
  return smax(d, -inner, 0.02);
}

export const meshCar = (): FieldMesh => meshField(carDistance, { x0: -1.58, y0: 0.14, sizeX: 3.14, sizeY: 1.32, halfZ: 0.76, cell: 0.024 });

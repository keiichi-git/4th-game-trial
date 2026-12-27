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

const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number): number => {
  const k0 = Math.hypot(x / rx, y / ry, z / rz);
  const k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

export const AXLE = { front: 0.93, rear: -0.91, y: 0.27, arch: 0.335, track: 0.575 } as const;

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
  d = smin(d, cabin(x, y, z), 0.055);
  // 前後のフェンダー
  d = smin(d, ellipsoid(x - AXLE.front, y - 0.44, z - 0.5, 0.45, 0.3, 0.19), 0.1);
  d = smin(d, ellipsoid(x - AXLE.rear, y - 0.45, z - 0.51, 0.47, 0.31, 0.185), 0.1);
  // ヘッドライトの台座
  d = smin(d, ellipsoid(x - 1.25, y - 0.62, z - 0.42, 0.17, 0.125, 0.125), 0.07);
  // くり抜き：タイヤハウスと車内
  for (const ax of [AXLE.front, AXLE.rear]) {
    d = smax(d, -Math.max(Math.hypot(x - ax, y - AXLE.y) - AXLE.arch, 0.36 - z), 0.025);
  }
  const inner = Math.max(cabin(x, y, z) + 0.05, 0.6 - y);
  return smax(d, -inner, 0.02);
}

export interface CarMesh {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** Surface Nets 法。左右対称なので右半分だけ作って鏡写しにする */
export function meshCar(cell = 0.024): CarMesh {
  const x0 = -1.58;
  const y0 = 0.14;
  const z0 = -cell * 1.5;
  const nx = Math.ceil(3.14 / cell);
  const ny = Math.ceil(1.32 / cell);
  const nz = Math.ceil(0.76 / cell);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(1);
  // 粗い格子で表面から遠い塊を飛ばす
  const B = 4;
  for (let k = 0; k < nz; k += B) {
    for (let j = 0; j < ny; j += B) {
      for (let i = 0; i < nx; i += B) {
        const c = carDistance(x0 + (i + 1.5) * cell, y0 + (j + 1.5) * cell, z0 + (k + 1.5) * cell);
        const far = Math.abs(c) > cell * B * 1.35;
        for (let kk = k; kk < Math.min(nz, k + B); kk++) {
          for (let jj = j; jj < Math.min(ny, j + B); jj++) {
            for (let ii = i; ii < Math.min(nx, i + B); ii++) {
              field[at(ii, jj, kk)] = far ? c : carDistance(x0 + ii * cell, y0 + jj * cell, z0 + kk * cell);
            }
          }
        }
      }
    }
  }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const verts: number[] = [];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        const edge = (a: number, b: number, ax: number, ay: number, az: number, axis: number): void => {
          const fa = field[a]!;
          const fb = field[b]!;
          if (fa < 0 === fb < 0) return;
          const t = fa / (fa - fb);
          sx += ax + (axis === 0 ? t : 0);
          sy += ay + (axis === 1 ? t : 0);
          sz += az + (axis === 2 ? t : 0);
          n++;
        };
        for (let u = 0; u < 2; u++) {
          for (let v = 0; v < 2; v++) {
            edge(at(i, j + u, k + v), at(i + 1, j + u, k + v), 0, u, v, 0);
            edge(at(i + u, j, k + v), at(i + u, j + 1, k + v), u, 0, v, 1);
            edge(at(i + u, j + v, k), at(i + u, j + v, k + 1), u, v, 0, 2);
          }
        }
        if (!n) continue;
        id[at(i, j, k)] = verts.length / 3;
        verts.push(x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (k + sz / n) * cell);
      }
    }
  }
  const tris: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) tris.push(a, c, b, a, d, c);
    else tris.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const f = field[at(i, j, k)]! < 0;
        if (f !== field[at(i + 1, j, k)]! < 0) quad(id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!, !f);
        if (f !== field[at(i, j + 1, k)]! < 0) quad(id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!, !f);
        if (f !== field[at(i, j, k + 1)]! < 0) quad(id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!, !f);
      }
    }
  }
  const count = verts.length / 3;
  const normals = new Float32Array(verts.length);
  const e = 0.004;
  const gradient = (x: number, y: number, z: number): [number, number, number] => {
    const gx = carDistance(x + e, y, z) - carDistance(x - e, y, z);
    const gy = carDistance(x, y + e, z) - carDistance(x, y - e, z);
    const gz = carDistance(x, y, z + e) - carDistance(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  for (let i = 0; i < count; i++) {
    let x = verts[i * 3]!;
    let y = verts[i * 3 + 1]!;
    let z = verts[i * 3 + 2]!;
    let g = gradient(x, y, z);
    for (let pass = 0; pass < 2; pass++) {
      const d = clamp(carDistance(x, y, z), -cell * 0.5, cell * 0.5);
      x -= g[0] * d;
      y -= g[1] * d;
      z -= g[2] * d;
      g = gradient(x, y, z);
    }
    verts[i * 3] = x;
    verts[i * 3 + 1] = y;
    verts[i * 3 + 2] = z;
    normals.set(g, i * 3);
  }
  const position = new Float32Array(count * 6);
  const normal = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < 3; a++) {
      const m = a === 2 ? -1 : 1;
      position[i * 3 + a] = verts[i * 3 + a]!;
      normal[i * 3 + a] = normals[i * 3 + a]!;
      position[(count + i) * 3 + a] = verts[i * 3 + a]! * m;
      normal[(count + i) * 3 + a] = normals[i * 3 + a]! * m;
    }
  }
  const index = new Uint32Array(tris.length * 2);
  for (let i = 0; i < tris.length; i += 3) {
    index[i] = tris[i]!;
    index[i + 1] = tris[i + 1]!;
    index[i + 2] = tris[i + 2]!;
    index[tris.length + i] = tris[i]! + count;
    index[tris.length + i + 1] = tris[i + 2]! + count;
    index[tris.length + i + 2] = tris[i + 1]! + count;
  }
  return { position, normal, index };
}

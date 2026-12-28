import { clamp } from './noise';

export type Field = (x: number, y: number, z: number) => number;

export interface FieldBounds {
  x0: number;
  y0: number;
  sizeX: number;
  sizeY: number;
  halfZ: number;
  cell: number;
}

export interface FieldMesh {
  position: Float32Array;
  normal: Float32Array;
  index: Uint32Array;
}

/** 距離関数を Surface Nets 法で滑らかなメッシュにする。左右対称（±z）なので半分だけ作って鏡写しにする */
export function meshField(field3: Field, bounds: FieldBounds): FieldMesh {
  const { x0, y0, cell } = bounds;
  const z0 = -cell * 1.5;
  const nx = Math.ceil(bounds.sizeX / cell);
  const ny = Math.ceil(bounds.sizeY / cell);
  const nz = Math.ceil(bounds.halfZ / cell);
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(1);
  // 粗い格子で表面から遠い塊を飛ばす
  const B = 4;
  for (let k = 0; k < nz; k += B) {
    for (let j = 0; j < ny; j += B) {
      for (let i = 0; i < nx; i += B) {
        const c = field3(x0 + (i + 1.5) * cell, y0 + (j + 1.5) * cell, z0 + (k + 1.5) * cell);
        const far = Math.abs(c) > cell * B * 1.35;
        for (let kk = k; kk < Math.min(nz, k + B); kk++) {
          for (let jj = j; jj < Math.min(ny, j + B); jj++) {
            for (let ii = i; ii < Math.min(nx, i + B); ii++) {
              field[at(ii, jj, kk)] = far ? c : field3(x0 + ii * cell, y0 + jj * cell, z0 + kk * cell);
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
    if ([a, b, c, d].every((i) => verts[i * 3 + 2]! < 0)) return;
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
  const e = cell * 0.17;
  const gradient = (x: number, y: number, z: number): [number, number, number] => {
    const gx = field3(x + e, y, z) - field3(x - e, y, z);
    const gy = field3(x, y + e, z) - field3(x, y - e, z);
    const gz = field3(x, y, z + e) - field3(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l];
  };
  for (let i = 0; i < count; i++) {
    let x = verts[i * 3]!;
    let y = verts[i * 3 + 1]!;
    let z = verts[i * 3 + 2]!;
    let g = gradient(x, y, z);
    for (let pass = 0; pass < 2; pass++) {
      const d = clamp(field3(x, y, z), -cell * 0.5, cell * 0.5);
      x -= g[0] * d;
      y -= g[1] * d;
      z -= g[2] * d;
      g = gradient(x, y, z);
    }
    verts[i * 3] = x;
    verts[i * 3 + 1] = y;
    // 中央をまたぐ部分は z=0 で切りそろえ、鏡写しと二重にならないようにする
    verts[i * 3 + 2] = Math.max(0, z);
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

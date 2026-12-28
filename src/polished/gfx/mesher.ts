import * as THREE from 'three';

/** 形を 1 つのジオメトリへ書き足していく道具。描画回数を減らすため、町の部品はすべてこれでまとめる。 */

export interface Surface {
  color: THREE.Color;
  /** 模様（textures.ts の DETAIL の番号） */
  layer?: number;
  rough?: number;
  /** 上向きの面に雪が積もる度合い（0〜1） */
  snow?: number;
}

export class Mesher {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  readonly data: number[] = [];
  readonly index: number[] = [];
  private matrix = new THREE.Matrix4();
  private normalMatrix = new THREE.Matrix3();
  private stack: THREE.Matrix4[] = [];

  get empty(): boolean {
    return this.index.length === 0;
  }

  push(matrix: THREE.Matrix4): this {
    this.stack.push(this.matrix.clone());
    this.matrix.multiply(matrix);
    this.normalMatrix.getNormalMatrix(this.matrix);
    return this;
  }

  at(x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): this {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
    m.setPosition(x, y, z);
    return this.push(m);
  }

  pop(): this {
    this.matrix = this.stack.pop() ?? new THREE.Matrix4();
    this.normalMatrix.getNormalMatrix(this.matrix);
    return this;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, s: Surface): number {
    // 数十万回呼ばれるので、行列との掛け算を直接書く（行列は回転・拡縮・移動だけ）
    const m = this.matrix.elements;
    this.position.push(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    const n = this.normalMatrix.elements;
    const ax = n[0]! * nx + n[3]! * ny + n[6]! * nz;
    const ay = n[1]! * nx + n[4]! * ny + n[7]! * nz;
    const az = n[2]! * nx + n[5]! * ny + n[8]! * nz;
    const l = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
    this.normal.push(ax * l, ay * l, az * l);
    this.uv.push(u, v);
    this.color.push(s.color.r, s.color.g, s.color.b);
    this.data.push(s.layer ?? 0, s.rough ?? 0.8, s.snow ?? 0);
    return this.position.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /** a-b-c-d は反時計回り。uv は面の寸法（m） */
  quad(a: V3, b: V3, c: V3, d: V3, s: Surface, uw?: number, vh?: number): void {
    const e1 = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const e2 = new THREE.Vector3(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const w = uw ?? e1.length();
    const h = vh ?? e2.length();
    const n = e1.cross(e2).normalize();
    const i = this.vertex(...a, n.x, n.y, n.z, 0, 0, s);
    this.vertex(...b, n.x, n.y, n.z, w, 0, s);
    this.vertex(...c, n.x, n.y, n.z, w, h, s);
    this.vertex(...d, n.x, n.y, n.z, 0, h, s);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  triangle(a: V3, b: V3, c: V3, s: Surface): void {
    const e1 = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const e2 = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const n = e1.clone().cross(e2).normalize();
    const u = e1.clone().normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const i = this.vertex(...a, n.x, n.y, n.z, 0, 0, s);
    this.vertex(...b, n.x, n.y, n.z, e1.length(), 0, s);
    this.vertex(...c, n.x, n.y, n.z, e2.dot(u), e2.dot(w), s);
    this.index.push(i, i + 1, i + 2);
  }

  /** 中心 (cx, cz)、底 y の箱 */
  box(cx: number, y: number, cz: number, w: number, h: number, d: number, s: Surface): void {
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const y1 = y + h;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], s);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], s);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], s);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], s);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], s);
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], s);
  }

  /** 縦軸の回転体。profile は [半径, 高さ] の列（下から上） */
  lathe(profile: readonly (readonly [number, number])[], sides: number, s: Surface, squashZ = 1): void {
    const base = this.position.length / 3;
    const rows = profile.length;
    for (let i = 0; i < rows; i++) {
      const [r, y] = profile[i]!;
      const p = profile[Math.max(0, i - 1)]!;
      const q = profile[Math.min(rows - 1, i + 1)]!;
      const dr = q[0] - p[0];
      const dy = q[1] - p[1];
      const len = Math.hypot(dr, dy) || 1;
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        this.vertex(Math.sin(a) * r, y, Math.cos(a) * r * squashZ, (Math.sin(a) * dy) / len, -dr / len, (Math.cos(a) * dy) / len, (k / sides) * Math.PI * 2 * Math.max(r, 0.1), y, s);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const a = base + i * (sides + 1) + k;
        const b = a + sides + 1;
        this.index.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }

  cylinder(r0: number, r1: number, y0: number, y1: number, sides: number, s: Surface, cap = true): void {
    const base = this.position.length / 3;
    const slope = (r0 - r1) / Math.max(0.001, y1 - y0);
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      this.vertex(sx * r0, y0, cz * r0, sx, slope, cz, (k / sides) * Math.PI * 2 * r0, y0, s);
      this.vertex(sx * r1, y1, cz * r1, sx, slope, cz, (k / sides) * Math.PI * 2 * r0, y1, s);
    }
    for (let k = 0; k < sides; k++) {
      const a = base + k * 2;
      this.index.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    if (cap && r1 > 0.004) {
      const c = this.vertex(0, y1, 0, 0, 1, 0, 0, 0, s);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        this.vertex(Math.sin(a) * r1, y1, Math.cos(a) * r1, 0, 1, 0, Math.sin(a) * r1, Math.cos(a) * r1, s);
      }
      for (let k = 0; k < sides; k++) this.index.push(c, c + 1 + k, c + 2 + k);
    }
  }

  /** 2 点を結ぶ丸棒 */
  rod(a: V3, b: V3, r: number, sides: number, s: Surface, r1 = r): void {
    const from = new THREE.Vector3(...a);
    const dir = new THREE.Vector3(...b).sub(from);
    const len = dir.length();
    if (len < 1e-5) return;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.push(new THREE.Matrix4().compose(from, q, new THREE.Vector3(1, 1, 1)));
    this.cylinder(r, r1, 0, len, sides, s, true);
    this.pop();
  }

  /** 滑らかな法線の格子面。f(u,v) は 0〜1 の媒介変数から位置を返す */
  grid(nu: number, nv: number, f: (u: number, v: number) => V3, s: Surface, us?: number[], vs?: number[]): void {
    const pts: V3[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pts.push(f(us ? us[i]! : i / nu, vs ? vs[j]! : j / nv));
    const w = nu + 1;
    const n = pts.map(() => new THREE.Vector3());
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const faces: [number, number, number][] = [];
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * w + i;
        faces.push([a, a + 1, a + w + 1], [a, a + w + 1, a + w]);
      }
    }
    for (const [a, b, c] of faces) {
      const pa = pts[a]!;
      const pb = pts[b]!;
      const pc = pts[c]!;
      e1.set(pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]);
      e2.set(pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]);
      e1.cross(e2);
      n[a]!.add(e1);
      n[b]!.add(e1);
      n[c]!.add(e1);
    }
    const base = this.position.length / 3;
    pts.forEach((p, i) => {
      const m = n[i]!;
      if (m.lengthSq() < 1e-12) m.set(0, 1, 0);
      this.vertex(p[0], p[1], p[2], m.x, m.y, m.z, p[0], p[2], s);
    });
    for (const [a, b, c] of faces) this.index.push(base + a, base + b, base + c);
  }

  /** こんもり丸い雪の塊（上半分） */
  mound(cx: number, y: number, cz: number, rx: number, h: number, rz: number, s: Surface, sides = 10, rows = 4): void {
    const base = this.position.length / 3;
    for (let j = 0; j <= rows; j++) {
      const t = (j / rows) * (Math.PI / 2);
      const r = Math.cos(t);
      const yy = Math.sin(t);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        this.vertex(cx + Math.sin(a) * r * rx, y + yy * h, cz + Math.cos(a) * r * rz, (Math.sin(a) * r) / rx, yy / h, (Math.cos(a) * r) / rz, Math.sin(a) * r, Math.cos(a) * r, s);
      }
    }
    for (let j = 0; j < rows; j++) {
      for (let k = 0; k < sides; k++) {
        const a = base + j * (sides + 1) + k;
        const b = a + sides + 1;
        this.index.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aData', new THREE.Float32BufferAttribute(this.data, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

export type V3 = [number, number, number];

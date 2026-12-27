import * as THREE from 'three';
import { makeRng, noise2, type Rng } from '../core/noise';
import type { Building } from '../core/town';
import { Mesher, type Surface, type V3 } from './mesher';
import { DETAIL, FRONT, INNER, type TownTextures } from './textures';

/** 建物を組み立てる。solid=壁や木部、snow=屋根の雪、glass=窓と看板（光る面） */
export interface Parts {
  solid: Mesher;
  snow: Mesher;
  glass: GlassMesher;
  /** 遠くでは描かない細かな部品（手すりの桟、つらら、薪など） */
  fine: Mesher;
  /** 湯気・煙の出る場所 */
  vents: { x: number; y: number; z: number; size: number }[];
}

/** 窓。aWin = [手前の層, 奥の層(-1 なら看板), 明るさ, 横幅 m] */
export class GlassMesher extends Mesher {
  readonly win: number[] = [];

  pane(a: V3, b: V3, c: V3, d: V3, front: number, inner: number, bright: number, tint: THREE.Color, u0 = 0, u1 = 1, v0 = 0, v1 = 1): void {
    const width = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const from = this.uv.length;
    this.quad(a, b, c, d, { color: tint });
    const uv = [u0, v0, u1, v0, u1, v1, u0, v1];
    for (let i = 0; i < 8; i++) this.uv[from + i] = uv[i]!;
    for (let i = 0; i < 4; i++) this.win.push(front, inner, bright, width);
  }

  override build(): THREE.BufferGeometry {
    const g = super.build();
    g.setAttribute('aWin', new THREE.Float32BufferAttribute(this.win, 4));
    return g;
  }
}

const col = (hex: number): THREE.Color => new THREE.Color(hex);
const WOOD_DARK: Surface = { color: col(0x3a261a), layer: DETAIL.wood, rough: 0.75, snow: 0.9 };
const WOOD_MID: Surface = { color: col(0x6d472c), layer: DETAIL.wood, rough: 0.75, snow: 0.9 };
const BEAM: Surface = { color: col(0x33211a), rough: 0.7, snow: 0.8 };
const STONE: Surface = { color: col(0x7d7f84), layer: DETAIL.stone, rough: 0.9, snow: 0.8 };
const KAWARA: Surface = { color: col(0x4a505c), layer: DETAIL.kawara, rough: 0.55, snow: 0 };
const THATCH: Surface = { color: col(0x6a5842), layer: DETAIL.thatch, rough: 0.95, snow: 0 };
const METAL: Surface = { color: col(0x555c66), rough: 0.45, snow: 0.9 };
const SNOW: Surface = { color: col(0xffffff) };
const ICE: Surface = { color: col(0xbcd6ea), rough: 0.12, snow: 0 };
const WHITE = col(0xffffff);
const WARM_TINT = col(0xffd9a8);

export function buildBuilding(b: Building, out: Parts, tex: TownTextures): void {
  for (const m of [out.solid, out.snow, out.glass, out.fine]) m.at(b.x, b.y, b.z, b.yaw);
  const rng = makeRng(b.seed);
  switch (b.style) {
    case 'ryokan': ryokan(b, out, tex, rng); break;
    case 'machiya': machiya(b, out, tex, rng); break;
    case 'house': house(b, out, rng); break;
    case 'gassho': gassho(b, out, rng); break;
    case 'bath': bath(b, out, tex); break;
    case 'lodge': lodge(b, out, tex, rng); break;
    case 'shrine': shrine(b, out); break;
  }
  for (const m of [out.solid, out.snow, out.glass, out.fine]) m.pop();
}

function vent(b: Building, out: Parts, lx: number, y: number, lz: number, size: number): void {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  out.vents.push({ x: b.x + lx * c + lz * s, y: b.y + y, z: b.z - lx * s + lz * c, size });
}

// ---- 共通部品 ----

/** 端が丸く、少し波打つ雪の布団をかぶせた切妻屋根（棟はローカル x 方向） */
function gable(out: Parts, o: { w: number; d: number; y: number; pitch: number; over: number; side?: number; tile: Surface; thick?: number; snow?: number; seed: number; gableWall?: Surface; wallD?: number; wallW?: number }): number {
  const side = o.side ?? 0.55;
  const half = o.d / 2 + o.over;
  const L = o.w / 2 + side;
  const rise = Math.tan(o.pitch);
  const thick = o.thick ?? 0.16;
  const eave = o.y - o.over * rise;
  const top = eave + half * rise;
  const m = out.solid;
  // 屋根板（上下面と小口）
  for (const s of [1, -1] as const) {
    const a: V3 = [-L * s, eave, half * s];
    const b: V3 = [L * s, eave, half * s];
    const c: V3 = [L * s, top, 0];
    const d: V3 = [-L * s, top, 0];
    const up = (p: V3): V3 => [p[0], p[1] + thick, p[2]];
    m.quad(up(a), up(b), up(c), up(d), o.tile);
    m.quad(b, a, d, c, WOOD_DARK);
    m.quad(a, b, up(b), up(a), BEAM);
    m.quad(b, c, up(c), up(b), BEAM);
    m.quad(d, a, up(a), up(d), BEAM);
  }
  if (o.gableWall) {
    const wd = (o.wallD ?? o.d) / 2;
    const ww = (o.wallW ?? o.w) / 2;
    const apex = o.y + wd * rise;
    m.triangle([ww, o.y, wd], [ww, o.y, -wd], [ww, apex, 0], o.gableWall);
    m.triangle([-ww, o.y, -wd], [-ww, o.y, wd], [-ww, apex, 0], o.gableWall);
  }
  if (o.snow) {
    const T = o.snow;
    const round = Math.min(0.5, T * 0.85);
    const us = edgeStops(L * 2, 0.75);
    const vs = edgeStops(half * 2, 0.6);
    out.snow.grid(us.length - 1, vs.length - 1, (u, v) => {
      const x = (u - 0.5) * 2 * L;
      const z = (0.5 - v) * 2 * half;
      const ex = Math.min(1, (L - Math.abs(x)) / round);
      const ez = Math.min(1, (half - Math.abs(z)) / round);
      const e = Math.sqrt(Math.max(0, 1 - (1 - ex) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - ez) ** 2));
      const wave = 1 + noise2(x * 0.55 + o.seed, z * 0.7, 3) * 0.2 + noise2(x * 1.7, z * 1.9 + o.seed, 4) * 0.06;
      // 軒先はすべり落ちかけた雪が張り出して垂れる
      const lip = (1 - ez) * (1 - (1 - ez) * 0.9) * 0.62 * T * (0.8 + 0.5 * noise2(x * 0.8, o.seed, 8));
      const ridge = Math.sqrt(z * z + 0.18);
      const y = eave + (half - ridge) * rise + thick;
      return [x + Math.sign(x) * (1 - ex) * 0.05, y + T * e * wave - lip * 0.9, z + Math.sign(z) * lip];
    }, SNOW, us, vs);
  }
  return top + thick;
}

/** 端だけ細かく分割した 0〜1 の目盛り */
function edgeStops(length: number, step: number): number[] {
  const edge = [0, 0.02, 0.07, 0.16, 0.3, 0.5];
  const inner = Math.max(2, Math.round((length - 1) / step));
  const out: number[] = edge.map((e) => e / length);
  for (let i = 1; i < inner; i++) out.push((0.5 + ((length - 1) * i) / inner) / length);
  for (let i = edge.length - 1; i >= 0; i--) out.push(1 - edge[i]! / length);
  return out;
}

/** 平らな庇などに積もった、角の丸い雪 */
export function snowSlab(m: Mesher, cx: number, y: number, cz: number, w: number, d: number, t: number, seed: number, slope = 0): void {
  const us = edgeStops(Math.max(1.2, w), 0.8);
  const vs = d > 1.4 ? edgeStops(d, 0.6) : [0, 0.03, 0.12, 0.3, 0.5, 0.7, 0.88, 0.97, 1];
  const r = Math.min(t, d * 0.45);
  m.grid(us.length - 1, vs.length - 1, (u, v) => {
    const x = (u - 0.5) * w;
    const z = (0.5 - v) * d;
    const ex = Math.min(1, (w / 2 - Math.abs(x)) / r);
    const ez = Math.min(1, (d / 2 - Math.abs(z)) / r);
    const e = Math.sqrt(Math.max(0, 1 - (1 - ex) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - ez) ** 2));
    return [cx + x, y - z * slope + t * e * (1 + noise2(x * 0.9 + seed, z + seed, 6) * 0.22), cz + z];
  }, SNOW, us, vs);
}

/** 軒下のつらら */
function icicles(m: Mesher, x0: number, x1: number, y: number, z: number, rng: Rng, density: number): void {
  for (let x = x0; x < x1; x += 0.12 + rng() * 0.3) {
    if (rng() > density * (0.55 + 0.6 * noise2(x * 0.7, z, 5))) continue;
    const len = 0.12 + rng() ** 2 * 0.75;
    m.at(x, y - len, z);
    m.cylinder(0.003, 0.012 + len * 0.035, 0, len, 5, ICE, false);
    m.pop();
  }
}

/** 奥行きのある窓：枠を立体で付け、少し引っ込める */
function window3d(out: Parts, cx: number, y: number, z: number, w: number, h: number, front: number, inner: number, bright: number, frame: Surface, tint = WHITE, sill = 0.07): void {
  const g = out.glass;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  g.pane([x0, y, z + 0.02], [x1, y, z + 0.02], [x1, y + h, z + 0.02], [x0, y + h, z + 0.02], front, inner, bright, tint);
  const m = out.solid;
  const t = 0.075;
  const p = sill;
  m.box(cx, y - t, z + p / 2, w + t * 2, t, p + 0.05, { ...frame, snow: 1 });
  m.box(cx, y + h, z + p / 2, w + t * 2, t, p, frame);
  m.box(x0 - t / 2, y, z + p / 2, t, h, p, frame);
  m.box(x1 + t / 2, y, z + p / 2, t, h, p, frame);
}

/** 側面の柱・胴差・腰板 */
function sideTimber(out: Parts, w: number, d: number, H: number, first: number, floor: number): void {
  const m = out.solid;
  const n = Math.max(3, Math.round(d / 1.9));
  for (const s of [-1, 1]) {
    const x = (s * w) / 2 + s * 0.03;
    m.box(x, 0.1, 0, 0.09, 1.15, d, WOOD_DARK);
    m.box(x + s * 0.02, 1.25, 0, 0.12, 0.09, d + 0.05, BEAM);
    for (let i = 0; i <= n; i++) m.box(x, 0.1, (i / n - 0.5) * (d - 0.14), 0.13, H - 0.1, 0.13, BEAM);
    for (let y = first; y < H - 0.3; y += floor) m.box(x + s * 0.01, y - 0.2, 0, 0.15, 0.2, d + 0.05, BEAM);
  }
}

function litInner(rng: Rng, warm: readonly number[], dark = 0.2): [number, number] {
  if (rng() < dark) return [INNER.dark, 1];
  return [warm[Math.floor(rng() * warm.length)]!, 0.75 + rng() * 0.65];
}

/** 裏手：階ごとの窓、勝手口、軒灯、薪、雪に埋もれたガスボンベ */
function backSide(out: Parts, b: Building, floors: readonly number[], rng: Rng, frame: Surface): void {
  const w = b.width;
  for (const m of [out.solid, out.glass, out.snow, out.fine]) m.at(0, 0, -b.depth / 2, Math.PI);
  const n = Math.max(2, Math.round(w / 2.6));
  floors.forEach((y, f) => {
    for (let i = 0; i < n; i++) {
      if (rng() < 0.2 || (f === 0 && i === n - 1)) continue;
      const [inner, bright] = litInner(rng, [INNER.shoji, INNER.room, INNER.curtain, INNER.shojiPerson], 0.28);
      window3d(out, ((i + 0.5) / n - 0.5) * (w - 0.8), y + 0.95, 0, 1.25, 1.2, rng() < 0.4 ? FRONT.shojiGrid : FRONT.sash, inner, bright, frame);
    }
  });
  const door = ((n - 0.5) / n - 0.5) * (w - 0.8);
  window3d(out, door, 0.12, 0, 0.95, 2.0, FRONT.lattice, INNER.hall, 0.8, frame);
  out.solid.box(door, 2.35, 0.45, 1.7, 0.08, 0.9, WOOD_DARK);
  snowSlab(out.snow, door, 2.42, 0.47, 1.76, 0.96, 0.26, b.seed % 31);
  chochin(out, door - 0.75, 1.75, 0.3, 0.1, 0.24, FRONT.sash, 1.4);
  // 薪の山
  const x0 = -w / 2 + 0.7;
  for (let r = 0; r < 5; r++) {
    for (let k = 0; k < 9 - (r % 2); k++) {
      const x = x0 + (k + (r % 2) * 0.5) * 0.17;
      out.fine.rod([x, 0.2 + r * 0.15, 0.08], [x, 0.2 + r * 0.15, 0.5], 0.08, 6, { color: col([0x8a6240, 0x73502f, 0x9a7450][(k + r) % 3]!), layer: DETAIL.wood, rough: 0.9, snow: 0.5 });
    }
  }
  snowSlab(out.snow, x0 + 0.68, 0.9, 0.29, 1.6, 0.5, 0.22, 7);
  for (const m of [out.solid, out.glass, out.snow, out.fine]) m.pop();
}

/** 側面・背面に小さな窓を散らす */
function sideWindows(out: Parts, b: Building, y: number, rng: Rng, inners: readonly number[], front: number, frame: Surface): void {
  for (const s of [1, -1]) {
    for (const m of [out.solid, out.glass, out.snow, out.fine]) m.at((s * b.width) / 2, 0, 0, (s * Math.PI) / 2);
    const n = Math.floor(b.depth / 3.4);
    for (let i = 0; i < n; i++) {
      if (rng() < 0.18) continue;
      const [inner, bright] = litInner(rng, inners, 0.34);
      window3d(out, ((i + 0.5) / n - 0.5) * (b.depth - 1), y + 0.9, 0, 1.1, 1.15, front, inner, bright * 0.8, frame);
    }
    for (const m of [out.solid, out.glass, out.snow, out.fine]) m.pop();
  }
}

export function chochin(out: { solid: Mesher; glass: GlassMesher }, x: number, y: number, z: number, r: number, h: number, layer: number, bright = 1.1): void {
  const m = out.glass;
  const sides = 12;
  const rows = 6;
  const prof = (t: number): number => r * (0.62 + 0.38 * Math.sqrt(Math.max(0, 1 - (t * 2 - 1) ** 2)));
  for (let j = 0; j < rows; j++) {
    for (let k = 0; k < sides; k++) {
      const p = (kk: number, jj: number): V3 => {
        const a = (kk / sides) * Math.PI * 2;
        const rr = prof(jj / rows);
        return [x + Math.sin(a) * rr, y + (jj / rows) * h, z + Math.cos(a) * rr];
      };
      m.pane(p(k, j), p(k + 1, j), p(k + 1, j + 1), p(k, j + 1), layer, -1, bright, WHITE, k / sides, (k + 1) / sides, j / rows, (j + 1) / rows);
    }
  }
  out.solid.rod([x, y + h, z], [x, y + h + 0.16, z], 0.012, 4, BEAM);
}

/** 板で挟んだ行灯看板（通りに直角に突き出す） */
function blade(out: Parts, x: number, y: number, z: number, h: number, layer: number): void {
  const d = 0.62;
  const t = 0.2;
  const g = out.glass;
  g.pane([x + t / 2, y, z + d], [x + t / 2, y, z], [x + t / 2, y + h, z], [x + t / 2, y + h, z + d], layer, -1, 1.35, WHITE);
  g.pane([x - t / 2, y, z], [x - t / 2, y, z + d], [x - t / 2, y + h, z + d], [x - t / 2, y + h, z], layer, -1, 1.35, WHITE);
  const m = out.solid;
  m.box(x, y, z + d + 0.02, t, h, 0.05, BEAM);
  m.box(x, y - 0.06, z + d / 2, t + 0.04, 0.06, d + 0.1, BEAM);
  m.box(x, y + h, z + d / 2, t + 0.1, 0.07, d + 0.16, BEAM);
  snowSlab(out.snow, x, y + h + 0.06, z + d / 2, t + 0.14, d + 0.2, 0.17, x);
  m.rod([x, y + h - 0.2, -0.1 + z - 0.3], [x, y + h - 0.2, z], 0.025, 5, METAL);
}

// ---- 各建物 ----

function ryokan(b: Building, out: Parts, tex: TownTextures, rng: Rng): void {
  const { width: w, depth: d } = b;
  const F0 = 3.3;
  const F = 2.75;
  const wall: Surface = rng() < 0.55
    ? { color: col(0xc9bda4), layer: DETAIL.plaster, rough: 0.9 }
    : { color: col(0x76502f), layer: DETAIL.wood, rough: 0.8 };
  const H = F0 + F * (b.floors - 1);
  const m = out.solid;
  m.box(0, -1.6, 0, w + 0.3, 1.75, d + 0.3, STONE);
  m.box(0, 0.1, 0, w, H - 0.1, d, wall);
  const bays = Math.max(4, Math.round((w - 0.4) / 1.75));
  const bw = (w - 0.4) / bays;
  const z = d / 2;

  // 通し柱と胴差
  for (let i = 0; i <= bays; i++) m.box(-w / 2 + 0.2 + i * bw, 0.1, z + 0.03, 0.17, H - 0.1, 0.16, BEAM);
  for (let f = 0; f < b.floors; f++) m.box(0, (f ? F0 + F * (f - 1) : F0) - 0.2, z + 0.05, w + 0.1, 0.24, 0.2, BEAM);

  sideTimber(out, w, d, H, F0, F);

  // 1 階：玄関と格子窓
  const door = Math.floor(bays / 2) - (bays % 2 === 0 ? 1 : 0);
  for (let i = 0; i < bays; i++) {
    const cx = -w / 2 + 0.2 + (i + 0.5) * bw;
    if (i === door || i === door + 1) {
      window3d(out, cx, 0.15, z, bw - 0.24, 2.45, FRONT.shopDoor, INNER.hall, 1.7, BEAM);
    } else {
      window3d(out, cx, 0.75, z, bw - 0.24, 1.75, FRONT.lattice, rng() < 0.7 ? INNER.room : INNER.shoji, 1.15, BEAM);
      m.box(cx, 0.1, z + 0.05, bw - 0.18, 0.6, 0.1, WOOD_DARK);
    }
  }
  const dx = -w / 2 + 0.2 + (door + 1) * bw;
  // 唐破風ふうの玄関屋根
  const pw = bw * 2 + 0.9;
  for (const s of [-1, 1]) m.box(dx + (s * pw) / 2 - s * 0.12, 0, z + 1.35, 0.17, 2.75, 0.17, WOOD_MID);
  const arch = (u: number): number => {
    const t = Math.abs(u - 0.5) * 2;
    return 3.42 - 0.62 * t * t * (3 - 2 * t) + 0.12 * t ** 6;
  };
  const pw2 = pw + 0.7;
  m.grid(18, 1, (u, v) => [dx + (u - 0.5) * pw2, arch(u), z + 1.75 - v * 1.85], KAWARA);
  m.grid(18, 1, (u, v) => [dx + (u - 0.5) * pw2, arch(u) - 0.16, z - 0.1 + v * 1.85], WOOD_DARK);
  m.grid(18, 1, (u, v) => [dx + (u - 0.5) * pw2, arch(u) - 0.18 + v * 0.2, z + 1.76], WOOD_MID);
  m.grid(18, 1, (u, v) => [dx + (u - 0.5) * (pw - 0.1), v ? arch(u) - 0.17 : 2.62, z + 1.42], { color: col(0xd8ccb0), layer: DETAIL.plaster });
  const vs = [0, 0.02, 0.08, 0.2, 0.4, 0.7, 1];
  const us = edgeStops(pw2, 0.3);
  out.snow.grid(us.length - 1, vs.length - 1, (u, v) => {
    const e = Math.min(1, Math.min(u, 1 - u) * pw2 / 0.3);
    const f = Math.min(1, v / 0.2);
    return [dx + (u - 0.5) * (pw2 + 0.06), arch(u) + 0.36 * Math.sqrt(Math.max(0, 1 - (1 - e) ** 2)) * Math.sqrt(Math.max(0, 1 - (1 - f) ** 2)), z + 1.8 - v * 1.9];
  }, SNOW, us, vs);
  // 看板と提灯
  const board = tex.front.sign(b.name, 'board');
  out.glass.pane([dx - 0.95, 2.62, z + 1.5], [dx + 0.95, 2.62, z + 1.5], [dx + 0.95, 3.12, z + 1.5], [dx - 0.95, 3.12, z + 1.5], board, -1, 0.62, WHITE);
  const paper = tex.front.sign(b.name.slice(0, 2), 'chochin');
  for (const s of [-1, 1]) chochin(out, dx + s * (pw / 2 + 0.18), 1.75, z + 1.45, 0.2, 0.52, paper, 1.25);
  const noren = tex.front.sign(b.name, 'noren');
  out.glass.pane([dx - bw + 0.1, 1.72, z + 0.2], [dx + bw - 0.1, 1.72, z + 0.2], [dx + bw - 0.1, 2.5, z + 0.2], [dx - bw + 0.1, 2.5, z + 0.2], noren, -2, 0.32, WHITE);

  // 上階：縁側と手すり、障子
  for (let f = 1; f < b.floors; f++) {
    const y = F0 + F * (f - 1);
    const out1 = f === 1 ? 0.95 : 0.8;
    m.box(0, y - 0.12, z + out1 / 2, w, 0.13, out1, WOOD_DARK);
    // 手すり
    m.box(0, y + 0.82, z + out1 - 0.04, w, 0.07, 0.09, WOOD_MID);
    m.box(0, y + 0.46, z + out1 - 0.04, w, 0.045, 0.05, WOOD_MID);
    m.box(0, y + 0.1, z + out1 - 0.04, w, 0.05, 0.05, WOOD_MID);
    snowSlab(out.snow, 0, y + 0.88, z + out1 - 0.04, w, 0.13, 0.1, f + b.seed);
    const posts = bays * 5;
    for (let i = 0; i <= posts; i++) {
      const px = -w / 2 + 0.05 + (i / posts) * (w - 0.1);
      const major = i % 5 === 0;
      (major ? m : out.fine).box(px, y, z + out1 - 0.04, major ? 0.1 : 0.035, major ? 0.95 : 0.83, major ? 0.1 : 0.035, WOOD_MID);
    }
    for (let i = 0; i <= bays; i += 1) m.box(-w / 2 + 0.2 + i * bw, y, z + out1 - 0.12, 0.11, F - 0.2, 0.11, BEAM);
    for (let i = 0; i < bays; i++) {
      const [inner, bright] = litInner(rng, [INNER.shoji, INNER.shoji, INNER.shojiVase, INNER.shojiPerson, INNER.room], 0.16);
      const cx = -w / 2 + 0.2 + (i + 0.5) * bw;
      window3d(out, cx, y + 0.12, z, bw - 0.2, 1.72, inner === INNER.room ? FRONT.sash : FRONT.shojiGrid, inner, bright * 1.15, BEAM, WARM_TINT, 0.05);
      out.glass.pane([cx - bw / 2 + 0.1, y + 1.96, z + 0.03], [cx + bw / 2 - 0.1, y + 1.96, z + 0.03], [cx + bw / 2 - 0.1, y + 2.4, z + 0.03], [cx - bw / 2 + 0.1, y + 2.4, z + 0.03], FRONT.fineLattice, inner, bright * 0.9, WARM_TINT);
    }
    sideWindows(out, b, y, rng, [INNER.shoji, INNER.room], FRONT.sash, BEAM);
    // 各階の庇
    if (f < b.floors - 1 || b.floors === 2) canopy(out, 0, y + F - 0.28, z, w + 0.5, 1.15, rng, 0.26);
  }
  canopy(out, 0, F0 - 0.05, z, w + 0.4, 0.4, rng, 0);

  backSide(out, b, [0, ...Array.from({ length: b.floors - 1 }, (_, f) => F0 + F * f)], rng, BEAM);
  // 屋根
  const top = gable(out, { w, d, y: H, pitch: 0.5, over: 1.25, side: 0.8, tile: KAWARA, snow: 0.62, seed: b.seed % 97, gableWall: wall });
  icicles(out.fine, -w / 2 - 0.5, w / 2 + 0.5, H - 1.25 * Math.tan(0.5) + 0.02, z + 1.25, rng, 0.75);
  // 正面の千鳥破風
  const gw = Math.min(5.2, w * 0.42);
  for (const mm of [out.solid, out.snow, out.glass, out.fine]) mm.at(0, 0, z + 0.2, -Math.PI / 2);
  gable(out, { w: 2.6, d: gw, y: H + 0.05, pitch: 0.62, over: 0.5, side: 0.35, tile: KAWARA, snow: 0.45, seed: b.seed % 53, gableWall: { color: col(0xd8ccb0), layer: DETAIL.plaster } });
  for (const mm of [out.solid, out.snow, out.glass, out.fine]) mm.pop();
  for (let i = -2; i <= 2; i++) m.box(i * gw * 0.13, H + 0.1, z + 1.52, 0.09, Math.max(0.2, (gw / 2 - Math.abs(i) * gw * 0.13) * 0.68), 0.08, BEAM);

  // 袖看板
  const lamp = tex.front.sign(b.name, 'lamp');
  blade(out, w / 2 - 0.35, 3.6, z + 1.0, 2.1, lamp);
  if (rng() < 0.55) {
    m.box(-w * 0.28, top - 1.2, -d * 0.2, 0.7, 2.1, 0.7, STONE);
    snowSlab(out.snow, -w * 0.28, top + 0.9, -d * 0.2, 0.86, 0.86, 0.3, 2);
    vent(b, out, -w * 0.28, top + 1.1, -d * 0.2, 1);
  }
}

/** 片流れの庇。t=0 なら雪なし */
function canopy(out: Parts, cx: number, y: number, z: number, w: number, d: number, rng: Rng, t: number): void {
  const drop = d * 0.36;
  const m = out.solid;
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  m.quad([x0, y - drop + 0.09, z + d], [x1, y - drop + 0.09, z + d], [x1, y + 0.09, z], [x0, y + 0.09, z], KAWARA);
  m.quad([x1, y - drop, z + d], [x0, y - drop, z + d], [x0, y, z], [x1, y, z], WOOD_DARK);
  m.quad([x0, y - drop, z + d], [x1, y - drop, z + d], [x1, y - drop + 0.09, z + d], [x0, y - drop + 0.09, z + d], BEAM);
  m.quad([x1, y - drop, z + d], [x1, y, z], [x1, y + 0.09, z], [x1, y - drop + 0.09, z + d], BEAM);
  m.quad([x0, y, z], [x0, y - drop, z + d], [x0, y - drop + 0.09, z + d], [x0, y + 0.09, z], BEAM);
  if (t > 0) {
    snowSlab(out.snow, cx, y - drop / 2 + 0.07, z + d / 2 + 0.03, w + 0.06, d + 0.08, t, cx + y, 0.36);
    icicles(out.fine, x0, x1, y - drop, z + d - 0.03, rng, 0.45);
  }
}

function machiya(b: Building, out: Parts, tex: TownTextures, rng: Rng): void {
  const { width: w, depth: d } = b;
  const H = 5.7;
  const m = out.solid;
  const z = d / 2;
  const wall: Surface = rng() < 0.5 ? { color: col(0x573a26), layer: DETAIL.wood, rough: 0.8 } : { color: col(0xbfb298), layer: DETAIL.plaster, rough: 0.9 };
  m.box(0, -1.6, 0, w + 0.2, 1.7, d + 0.2, STONE);
  m.box(0, 0.1, 0, w, H - 0.1, d, wall);
  for (const s of [-1, 1]) m.box((s * w) / 2 - s * 0.09, 0.1, z + 0.02, 0.2, H - 0.1, 0.16, BEAM);
  sideTimber(out, w, d, H, 3.1, 2.6);
  // 店先
  const n = Math.max(3, Math.round(w / 1.9));
  const bw = (w - 0.6) / n;
  const goods = rng() < 0.5 ? INNER.shop : INNER.goods;
  for (let i = 0; i < n; i++) window3d(out, -w / 2 + 0.3 + (i + 0.5) * bw, 0.14, z, bw - 0.12, 2.35, i % 2 ? FRONT.largeGlass : FRONT.shopDoor, goods, 1.5 + rng() * 0.3, BEAM);
  canopy(out, 0, 3.15, z, w + 0.3, 1.35, rng, 0.32);
  const style = tex.front.sign(b.name, 'board');
  const sw = Math.min(w * 0.6, 3.4);
  out.glass.pane([-sw / 2, 3.22, z + 0.55], [sw / 2, 3.22, z + 0.55], [sw / 2, 3.95, z + 0.45], [-sw / 2, 3.95, z + 0.45], style, -1, 0.7, WHITE);
  m.box(0, 3.18, z + 0.42, sw + 0.12, 0.8, 0.12, BEAM);
  snowSlab(out.snow, 0, 3.97, z + 0.45, sw + 0.2, 0.26, 0.14, 4);
  const noren = tex.front.sign(b.name, 'noren');
  out.glass.pane([-1.25, 1.75, z + 0.16], [1.25, 1.75, z + 0.16], [1.25, 2.46, z + 0.16], [-1.25, 2.46, z + 0.16], noren, -2, 0.32, WHITE);
  if (rng() < 0.75) {
    const paper = tex.front.sign(b.name, 'chochin');
    for (const s of [-1, 1]) chochin(out, s * (w / 2 - 0.45), 1.7, z + 0.75, 0.22, 0.6, paper, 1.2);
  }
  // 2 階の格子窓
  const k = Math.max(2, Math.round(w / 2.4));
  for (let i = 0; i < k; i++) {
    const [inner, bright] = litInner(rng, [INNER.shoji, INNER.room, INNER.curtain, INNER.shojiVase], 0.3);
    window3d(out, ((i + 0.5) / k - 0.5) * (w - 0.6), 3.98, z, (w - 0.6) / k - 0.5, 1.2, rng() < 0.5 ? FRONT.lattice : FRONT.shojiGrid, inner, bright, BEAM);
  }
  sideWindows(out, b, 3.3, rng, [INNER.room, INNER.curtain], FRONT.sash, BEAM);
  sideWindows(out, b, 0.2, rng, [INNER.room, INNER.curtain], FRONT.lattice, BEAM);
  backSide(out, b, [0, 3.1], rng, BEAM);
  gable(out, { w, d, y: H, pitch: 0.46, over: 0.95, tile: rng() < 0.5 ? KAWARA : METAL, snow: 0.56, seed: b.seed % 91, gableWall: wall });
  icicles(out.fine, -w / 2 - 0.3, w / 2 + 0.3, H - 0.95 * Math.tan(0.46) + 0.02, z + 0.95, rng, 0.6);
  if (rng() < 0.6) blade(out, -w / 2 + 0.3, 3.5, z + 0.35, 1.5, tex.front.sign(b.name, 'lamp'));
}

function house(b: Building, out: Parts, rng: Rng): void {
  const { width: w, depth: d } = b;
  const H = 5.5;
  const m = out.solid;
  const z = d / 2;
  const tone = [0xb9b2a4, 0x8d9aa6, 0x8a5c44, 0xa39a7c, 0x6c7a78, 0xc7c3bb][Math.floor(rng() * 6)]!;
  const wall: Surface = { color: col(tone), layer: DETAIL.metal, rough: 0.6 };
  const frame: Surface = { color: col(0xd5d6d4), rough: 0.4, snow: 1 };
  m.box(0, -2.2, 0, w + 0.05, 2.7, d + 0.05, { color: col(0x8a8c90), layer: DETAIL.plaster, rough: 0.9, snow: 0.6 });
  m.box(0, 0.5, 0, w, H - 0.5, d, wall);
  m.box(0, 2.9, 0, w + 0.05, 0.12, d + 0.05, { color: col(0x4a4a4c), rough: 0.5, snow: 1 });
  // 風除室つきの玄関
  const ex = (rng() < 0.5 ? -1 : 1) * (w / 2 - 1.5);
  const g = out.glass;
  const ez = z + 1.25;
  g.pane([ex - 0.95, 0.3, ez], [ex + 0.95, 0.3, ez], [ex + 0.95, 2.45, ez], [ex - 0.95, 2.45, ez], FRONT.curtainSash, INNER.hall, 0.85, WARM_TINT);
  g.pane([ex + 0.95, 0.3, ez], [ex + 0.95, 0.3, z], [ex + 0.95, 2.45, z], [ex + 0.95, 2.45, ez], FRONT.largeGlass, INNER.hall, 0.6, WARM_TINT);
  g.pane([ex - 0.95, 0.3, z], [ex - 0.95, 0.3, ez], [ex - 0.95, 2.45, ez], [ex - 0.95, 2.45, z], FRONT.largeGlass, INNER.hall, 0.6, WARM_TINT);
  m.box(ex, -1.2, z + 0.62, 2.0, 1.5, 1.35, { color: col(0x8a8c90), rough: 0.9, snow: 1 });
  m.box(ex, 2.45, z + 0.66, 2.1, 0.14, 1.5, frame);
  snowSlab(out.snow, ex, 2.58, z + 0.66, 2.16, 1.56, 0.42, b.seed % 31);
  // 居間の大窓と 2 階
  const inners = [INNER.curtain, INNER.curtain, INNER.room, INNER.tv];
  const [li, lb] = litInner(rng, inners, 0.08);
  window3d(out, -Math.sign(ex) * (w / 2 - 2), 0.85, z, 2.5, 1.7, FRONT.curtainSash, li, lb * 0.95, frame);
  for (let i = 0; i < 3; i++) {
    const [inner, bright] = litInner(rng, inners, 0.38);
    if (rng() < 0.85) window3d(out, ((i + 0.5) / 3 - 0.5) * (w - 0.4), 3.55, z, 1.5, 1.15, FRONT.curtainSash, inner, bright * 0.85, frame);
  }
  sideWindows(out, b, 0.4, rng, inners, FRONT.curtainSash, frame);
  sideWindows(out, b, 2.9, rng, inners, FRONT.curtainSash, frame);
  const roof: Surface = { color: col([0x7a2b26, 0x2f4a66, 0x3d4a40, 0x43444a][Math.floor(rng() * 4)]!), layer: DETAIL.metal, rough: 0.4 };
  const top = rng() < 0.55
    ? gable(out, { w, d, y: H, pitch: 0.55, over: 0.6, side: 0.45, tile: roof, snow: 0.52, seed: b.seed % 83, gableWall: wall })
    : turned(out, () => gable(out, { w: d, d: w, y: H, pitch: 0.62, over: 0.5, side: 0.5, tile: roof, snow: 0.5, seed: b.seed % 71, gableWall: wall }));
  icicles(out.fine, -w / 2, w / 2, H - 0.3, z + 0.55, rng, 0.35);
  if (rng() < 0.7) {
    m.at(w * 0.3, top - 1.5, -d * 0.18);
    m.cylinder(0.13, 0.13, 0, 2.1, 8, METAL);
    m.cylinder(0.2, 0.2, 2.05, 2.2, 8, METAL);
    m.pop();
    out.snow.mound(w * 0.3, top + 0.7, -d * 0.18, 0.21, 0.2, 0.21, SNOW, 8, 3);
    vent(b, out, w * 0.3, top + 0.8, -d * 0.18, 0.65);
  }
  // 灯油タンク
  const tx = -Math.sign(ex) * (w / 2 + 0.45);
  m.box(tx, 0.55, -d * 0.2, 0.42, 0.9, 1.15, { color: col(0xc9cbc8), rough: 0.4 });
  for (const s of [-0.4, 0.4]) m.box(tx, -0.6, -d * 0.2 + s, 0.34, 1.2, 0.05, METAL);
  snowSlab(out.snow, tx, 1.44, -d * 0.2, 0.46, 1.2, 0.32, 7);
}

/** 90°回して妻側を正面に向ける */
function turned(out: Parts, build: () => number): number {
  for (const m of [out.solid, out.snow, out.glass, out.fine]) m.at(0, 0, 0, Math.PI / 2);
  const top = build();
  for (const m of [out.solid, out.snow, out.glass, out.fine]) m.pop();
  return top;
}

function gassho(b: Building, out: Parts, rng: Rng): void {
  const { width: w, depth: d } = b;
  const H = 2.7;
  const m = out.solid;
  const z = d / 2;
  const wall: Surface = { color: col(0x54402e), layer: DETAIL.wood, rough: 0.85 };
  m.box(0, -2, 0, w - 0.4, 2.1, d - 0.2, STONE);
  m.box(0, 0.1, 0, w - 0.8, H - 0.1, d - 0.4, wall);
  const pitch = 1.02;
  const top = turned(out, () => gable(out, { w: d, d: w - 0.8, y: H, pitch, over: 0.85, side: 0.75, tile: THATCH, thick: 0.62, snow: 0.55, seed: b.seed % 67, gableWall: wall, wallW: d - 0.4, wallD: w - 0.8 }));
  // 1 階の障子と妻面の窓
  const n = 4;
  const bw = (w - 1.2) / n;
  for (let i = 0; i < n; i++) {
    const [inner, bright] = litInner(rng, [INNER.shoji, INNER.room, INNER.shojiPerson], 0.06);
    window3d(out, -(w - 1.2) / 2 + (i + 0.5) * bw, 0.45, z - 0.2, bw - 0.25, 1.75, FRONT.shojiGrid, inner, bright * 1.15, BEAM, WARM_TINT);
  }
  const half = (w - 0.8) / 2;
  [[H + 0.75, 3], [H + 2.7, 2], [H + 4.55, 1]].forEach(([y, count]) => {
    const room = half - (y! + 1.15 - H) / Math.tan(pitch);
    if (room < 0.45) return;
    for (let i = 0; i < count!; i++) {
      const cw = Math.min(1.15, (room * 2) / count! - 0.25);
      if (cw < 0.4) continue;
      window3d(out, ((i + 0.5) / count! - 0.5) * room * 1.9, y!, z - 0.2, cw, 1.05, FRONT.shojiGrid, rng() < 0.8 ? INNER.shoji : INNER.dark, 1 + rng() * 0.4, BEAM, WARM_TINT);
    }
    m.box(0, y! - 0.22, z - 0.12, room * 2 + 0.9, 0.13, 0.13, BEAM);
  });
  for (const s of [-1, 1]) m.box(s * (half - 0.05), 0.1, z - 0.14, 0.22, H, 0.2, BEAM);
  // 棟の押さえ木
  for (let i = 0; i < 5; i++) {
    const k = ((i + 0.5) / 5 - 0.5) * d;
    m.rod([-0.75, top - 0.25, k], [0.75, top - 0.25, k], 0.06, 5, BEAM);
  }
  icicles(out.fine, -half, half, H + 0.15, z + 0.72, rng, 0.12);
}

function bath(b: Building, out: Parts, tex: TownTextures): void {
  const { width: w, depth: d } = b;
  const rng = makeRng(77);
  const H = 3.9;
  const m = out.solid;
  const z = d / 2;
  m.box(0, -1.6, 0, w + 0.3, 1.75, d + 0.3, STONE);
  m.box(0, 0.1, 0, w, H, d, { color: col(0x4c3120), layer: DETAIL.wood, rough: 0.8 });
  const n = 6;
  const bw = (w - 0.4) / n;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + 0.2 + (i + 0.5) * bw;
    const door = i === 2 || i === 3;
    window3d(out, cx, door ? 0.15 : 1.1, z, bw - 0.2, door ? 2.5 : 1.55, door ? FRONT.shopDoor : FRONT.lattice, door ? INNER.hall : INNER.shoji, 1.55, BEAM);
    m.box(cx, 2.85, z + 0.05, bw - 0.1, 0.1, 0.12, BEAM);
  }
  const big = tex.front.sign('ゆ', 'noren');
  out.glass.pane([-bw, 1.55, z + 0.2], [bw, 1.55, z + 0.2], [bw, 2.6, z + 0.2], [-bw, 2.6, z + 0.2], big, -2, 0.42, WHITE);
  canopy(out, 0, 3.35, z, bw * 2 + 1.6, 1.6, rng, 0.34);
  const board = tex.front.sign('雪灯の湯', 'board');
  out.glass.pane([-1.7, 3.4, z + 0.5], [1.7, 3.4, z + 0.5], [1.7, 4.2, z + 0.42], [-1.7, 4.2, z + 0.42], board, -1, 0.85, WHITE);
  const paper = tex.front.sign('湯', 'chochin');
  for (const s of [-1, 1]) chochin(out, s * (bw + 0.55), 1.55, z + 1.25, 0.32, 0.85, paper, 1.3);
  gable(out, { w, d, y: H, pitch: 0.55, over: 1.2, side: 0.9, tile: KAWARA, snow: 0.62, seed: 9, gableWall: { color: col(0xcabd9f), layer: DETAIL.plaster } });
  icicles(out.fine, -w / 2, w / 2, H - 0.72, z + 1.2, rng, 0.8);
  // 湯気抜きの越屋根
  const ty = H + (d / 2) * Math.tan(0.55) - 0.6;
  m.box(0, ty, 0, 5, 1.5, 2.2, WOOD_MID);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) m.box(-2.2 + i * 0.55, ty + 0.75, s * 1.12, 0.3, 0.6, 0.06, BEAM);
  }
  for (const mm of [out.solid, out.snow]) mm.at(0, 0, 0);
  gable(out, { w: 5, d: 2.2, y: ty + 1.5, pitch: 0.5, over: 0.7, tile: KAWARA, snow: 0.45, seed: 21, gableWall: WOOD_MID });
  for (const mm of [out.solid, out.snow]) mm.pop();
  for (const x of [-1.6, 0, 1.6]) vent(b, out, x, ty + 1.6, 0.6, 1.9);
}

function lodge(b: Building, out: Parts, tex: TownTextures, rng: Rng): void {
  const { width: w, depth: d } = b;
  const H = 6;
  const m = out.solid;
  const z = d / 2;
  const wall: Surface = { color: col(0x7a5030), layer: DETAIL.wood, rough: 0.8 };
  m.box(0, -3, 0, w + 0.3, 3.4, d + 0.3, STONE);
  m.box(0, 0.4, 0, w, H - 0.4, d, wall);
  const n = 8;
  const bw = (w - 0.6) / n;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + 0.3 + (i + 0.5) * bw;
    window3d(out, cx, 0.5, z, bw - 0.2, 2.3, i === 3 || i === 4 ? FRONT.shopDoor : FRONT.largeGlass, rng() < 0.5 ? INNER.shop : INNER.hall, 1.4, WOOD_DARK);
    window3d(out, cx, 3.7, z, bw - 0.5, 1.5, FRONT.sash, rng() < 0.8 ? INNER.room : INNER.dark, 1.1, WOOD_DARK);
  }
  canopy(out, 0, 3.45, z, w + 0.4, 1.7, rng, 0.36);
  const board = tex.front.sign(b.name, 'board');
  out.glass.pane([-3.2, 5.35, z + 0.18], [3.2, 5.35, z + 0.18], [3.2, 6.7, z + 0.18], [-3.2, 6.7, z + 0.18], board, -1, 0.95, WHITE);
  m.box(0, 5.3, z + 0.08, 6.6, 1.45, 0.14, BEAM);
  gable(out, { w, d, y: H, pitch: 0.52, over: 1.1, side: 0.9, tile: METAL, snow: 0.62, seed: 31, gableWall: wall });
  icicles(out.fine, -w / 2, w / 2, H - 0.62, z + 1.1, rng, 0.6);
  // 立てかけたスキー板
  for (let i = 0; i < 13; i++) {
    const x = -w / 2 + 1 + i * 0.42 + rng() * 0.1;
    m.at(x, 0.0, z + 0.62, 0, -0.2);
    m.box(0, 0, 0, 0.075, 1.72 + rng() * 0.2, 0.025, { color: new THREE.Color().setHSL(rng(), 0.65, 0.42), rough: 0.3 });
    m.pop();
  }
  m.box(-w / 2 + 3.5, 0.85, z + 0.55, 5.8, 0.09, 0.09, WOOD_MID);
}

function shrine(b: Building, out: Parts): void {
  const { width: w, depth: d } = b;
  const m = out.solid;
  const red: Surface = { color: col(0xa8301c), rough: 0.55, snow: 0.7 };
  const wall: Surface = { color: col(0xcfc6b4), layer: DETAIL.plaster };
  const rng = makeRng(12);
  m.box(0, -1.8, 0, w + 1.2, 2.5, d + 1.2, STONE);
  m.box(0, 0.7, -0.6, w - 1.2, 2.9, d - 2, wall);
  const z = d / 2;
  for (const sx of [-1, -0.36, 0.36, 1]) {
    m.at(sx * (w / 2 - 0.3), 0.7, z - 0.3);
    m.cylinder(0.14, 0.13, 0, 2.9, 10, red);
    m.pop();
  }
  m.box(0, 3.25, z - 0.3, w - 0.2, 0.26, 0.24, red);
  m.box(0, 3.6, 0, w + 0.1, 0.22, d + 0.1, red);
  for (const s of [-1, 1]) window3d(out, s * 0.95, 0.95, z - 1.58, 1.6, 2.1, FRONT.lattice, INNER.shoji, 1.35, red);
  // 段
  for (let i = 0; i < 4; i++) m.box(0, -0.35 + i * 0.26, z + 1.7 - i * 0.34, 2.6, 0.26, 0.4, STONE);
  // しめ縄と鈴
  for (let i = 0; i < 10; i++) {
    const u = i / 10;
    const y = (t: number): number => 3.1 - Math.sin(t * Math.PI) * 0.22;
    m.rod([-1.6 + u * 3.2, y(u), z - 0.1], [-1.6 + (u + 0.1) * 3.2, y(u + 0.1), z - 0.1], 0.075 + Math.sin(u * Math.PI) * 0.05, 7, { color: col(0xb79a5b), layer: DETAIL.thatch });
  }
  gable(out, { w: w + 0.4, d: d + 0.4, y: 3.8, pitch: 0.62, over: 1.0, side: 0.8, tile: KAWARA, snow: 0.6, seed: 44, gableWall: wall });
  icicles(out.fine, -w / 2, w / 2, 3.2, z + 1.15, rng, 0.5);
}


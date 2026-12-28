import { clamp, fbm2, makeRng, noise2, smoothstep, type Rng } from './noise';
import {
  lanternSpots,
  LOOKOUT_S,
  fieldEdge,
  nearestRoad,
  RIVER_HALF,
  riverZ,
  roadAt,
  roads,
  snowFields,
  terrainHeight,
  TOWN_X,
  WORLD_HALF,
  type Road,
} from './world';

/** 町の配置データ（描画に依存しない）。 */

export type BuildingStyle = 'ryokan' | 'machiya' | 'house' | 'gassho' | 'bath' | 'lodge' | 'shrine';

export interface Building {
  x: number;
  z: number;
  y: number;
  /** 正面（ローカル +z）の向き */
  yaw: number;
  width: number;
  depth: number;
  floors: number;
  style: BuildingStyle;
  seed: number;
  /** 看板の文字 */
  name: string;
}

export type LampKind = 'gas' | 'street' | 'ski' | 'window' | 'vending' | 'toro';
export interface Lamp {
  x: number;
  y: number;
  z: number;
  /** 柱の向き（道路側） */
  yaw: number;
  kind: LampKind;
  color: readonly [number, number, number];
  power: number;
}

export interface Tree {
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  variant: number;
  /** 葉を落とした広葉樹 */
  bare: boolean;
}

export type PropKind =
  | 'vending'
  | 'post'
  | 'snowman'
  | 'parked'
  | 'pole'
  | 'mirror'
  | 'snowpole'
  | 'torii'
  | 'jizo'
  | 'bench'
  | 'sign'
  | 'nobori'
  | 'pylon';
export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seed: number;
}

export interface Lantern {
  x: number;
  y: number;
  z: number;
  yaw: number;
  reachX: number;
  reachZ: number;
}

export interface FootBridge {
  x: number;
  z: number;
  yaw: number;
}

export interface GuardRail {
  points: { x: number; y: number; z: number }[];
}

export interface Town {
  buildings: Building[];
  lamps: Lamp[];
  trees: Tree[];
  props: Prop[];
  lanterns: Lantern[];
  footBridges: FootBridge[];
  guardRails: GuardRail[];
  /** 電線を渡す電柱の列（props の pole と同じ位置） */
  poleLines: { x: number; y: number; z: number; yaw: number }[][];
}

export const WARM: readonly [number, number, number] = [1, 0.74, 0.46];
const AMBER: readonly [number, number, number] = [1, 0.72, 0.44];
const PALE: readonly [number, number, number] = [0.82, 0.92, 1];

const RYOKAN_NAMES = ['雪灯館', '山月楼', '白銀屋', '藤乃家', '瀧見荘', '古勢館', '松風閣', '朝霧亭', '銀嶺館', '川音'];
const SHOP_NAMES = ['そば処', '地酒', 'まんじゅう', '甘味処', '喫茶', '食堂', '土産', '豆腐', '射的', '酒場', '玉こん', '湯呑'];

/** ゲレンデ（木を生やさず照明を並べる）の範囲 */
export function slopeMask(x: number, z: number): number {
  const center = -26 + (z + 110) * 0.12 + Math.sin(z / 48) * 9;
  return smoothstep(27, 21, Math.abs(x - center)) * smoothstep(-103, -114, z);
}

export function overlaps(a: Building, b: Building, gap: number): boolean {
  const axes = [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2];
  const extent = (o: Building, ax: number, az: number): number => {
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    return (Math.abs(c * ax - s * az) * o.width + Math.abs(s * ax + c * az) * o.depth) / 2;
  };
  for (const yaw of axes) {
    const ax = Math.cos(yaw);
    const az = -Math.sin(yaw);
    const dist = Math.abs((a.x - b.x) * ax + (a.z - b.z) * az);
    if (dist > extent(a, ax, az) + extent(b, ax, az) + gap) return false;
  }
  return true;
}

/** 建物のローカル座標 → ワールド座標 */
export function toWorld(b: { x: number; z: number; yaw: number }, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return { x: b.x + lx * c + lz * s, z: b.z - lx * s + lz * c };
}

function footprintClear(b: Building, roadGap: number): boolean {
  for (let i = -1; i <= 1; i += 0.5) {
    for (let k = -1; k <= 1; k += 0.5) {
      const p = toWorld(b, (i * b.width) / 2, (k * b.depth) / 2);
      const hit = nearestRoad(p.x, p.z);
      if (hit && hit.edge < roadGap) return false;
      if (Math.abs(p.z - riverZ(p.x)) < RIVER_HALF + 2) return false;
    }
  }
  return true;
}

export function buildTown(): Town {
  const rng = makeRng(20261227);
  const town: Town = {
    buildings: [],
    lamps: [],
    trees: [],
    props: [],
    lanterns: lanternSpots.map(({ x, y, z, yaw, reachX, reachZ }) => ({ x, y, z, yaw, reachX, reachZ })),
    footBridges: [],
    guardRails: [],
    poleLines: [],
  };
  const loop = roads[0]!;
  const uptown = roads[1]!;

  placeFixed(town);
  placeRiverside(town, rng);
  placeAlong(town, rng, uptown, 14, uptown.length - 14);
  placeHamlet(town, rng, loop);
  placeStreetFurniture(town, rng, loop, uptown);
  for (const b of town.buildings) addWindowLight(town, b);
  placeTrees(town, rng);
  return town;
}

/** 環状路の道のり。つづら折りより手前は起点から、先は終点から数える */
const before = (m: number): number => m;
const after = (m: number): number => roads[0]!.length - m;

function add(town: Town, b: Building, gap = 0.5, roadGap = 1.1): boolean {
  if (!footprintClear(b, roadGap)) return false;
  if (town.buildings.some((o) => overlaps(o, b, gap))) return false;
  if (town.lanterns.some((l) => Math.hypot(l.x - b.x, l.z - b.z) < Math.hypot(b.width, b.depth) / 2 + 2)) return false;
  town.buildings.push(b);
  return true;
}

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(rng() * list.length)]!;

function placeFixed(town: Town): void {
  // 共同浴場：川の南、町の中央。湯けむりの源
  const bx = -14;
  add(town, {
    x: bx,
    z: riverZ(bx) + RIVER_HALF + 9.2,
    y: 0.1,
    yaw: Math.PI,
    width: 13,
    depth: 10,
    floors: 1,
    style: 'bath',
    seed: 3,
    name: 'ゆ',
  });
  // スキー場のロッジ
  add(town, { x: -22, z: -112, y: terrainHeight(-22, -106), yaw: 0, width: 22, depth: 9, floors: 2, style: 'lodge', seed: 8, name: '雪ノ瀬スキー場' });
  // 山道の途中の神社
  const shrine = { x: -58, z: 124 };
  const hit = nearestRoad(shrine.x, shrine.z);
  if (hit) {
    const yaw = Math.atan2(-42 - shrine.x, 112 - shrine.z);
    add(town, { ...shrine, y: terrainHeight(shrine.x, shrine.z) + 0.2, yaw, width: 6, depth: 6, floors: 1, style: 'shrine', seed: 5, name: '' });
    const g = toWorld({ ...shrine, yaw }, 0, 9);
    town.props.push({ kind: 'torii', x: g.x, z: g.z, y: terrainHeight(g.x, g.z), yaw, seed: 1 });
    for (const side of [-1, 1]) {
      const t = toWorld({ ...shrine, yaw }, side * 2.2, 5.6);
      town.lamps.push({ x: t.x, z: t.z, y: terrainHeight(t.x, t.z), yaw, kind: 'toro', color: AMBER, power: 1.6 });
    }
  }
}

function placeRiverside(town: Town, rng: Rng): void {
  // 北側：通りに面した並び
  let ryokan = 0;
  for (let x = -132; x < 134; ) {
    const big = rng() < 0.46;
    const width = big ? 11 + rng() * 5 : 6.4 + rng() * 2.6;
    const cx = x + width / 2;
    const slope = Math.atan2(riverZ(cx + 3) - riverZ(cx - 3), 6);
    const depth = big ? 10 + rng() * 3 : 8 + rng() * 2;
    const front = riverZ(cx) - 10.4 - 3.5 - 2.3;
    const ok = add(town, {
      x: cx + Math.sin(slope) * (depth / 2),
      z: front - (depth / 2) * Math.cos(slope),
      y: 0.05,
      yaw: -slope,
      width,
      depth,
      floors: big ? (rng() < 0.4 ? 4 : 3) : 2,
      style: big ? 'ryokan' : 'machiya',
      seed: Math.floor(rng() * 1e6),
      name: big ? RYOKAN_NAMES[ryokan++ % RYOKAN_NAMES.length]! : pick(rng, SHOP_NAMES),
    }, 0.35);
    x += ok ? width + 0.7 + (rng() < 0.18 ? 2.4 : rng() * 0.6) : 1.5;
  }
  // 南側：川に正面を向けた旅館
  for (let x = -138; x < 150; ) {
    const big = rng() < 0.6;
    const width = big ? 11 + rng() * 6 : 7 + rng() * 2.5;
    const cx = x + width / 2;
    const slope = Math.atan2(riverZ(cx + 3) - riverZ(cx - 3), 6);
    const depth = 9 + rng() * 3;
    const front = riverZ(cx) + RIVER_HALF + 3.6;
    const ok = add(town, {
      x: cx - Math.sin(slope) * (depth / 2),
      z: front + (depth / 2) * Math.cos(slope),
      y: 0.05,
      yaw: Math.PI - slope,
      width,
      depth,
      floors: big ? (rng() < 0.45 ? 4 : 3) : 2,
      style: big ? 'ryokan' : 'machiya',
      seed: Math.floor(rng() * 1e6),
      name: big ? RYOKAN_NAMES[ryokan++ % RYOKAN_NAMES.length]! : pick(rng, SHOP_NAMES),
    }, 0.4);
    x += ok ? width + 0.9 + rng() * 1.6 : 1.5;
  }
  for (const x of [-92, -44, 12, 62, 108]) {
    town.footBridges.push({ x, z: riverZ(x), yaw: -Math.atan2(riverZ(x + 2) - riverZ(x - 2), 4) });
  }
}

function placeAlong(town: Town, rng: Rng, road: Road, from: number, to: number): void {
  for (const side of [1, -1]) {
    for (let s = from; s < to; ) {
      const width = 7.5 + rng() * 3.5;
      const depth = 7 + rng() * 2;
      const p = roadAt(road, s + width / 2);
      const off = p.w + 2.6 + rng() * 1.8 + depth / 2;
      const x = p.x + p.tz * off * side;
      const z = p.z - p.tx * off * side;
      const ok = z > -100 && add(town, {
        x,
        z,
        y: p.h + 0.15,
        yaw: Math.atan2(p.x - x, p.z - z),
        width,
        depth,
        floors: 2,
        style: rng() < 0.25 ? 'machiya' : 'house',
        seed: Math.floor(rng() * 1e6),
        name: pick(rng, SHOP_NAMES),
      }, 2.2, 1.6);
      s += ok ? width + 4 + rng() * 9 : 3;
    }
  }
}

/** 山道の西側、合掌造りの集落 */
function placeHamlet(town: Town, rng: Rng, loop: Road): void {
  const lookout = roadAt(loop, LOOKOUT_S);
  for (const side of [1, -1]) {
    for (let s = after(302); s < after(140); ) {
      const width = 9 + rng() * 2.5;
      const depth = 8.5 + rng() * 1.5;
      const p = roadAt(loop, s + width / 2);
      const off = p.w + 5 + rng() * 5 + depth / 2;
      const x = p.x + p.tz * off * side;
      const z = p.z - p.tx * off * side;
      const y = terrainHeight(x, z);
      const ok = Math.abs(y - p.h) < 3.6 && Math.hypot(x - lookout.x, z - lookout.z) > 46 && add(town, {
        x,
        z,
        y: Math.max(y, p.h - 1) + 0.1,
        yaw: Math.atan2(p.x - x, p.z - z) + (rng() - 0.5) * 0.3,
        width,
        depth,
        floors: 1,
        style: 'gassho',
        seed: Math.floor(rng() * 1e6),
        name: '',
      }, 4, 2.6);
      s += ok ? width + 6 + rng() * 6 : 4;
    }
  }
}

function placeStreetFurniture(town: Town, rng: Rng, loop: Road, uptown: Road): void {
  const free = (x: number, z: number, r: number): boolean => {
    const hit = nearestRoad(x, z);
    if (hit && hit.edge < 0.55) return false;
    if (town.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 2.2 + r)) return false;
    return !town.buildings.some((b) => overlaps(b, { ...b, x, z, yaw: 0, width: r * 2, depth: r * 2 }, 0.1));
  };
  const prop = (kind: PropKind, x: number, z: number, yaw: number, r = 0.4): boolean => {
    if (!free(x, z, r)) return false;
    town.props.push({ kind, x, z, y: terrainHeight(x, z), yaw, seed: Math.floor(rng() * 1e6) });
    return true;
  };

  // ガス灯：川側に 15m ごと、対岸の遊歩道にも互い違いに
  for (let x = -122; x <= 140; x += 15) {
    const z = riverZ(x) - RIVER_HALF - 1.0;
    if (free(x, z, 0.2)) town.lamps.push({ x, z, y: 0.1, yaw: Math.PI, kind: 'gas', color: WARM, power: 11 });
    const x2 = x + 7.5;
    const z2 = riverZ(x2) + RIVER_HALF + 1.0;
    if (free(x2, z2, 0.2)) town.lamps.push({ x: x2, z: z2, y: 0.1, yaw: 0, kind: 'gas', color: WARM, power: 9 });
  }
  // 山道の道路灯
  const lampRow = (road: Road, from: number, to: number, step: number, color: Lamp['color'], power: number): void => {
    let side = 1;
    for (let s = from; s < to; s += step) {
      const p = roadAt(road, s);
      if (p.bridge) continue;
      const off = p.w + 1.15;
      for (const sd of [side, -side]) {
        const x = p.x + p.tz * off * sd;
        const z = p.z - p.tx * off * sd;
        if (!free(x, z, 0.25)) continue;
        town.lamps.push({ x, z, y: terrainHeight(x, z) - 0.3, yaw: Math.atan2(p.x - x, p.z - z), kind: 'street', color, power });
        break;
      }
      side = -side;
    }
  };
  lampRow(uptown, 20, uptown.length - 16, 27, WARM, 19);
  lampRow(loop, before(205), after(332), 44, AMBER, 20);
  lampRow(loop, after(315), after(26), 36, AMBER, 18);

  // 雪原：外周を街灯とスノーポールで縁取り、広さと形が夜でも分かるようにする
  for (const f of snowFields) {
    const len = Math.hypot(f.bx - f.ax, f.bz - f.az);
    const ux = (f.bx - f.ax) / len;
    const uz = (f.bz - f.az) / len;
    const total = 2 * len + 2 * Math.PI * f.r;
    let lit = -99;
    for (let s = 0; s < total; s += 8) {
      // 直線 → 半円 → 直線 → 半円の順に一周する
      const arc = Math.PI * f.r;
      const [cx, cz, a] =
        s < len ? [f.ax + ux * s, f.az + uz * s, 0]
        : s < len + arc ? [f.bx, f.bz, (s - len) / f.r]
        : s < 2 * len + arc ? [f.bx - ux * (s - len - arc), f.bz - uz * (s - len - arc), Math.PI]
        : [f.ax, f.az, Math.PI + (s - 2 * len - arc) / f.r];
      const nx = uz * Math.cos(a) + ux * Math.sin(a);
      const nz = -ux * Math.cos(a) + uz * Math.sin(a);
      let d = f.r + 1.2;
      for (let k = 0; k < 4; k++) d += 1.2 - fieldEdge(f, cx + nx * d, cz + nz * d);
      const x = cx + nx * d;
      const z = cz + nz * d;
      const yaw = Math.atan2(-nx, -nz);
      if (s - lit >= 30 && free(x, z, 0.25)) {
        town.lamps.push({ x, z, y: terrainHeight(x, z) - 0.3, yaw, kind: 'street', color: WARM, power: 24 });
        lit = s;
      } else prop('snowpole', x, z, yaw, 0.15);
    }
  }

  // ナイターの照明とリフト
  for (let z = -122; z > -300; z -= 26) {
    const center = -26 + (z + 110) * 0.12 + Math.sin(z / 48) * 9;
    for (const sd of [-1, 1]) {
      const x = center + sd * 23.5;
      town.lamps.push({ x, z, y: terrainHeight(x, z), yaw: sd > 0 ? -Math.PI / 2 : Math.PI / 2, kind: 'ski', color: PALE, power: 60 });
    }
    town.props.push({ kind: 'pylon', x: center + 15, z, y: terrainHeight(center + 15, z), yaw: 0, seed: 0 });
  }

  // 通りの小物
  for (const b of [...town.buildings]) {
    const r = makeRng(b.seed + 11);
    if (b.style === 'machiya' || b.style === 'house') {
      const p = toWorld(b, (r() < 0.5 ? -1 : 1) * (b.width / 2 - 0.9), b.depth / 2 + 0.55);
      if (r() < 0.42 && !town.props.some((o) => o.kind === 'vending' && Math.hypot(o.x - p.x, o.z - p.z) < 26)) {
        const hit = nearestRoad(p.x, p.z);
        if (hit && hit.edge > 0.6) {
          town.props.push({ kind: 'vending', x: p.x, z: p.z, y: b.y - 0.05, yaw: b.yaw, seed: b.seed });
          const g = toWorld({ ...p, yaw: b.yaw }, 0, 0.8);
          town.lamps.push({ x: g.x, z: g.z, y: b.y - 1.6, yaw: b.yaw, kind: 'vending', color: [0.75, 0.9, 1], power: 2.6 });
        }
      }
    }
    if (b.style === 'house' && r() < 0.6) {
      const q = toWorld(b, b.width / 2 + 1.9, b.depth / 2 - 1.6);
      prop('parked', q.x, q.z, b.yaw + Math.PI / 2, 1.5);
    }
    if ((b.style === 'gassho' || b.style === 'house') && r() < 0.5) {
      const q = toWorld(b, -b.width / 2 + 1 + r() * 2, b.depth / 2 + 2);
      prop('snowman', q.x, q.z, b.yaw + (r() - 0.5), 0.6);
    }
  }
  const plaza = roadAt(uptown, uptown.length * 0.5);
  for (let i = 0; i < 4; i++) prop('nobori', plaza.x - 12 + i * 4.2, plaza.z - plaza.w - 1.2, 0, 0.3);
  prop('post', 42, riverZ(42) - 10.4 - 3.5 - 0.8, 0, 0.3);
  prop('post', -8, plaza.z + plaza.w + 1.4, Math.PI, 0.3);
  prop('bench', plaza.x - 6, plaza.z + plaza.w + 1.3, Math.PI, 0.9);
  const look = roadAt(loop, LOOKOUT_S);
  prop('bench', look.x + 5, look.z - look.w - 1.6, Math.PI, 0.8);
  for (let i = 0; i < 6; i++) {
    const p = roadAt(loop, after(325) + i * 0.95);
    prop('jizo', p.x - p.tz * -(p.w + 1.7), p.z + p.tx * -(p.w + 1.7), Math.atan2(-p.tz, p.tx), 0.25);
  }

  // カーブミラー：曲がりのきつい所の外側
  for (const road of [loop, uptown]) {
    let last = -99;
    for (let s = 20; s < road.length - 10; s += 3) {
      const a = roadAt(road, s - 9);
      const b = roadAt(road, s + 9);
      const turn = a.tx * b.tz - a.tz * b.tx;
      if (Math.abs(turn) < 0.62 || s - last < 45) continue;
      const p = roadAt(road, s);
      const sd = turn > 0 ? 1 : -1;
      const off = p.w + 1.3;
      if (prop('mirror', p.x + p.tz * off * sd, p.z - p.tx * off * sd, Math.atan2(-p.tz * sd, p.tx * sd), 0.3)) last = s;
    }
  }

  // 山道のスノーポール（矢羽根）とガードレール
  for (let s = before(188); s < after(31); s += 13) {
    const p = roadAt(loop, s);
    if (p.bridge) continue;
    for (const sd of [1, -1]) {
      const off = p.w + 0.85;
      prop('snowpole', p.x + p.tz * off * sd, p.z - p.tx * off * sd, Math.atan2(-p.tx, -p.tz), 0.15);
    }
  }
  for (const sd of [1, -1]) {
    let run: GuardRail['points'] = [];
    const flush = (): void => {
      if (run.length > 6) town.guardRails.push({ points: run });
      run = [];
    };
    for (let s = before(201); s < after(44); s += 2) {
      const p = roadAt(loop, s);
      const nx = p.tz * sd;
      const nz = -p.tx * sd;
      const off = p.w + 1.5;
      const x = p.x + nx * off;
      const z = p.z + nz * off;
      const drop = p.h - terrainHeight(p.x + nx * (p.w + 9), p.z + nz * (p.w + 9));
      const clear = !town.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 4) && (nearestRoad(x, z)?.edge ?? 9) > 1.2;
      if (drop > 1.6 && clear && !p.bridge) run.push({ x, z, y: p.h });
      else flush();
    }
    flush();
  }

  // 電柱と電線
  const line: Town['poleLines'][number] = [];
  for (let s = 12; s < uptown.length * 0.93; s += 25) {
    for (const ds of [0, 4, -4, 8]) {
      const p = roadAt(uptown, s + ds);
      const off = p.w + 1.0;
      const x = p.x - p.tz * off;
      const z = p.z + p.tx * off;
      if (!free(x, z, 0.2)) continue;
      const pole = { x, z, y: terrainHeight(x, z) - 0.3, yaw: Math.atan2(p.tx, p.tz) };
      town.props.push({ kind: 'pole', ...pole, seed: line.length });
      line.push(pole);
      break;
    }
  }
  town.poleLines.push(line);

  // 標識
  for (const [road, s] of [[loop, before(214)], [loop, after(463)], [loop, after(323)], [uptown, 29], [uptown, 215]] as const) {
    const p = roadAt(road, s);
    const off = p.w + 1.1;
    prop('sign', p.x + p.tz * off, p.z - p.tx * off, Math.atan2(-p.tx, -p.tz), 0.2);
  }
}

/** 窓や入口からこぼれる光 */
function addWindowLight(town: Town, b: Building): void {
  const power: Record<BuildingStyle, number> = { ryokan: 3.2, machiya: 3.4, house: 1.5, gassho: 3, bath: 4.2, lodge: 5, shrine: 1.4 };
  const n = Math.max(1, Math.round(b.width / 4.5));
  for (let i = 0; i < n; i++) {
    const p = toWorld(b, ((i + 0.5) / n - 0.5) * b.width, b.depth / 2 + 0.9);
    town.lamps.push({ x: p.x, z: p.z, y: b.y - 2.4, yaw: b.yaw, kind: 'window', color: b.style === 'lodge' ? [1, 0.75, 0.45] : WARM, power: power[b.style] });
  }
  if (b.style === 'ryokan' || b.style === 'machiya') {
    const p = toWorld(b, 0, -b.depth / 2 - 0.9);
    town.lamps.push({ x: p.x, z: p.z, y: b.y - 2.4, yaw: b.yaw, kind: 'window', color: WARM, power: 2 });
  }
  if (b.style === 'gassho' || b.style === 'house') {
    for (const sd of [-1, 1]) {
      const p = toWorld(b, sd * (b.width / 2 + 0.9), 0);
      town.lamps.push({ x: p.x, z: p.z, y: b.y - 2.4, yaw: b.yaw, kind: 'window', color: WARM, power: power[b.style] * 0.4 });
    }
  }
}

function placeTrees(town: Town, rng: Rng): void {
  const step = 4.6;
  const cell = 16;
  const near = new Map<string, Building[]>();
  for (const b of town.buildings) {
    const r = Math.hypot(b.width, b.depth) / 2 + 4;
    for (let cx = Math.floor((b.x - r) / cell); cx <= Math.floor((b.x + r) / cell); cx++) {
      for (let cz = Math.floor((b.z - r) / cell); cz <= Math.floor((b.z + r) / cell); cz++) {
        const key = `${cx},${cz}`;
        near.set(key, [...(near.get(key) ?? []), b]);
      }
    }
  }
  const lamps = town.lamps.filter((l) => l.kind === 'gas' || l.kind === 'street' || l.kind === 'toro');
  const look = roadAt(roads[0]!, LOOKOUT_S);
  for (let gz = -WORLD_HALF + 4; gz < WORLD_HALF - 4; gz += step) {
    for (let gx = -WORLD_HALF + 4; gx < WORLD_HALF - 4; gx += step) {
      const x = gx + (rng() - 0.5) * step * 0.9;
      const z = gz + (rng() - 0.5) * step * 0.9;
      const roll = rng();
      const yaw = rng() * Math.PI * 2;
      const size = rng();
      const kind = rng();
      const river = Math.abs(z - riverZ(x));
      if (river < 12 && Math.abs(x) < TOWN_X + 22) continue;
      if (river < RIVER_HALF + 5) continue;
      const hit = nearestRoad(x, z);
      const edge = hit?.edge ?? 60;
      if (edge < 3.4) continue;
      const density = clamp(0.5 + fbm2(x / 38, z / 38, 3, 12) * 1.5, 0, 1);
      const inTown = smoothstep(60, 24, river) * smoothstep(210, 170, Math.abs(x));
      const uptown = smoothstep(-102, -92, z) * smoothstep(40, 20, edge) * (z < 0 ? 1 : 0);
      let p = density * (1 - inTown * 0.93) * (1 - uptown * 0.72);
      // 展望地点から町を見下ろす視界を開けておく
      const ang = Math.atan2(x - look.x, look.z - z);
      if (z < look.z + 1 && z > 24) {
        // 梢が視線より下に収まる所には、斜面が間延びしないよう林を残す
        const low = terrainHeight(x, z) + 15 < look.h + 0.5 - (look.z - z) * 0.1 ? 0.75 : 0;
        p *= Math.max(low, smoothstep(0.85, 1.1, Math.abs(ang)));
      }
      p *= 1 - slopeMask(x, z);
      // 合掌造りの集落は田んぼの雪原に
      p *= 1 - smoothstep(46, 22, Math.hypot((x + 118) / 1.3, z - 74)) * 0.9;
      if (roll > p * 0.8) continue;
      const list = near.get(`${Math.floor(x / cell)},${Math.floor(z / cell)}`);
      if (list?.some((b) => overlaps(b, { ...b, x, z, yaw: 0, width: 4.4, depth: 4.4 }, 0))) continue;
      if (lamps.some((l) => Math.abs(l.x - x) < 3 && Math.abs(l.z - z) < 3)) continue;
      if (town.lanterns.some((l) => Math.hypot(l.x - x, l.z - z) < 5)) continue;
      if (town.props.some((o) => Math.abs(o.x - x) < 2.6 && Math.abs(o.z - z) < 2.6)) continue;
      const bare = kind < 0.13 + inTown * 0.4;
      // 道の近くは幹が太すぎると視界を塞ぐので少し小さめに
      const scale = (bare ? 0.7 + size * 0.5 : 0.62 + size * size * 0.75) * (edge < 7 ? 0.82 : 1);
      town.trees.push({ x, z, y: terrainHeight(x, z) - 0.15, scale, yaw, variant: Math.floor(noise2(x, z, 4) * 2 + 2) % 4, bare });
    }
  }
}

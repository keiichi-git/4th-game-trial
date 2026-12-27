import { clamp, fbm2, lerp, noise2, ridged2, smoothstep } from './noise';

/**
 * 地形・川・道路網。座標は x=東、z=南、y=上（メートル）。
 * 走れる場所は「道路の中心線からの距離」だけで決まり、描画と物理が同じ関数を使う。
 */

export const WORLD_HALF = 320;
export const WATER_Y = -2.7;
export const RIVER_HALF = 4.4;
/** 石積みの護岸がある（＝温泉街の）範囲 */
export const TOWN_X = 146;

export function riverZ(x: number): number {
  return 6 * Math.sin(x / 55) + 3 * Math.sin(x / 23 + 1);
}

type ControlPoint = readonly [x: number, z: number, h: number, halfWidth?: number];

export interface RoadSample {
  x: number;
  z: number;
  h: number;
  /** 片側の幅 */
  w: number;
  tx: number;
  tz: number;
  s: number;
  bridge: boolean;
}

export interface Road {
  id: 'loop' | 'uptown';
  closed: boolean;
  length: number;
  samples: RoadSample[];
}

const streetZ = (x: number): number => riverZ(x) - 10.4;

const streetPoints: ControlPoint[] = [];
for (let x = -124; x <= 128; x += 18) streetPoints.push([x, streetZ(x), 0, 3.5]);

const LOOP: ControlPoint[] = [
  ...streetPoints,
  [142, -10, 0, 3.6],
  [159, -15, 0, 3.7],
  [172, -9.5, 0.1, 3.7],
  [177, 4, 0.5, 3.3],
  [177, 22, 0.6, 3.5],
  // つづら折り：2 つのヘアピンで登る
  [171, 42, 2.6, 3.6],
  [154, 57, 5, 3.6],
  [128, 60, 7.6, 3.6],
  [108, 65, 9.8, 4.2],
  [101, 77, 11.4, 4.6],
  [111, 89, 13, 4.2],
  [134, 93, 15.3, 3.6],
  [153, 99, 17.4, 4.2],
  [159, 111, 19, 4.6],
  [148, 122, 20.6, 4.2],
  [122, 125, 23, 3.6],
  [96, 119, 25.2, 3.6],
  [68, 122, 26.4, 3.8],
  [40, 135, 27, 4.4],
  [12, 140, 27.3, 6.2],
  [-16, 133, 26, 4.2],
  [-42, 118, 23, 3.6],
  [-62, 99, 19.5, 3.7],
  [-86, 88, 16, 3.6],
  [-112, 91, 12.5, 3.6],
  [-135, 84, 9, 3.6],
  [-151, 66, 6, 3.6],
  [-161, 44, 3, 3.6],
  [-165, 22, 0.7, 3.5],
  [-165, 2, 0.5, 3.3],
  [-162, -13, 0.1, 3.7],
  [-150, -20, 0, 3.7],
  [-137, -16.5, 0, 3.6],
];

const UPTOWN: ControlPoint[] = [
  [30, streetZ(30), 0, 3.2],
  [31, -24, 0.4, 3.2],
  [36, -47, 1.7, 3.3],
  [29, -72, 3.4, 3.6],
  [8, -90, 4.7, 5.5],
  [-20, -96, 5, 7.5],
  [-48, -91, 4.7, 4.6],
  [-69, -74, 3.4, 3.5],
  [-77, -50, 1.8, 3.3],
  [-76, -28, 0.4, 3.2],
  [-76, streetZ(-76), 0, 3.2],
];

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t2 * t);
}

function buildRoad(id: Road['id'], points: readonly ControlPoint[], closed: boolean): Road {
  const n = points.length;
  const at = (i: number): ControlPoint => {
    if (closed) return points[((i % n) + n) % n]!;
    return points[clamp(i, 0, n - 1)]!;
  };
  // 細かく評価してから等間隔（約 1.5m）に取り直す
  const dense: { x: number; z: number; h: number; w: number; s: number }[] = [];
  const segments = closed ? n : n - 1;
  let s = 0;
  for (let i = 0; i < segments; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 40; k++) {
      const t = k / 40;
      const x = catmull(p0[0], p1[0], p2[0], p3[0], t);
      const z = catmull(p0[1], p1[1], p2[1], p3[1], t);
      const h = catmull(p0[2], p1[2], p2[2], p3[2], t);
      const w = lerp(p1[3] ?? 3.5, p2[3] ?? 3.5, smoothstep(0, 1, t));
      const prev = dense[dense.length - 1];
      if (prev) s += Math.hypot(x - prev.x, z - prev.z);
      dense.push({ x, z, h, w, s });
    }
  }
  const last = closed ? points[0]! : points[n - 1]!;
  const tail = dense[dense.length - 1]!;
  s += Math.hypot(last[0] - tail.x, last[1] - tail.z);
  dense.push({ x: last[0], z: last[1], h: last[2], w: last[3] ?? 3.5, s });

  const count = Math.round(s / 1.5);
  const samples: RoadSample[] = [];
  let j = 0;
  for (let i = 0; i <= count; i++) {
    const target = (i / count) * s;
    while (j < dense.length - 2 && dense[j + 1]!.s < target) j++;
    const a = dense[j]!;
    const b = dense[j + 1]!;
    const t = b.s > a.s ? (target - a.s) / (b.s - a.s) : 0;
    const x = lerp(a.x, b.x, t);
    const z = lerp(a.z, b.z, t);
    samples.push({
      x,
      z,
      h: lerp(a.h, b.h, t),
      w: lerp(a.w, b.w, t),
      tx: 0,
      tz: 0,
      s: target,
      bridge: Math.abs(z - riverZ(x)) < RIVER_HALF + 5.6,
    });
  }
  for (let i = 0; i < samples.length; i++) {
    const wrap = closed ? samples.length - 1 : 0;
    const a = samples[i > 0 ? i - 1 : wrap ? wrap - 1 : 0]!;
    const b = samples[i < samples.length - 1 ? i + 1 : wrap ? 1 : i]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    samples[i]!.tx = (b.x - a.x) / len;
    samples[i]!.tz = (b.z - a.z) / len;
  }
  return { id, closed, length: s, samples };
}

export const roads: readonly Road[] = [buildRoad('loop', LOOP, true), buildRoad('uptown', UPTOWN, false)];

/** 町を見下ろす展望所の位置（環状路で最も南の点） */
export const LOOKOUT_S = roads[0]!.samples.reduce((a, b) => (b.z > a.z ? b : a)).s;

export function roadAt(road: Road, s: number): RoadSample {
  const u = road.closed ? ((s % road.length) + road.length) % road.length : clamp(s, 0, road.length);
  const f = (u / road.length) * (road.samples.length - 1);
  const i = Math.min(road.samples.length - 2, Math.floor(f));
  const a = road.samples[i]!;
  const b = road.samples[i + 1]!;
  const t = f - i;
  return {
    x: lerp(a.x, b.x, t),
    z: lerp(a.z, b.z, t),
    h: lerp(a.h, b.h, t),
    w: lerp(a.w, b.w, t),
    tx: lerp(a.tx, b.tx, t),
    tz: lerp(a.tz, b.tz, t),
    s: u,
    bridge: a.bridge && b.bridge,
  };
}

// ---- かまくら ----

export interface LanternSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** 入口の前。除雪の雪を切り開いておく */
  gateX: number;
  gateZ: number;
}

/** 道路上で (x,z) に最も近い点の道のり */
export function stationNear(road: Road, x: number, z: number): number {
  return road.samples.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).s;
}

function placeLantern(road: Road, s: number, side: 1 | -1): LanternSpot {
  const p = roadAt(road, s);
  const at = (off: number, sd: number): { x: number; z: number } => ({ x: p.x + p.tz * off * sd, z: p.z - p.tx * off * sd });
  let sd: number = side;
  let c = at(p.w + 2.3, sd);
  if (Math.abs(c.z - riverZ(c.x)) < RIVER_HALF + 1.2) c = at(p.w + 2.3, (sd = -sd));
  const g = at(p.w + 0.2, sd);
  // 来る車のほうへ少し振り向けて、入口が遠くから見えるようにする
  return { ...c, y: p.h, yaw: Math.atan2(p.x - p.tx * 5 - c.x, p.z - p.tz * 5 - c.z), gateX: g.x - p.tx * 0.9, gateZ: g.z - p.tz * 0.9 };
}

const LOOP_SPOTS: readonly [x: number, z: number, side: 1 | -1][] = [
  [-63, -6, -1],
  [18, -10, -1],
  [172, 40, 1],
  [101, 77, -1],
  [159, 111, 1],
  [12, 140, 1],
  [-50, 111, -1],
  [-128, 87, -1],
];
const UPTOWN_SPOTS: readonly [f: number, side: 1 | -1][] = [
  [0.2, 1],
  [0.4, -1],
  [0.64, -1],
  [0.86, 1],
];
export const lanternSpots: readonly LanternSpot[] = [
  ...LOOP_SPOTS.map(([x, z, side]) => placeLantern(roads[0]!, stationNear(roads[0]!, x, z), side)),
  ...UPTOWN_SPOTS.map(([f, side]) => placeLantern(roads[1]!, f * roads[1]!.length, side)),
];

// ---- 最近傍検索（空間グリッド） ----

const CELL = 16;
const GRID = Math.ceil((WORLD_HALF * 2) / CELL);
/** これより遠い道路は「遠い」としか分からない */
export const FAR = 48;
const cells: number[][] = Array.from({ length: GRID * GRID }, () => []);
interface Segment {
  a: RoadSample;
  b: RoadSample;
  road: Road;
}
const segmentList: Segment[] = [];

for (const road of roads) {
  for (let i = 0; i < road.samples.length - 1; i++) {
    const a = road.samples[i]!;
    const index = segmentList.push({ a, b: road.samples[i + 1]!, road }) - 1;
    const reach = FAR + 8;
    const x0 = clamp(Math.floor((a.x - reach + WORLD_HALF) / CELL), 0, GRID - 1);
    const x1 = clamp(Math.floor((a.x + reach + WORLD_HALF) / CELL), 0, GRID - 1);
    const z0 = clamp(Math.floor((a.z - reach + WORLD_HALF) / CELL), 0, GRID - 1);
    const z1 = clamp(Math.floor((a.z + reach + WORLD_HALF) / CELL), 0, GRID - 1);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        // セルの中心から見て届く線分だけを登録する
        const mx = (cx + 0.5) * CELL - WORLD_HALF;
        const mz = (cz + 0.5) * CELL - WORLD_HALF;
        if (Math.hypot(mx - a.x, mz - a.z) < FAR + CELL) cells[cz * GRID + cx]!.push(index);
      }
    }
  }
}

export interface RoadHit {
  /** 路肩からの距離（負なら道路の上） */
  edge: number;
  /** 中心線からの距離 */
  center: number;
  height: number;
  bridge: boolean;
  tx: number;
  tz: number;
  s: number;
  road: Road;
}

export function nearestRoad(x: number, z: number): RoadHit | null {
  const cx = Math.floor((x + WORLD_HALF) / CELL);
  const cz = Math.floor((z + WORLD_HALF) / CELL);
  if (cx < 0 || cz < 0 || cx >= GRID || cz >= GRID) return null;
  const list = cells[cz * GRID + cx]!;
  let best = Infinity;
  let hit: Segment | null = null;
  let hitT = 0;
  let hitCenter = 0;
  // 道が近接・合流する所で高さが段差にならないよう、距離で重み付けして平均する
  let weight = 0;
  let height = 0;
  for (const index of list) {
    const seg = segmentList[index]!;
    const { a, b } = seg;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const center = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    const edge = center - lerp(a.w, b.w, t);
    const q = 1 / (Math.max(0, edge + 4) + 0.35);
    const w = q * q * q * q;
    weight += w;
    height += w * lerp(a.h, b.h, t);
    if (edge < best) {
      best = edge;
      hit = seg;
      hitT = t;
      hitCenter = center;
    }
  }
  if (!hit || best > FAR) return null;
  const h = best < 0 && !hit.a.bridge ? lerp(lerp(hit.a.h, hit.b.h, hitT), height / weight, smoothstep(-1.5, 0, best)) : height / weight;
  return {
    edge: best,
    center: hitCenter,
    height: hit.a.bridge ? lerp(hit.a.h, hit.b.h, hitT) : h,
    bridge: hit.a.bridge,
    tx: lerp(hit.a.tx, hit.b.tx, hitT),
    tz: lerp(hit.a.tz, hit.b.tz, hitT),
    s: lerp(hit.a.s, hit.b.s, hitT),
    road: hit.road,
  };
}

// ---- 地形 ----

/** 道路や川を考えない、もとの山の形 */
export function naturalHeight(x: number, z: number): number {
  const south = Math.max(0, z - 30);
  const north = Math.max(0, -z - 62);
  // 斜面は一定の高さで頭打ちにし、その先は遠景の山並みに任せる（空が塞がらないように）
  const rise = (d: number, slope: number, cap: number): number => cap * (1 - Math.exp((-d * slope) / cap));
  let h = rise(south, 0.23, 90) + rise(Math.max(0, z - 150), 0.24, 26);
  h += rise(north, 0.075, 22) + rise(Math.max(0, -z - 112), 0.44, 92);
  const r = Math.hypot(x, z);
  h += rise(Math.max(0, Math.abs(x) - 205), 0.2, 26) * smoothstep(14, 70, Math.abs(z - riverZ(x)));
  const rough = smoothstep(18, 70, Math.abs(z - riverZ(x)));
  h += fbm2(x / 46, z / 46, 4, 5) * 7 * rough;
  h += fbm2(x / 9, z / 9, 2, 9) * 0.35;
  if (r > 230) {
    // 遠景の山並み。川筋（東西）は谷として開けておく
    const valley = smoothstep(30, 620, Math.abs(z - riverZ(clamp(x, -400, 400))) + Math.max(0, r - 1300) * 0.5);
    const m = ridged2(x / 760 + 3.1, z / 760 + 1.7, 5, 41);
    h += smoothstep(260, 1500, r) * valley * 1.25 * rise(Math.max(0, m * 540 - 70), 1, 360);
  }
  return h;
}

/** 川を掘り込む。戻り値は [高さ, 川岸からの距離] */
function carveRiver(x: number, z: number, h: number): number {
  const d = Math.abs(z - riverZ(x)) - RIVER_HALF;
  if (d > 30) return h;
  const town = smoothstep(TOWN_X + 14, TOWN_X - 4, Math.abs(x));
  // 護岸の壁より外側で落とし込み、粗い格子の地面が壁から突き出さないようにする
  const width = lerp(3.8, 1.5, town);
  const bed = WATER_Y - 0.55;
  return lerp(bed + noise2(x * 0.5, z * 0.5, 3) * 0.35, h, smoothstep(lerp(-0.2, 0.75, town), width, d));
}

const lookout = roadAt(roads[0]!, LOOKOUT_S);

/** 除雪で寄せられた路肩の雪の高さ */
export function bankHeight(x: number, z: number, edge: number): number {
  const mountain = smoothstep(26, 60, Math.abs(z - riverZ(x)));
  let cut = 1;
  for (const l of lanternSpots) {
    if (Math.abs(l.gateX - x) > 3.2 || Math.abs(l.gateZ - z) > 3.2) continue;
    const d = Math.hypot(l.gateX - x, l.gateZ - z);
    if (d < 3.2) cut = Math.min(cut, smoothstep(1.5, 3.2, d));
  }
  // 展望所の谷側は、町が見えるように低く除雪してある
  const view = z < lookout.z ? smoothstep(34, 22, Math.abs(x - lookout.x)) * smoothstep(20, 10, lookout.z - z) : 0;
  cut *= 1 - 0.82 * view;
  const top = cut * lerp(0.42, 1.15, mountain) * (1 + noise2(x / 3.1, z / 3.1, 77) * 0.28 + noise2(x / 1.1, z / 1.1, 78) * 0.1);
  const rise = smoothstep(-0.25, lerp(0.6, 0.95, mountain), edge);
  const fall = 1 - smoothstep(lerp(0.9, 1.5, mountain), lerp(2.2, 5.5, mountain), edge) * lerp(1, 0.72, mountain);
  return top * rise * fall;
}

/** 橋の下など、描画する地面の高さ */
export function terrainHeight(x: number, z: number): number {
  const natural = naturalHeight(x, z);
  const hit = nearestRoad(x, z);
  let h = natural;
  if (hit) {
    const reach = 10 + Math.abs(natural - hit.height) * 1.6;
    const t = smoothstep(0.8, Math.min(FAR - 2, reach), hit.edge);
    h = lerp(hit.height, natural, t);
    if (hit.edge > -0.4 && hit.edge < 8 && !hit.bridge) h += bankHeight(x, z, hit.edge);
  }
  // かまくらの敷地は道と同じ高さに均し、入口が斜面に埋もれないようにする
  for (const l of lanternSpots) {
    if (Math.abs(l.x - x) > 4.6 || Math.abs(l.z - z) > 4.6) continue;
    const d = Math.hypot(l.x - x, l.z - z);
    if (d < 4.6 && (!hit || hit.edge > -0.4)) h = lerp(l.y - 0.02, h, smoothstep(2.3, 4.6, d));
  }
  return carveRiver(x, z, h);
}

/** 車が乗る面の高さ（橋は橋桁の上） */
export function surfaceHeight(x: number, z: number): number {
  const hit = nearestRoad(x, z);
  if (!hit) return naturalHeight(x, z);
  if (hit.edge > 0.2 && !hit.bridge) return terrainHeight(x, z);
  // 圧雪のわだちによる細かな揺れ
  const bump = noise2(x * 0.9, z * 0.9, 61) * 0.018 + noise2(x * 0.23, z * 0.23, 62) * 0.03;
  const bank = hit.bridge ? 0 : bankHeight(x, z, hit.edge) * (hit.edge > -0.4 ? 1 : 0);
  return hit.height + bump + bank;
}

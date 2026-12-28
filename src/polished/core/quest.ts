/**
 * 町に点在する「かまくら」に灯りをともす。通り過ぎるだけでは足りず、
 * そばに少しいる（速度を落とす）と火が移る。すべてともると花火が上がる。
 */

/** 灯りが移る距離（m） */
export const LIGHT_RADIUS = 11;
/** 火が移るまでの秒数 */
export const LIGHT_SECONDS = 1.1;

export interface QuestSpot {
  x: number;
  z: number;
  /** 道幅の広い所では、ここまで範囲を道の反対側へ伸ばす（なければ x, z のまわりだけ） */
  reachX?: number;
  reachZ?: number;
}

/** 灯りの届く範囲の芯（かまくらから道の反対側へ伸びる線分）までの距離 */
export function spotDistance(p: QuestSpot, x: number, z: number): number {
  const dx = (p.reachX ?? p.x) - p.x;
  const dz = (p.reachZ ?? p.z) - p.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - p.x) * dx + (z - p.z) * dz) / len2)) : 0;
  return Math.hypot(p.x + dx * t - x, p.z + dz * t - z);
}

export interface Quest {
  lit: boolean[];
  /** 0〜1。火の移り具合 */
  charge: number[];
  count: number;
  /** 最初に動き出してからの秒数（全部ともすと止まる） */
  time: number;
  started: boolean;
  finished: boolean;
}

export function newQuest(total: number): Quest {
  return { lit: new Array<boolean>(total).fill(false), charge: new Array<number>(total).fill(0), count: 0, time: 0, started: false, finished: false };
}

/** この更新で新しくともった番号を返す（なければ -1） */
export function updateQuest(q: Quest, spots: readonly QuestSpot[], x: number, z: number, moving: boolean, dt: number): number {
  if (moving) q.started = true;
  if (q.started && !q.finished) q.time += dt;
  let done = -1;
  for (let i = 0; i < spots.length; i++) {
    if (q.lit[i]) continue;
    const near = spotDistance(spots[i]!, x, z) <= LIGHT_RADIUS;
    // 離れると、種火がゆっくり消えていく
    q.charge[i] = Math.min(1, Math.max(0, q.charge[i]! + (near ? dt / LIGHT_SECONDS : -dt / 6)));
    if (q.charge[i]! < 1 || done >= 0) continue;
    q.lit[i] = true;
    q.count++;
    done = i;
    if (q.count === spots.length) q.finished = true;
  }
  return done;
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

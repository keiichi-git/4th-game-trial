/**
 * 町に点在する「かまくら」に灯りをともす。通り過ぎるだけでは足りず、
 * そばに少しいる（速度を落とす）と火が移る。すべてともると花火が上がる。
 */

export const LIGHT_RADIUS = 9.5;
/** 火が移るまでの秒数 */
export const LIGHT_SECONDS = 1.1;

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
export function updateQuest(q: Quest, spots: readonly { x: number; z: number }[], x: number, z: number, moving: boolean, dt: number): number {
  if (moving) q.started = true;
  if (q.started && !q.finished) q.time += dt;
  let done = -1;
  for (let i = 0; i < spots.length; i++) {
    if (q.lit[i]) continue;
    const p = spots[i]!;
    const near = Math.hypot(p.x - x, p.z - z) <= LIGHT_RADIUS;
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

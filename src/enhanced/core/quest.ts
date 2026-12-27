/** 町に点在する「かまくら」に近づいて灯りをともす。すべてともると花火が上がる。 */

export const LIGHT_RADIUS = 8.5;

export interface Quest {
  lit: boolean[];
  count: number;
  /** 最初に動き出してからの秒数（全部ともすと止まる） */
  time: number;
  started: boolean;
  finished: boolean;
}

export function newQuest(total: number): Quest {
  return { lit: new Array<boolean>(total).fill(false), count: 0, time: 0, started: false, finished: false };
}

/** この更新で新しくともった番号を返す（なければ -1） */
export function updateQuest(q: Quest, spots: readonly { x: number; z: number }[], x: number, z: number, moving: boolean, dt: number): number {
  if (moving) q.started = true;
  if (q.started && !q.finished) q.time += dt;
  for (let i = 0; i < spots.length; i++) {
    const p = spots[i]!;
    if (q.lit[i] || Math.hypot(p.x - x, p.z - z) > LIGHT_RADIUS) continue;
    q.lit[i] = true;
    q.count++;
    if (q.count === spots.length) q.finished = true;
    return i;
  }
  return -1;
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

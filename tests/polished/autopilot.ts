import { roadAt, surfaceType, type Road } from '../../src/polished/core/world';
import type { DriveInput, VehicleState } from '../../src/polished/core/vehicle';

/** 道なりに走る簡単な自動運転。人の操作の代わりに一周できるかを確かめる */
export class Autopilot {
  travelled = 0;
  constructor(readonly road: Road, private s: number, private readonly topSpeed: number) {}

  drive(v: VehicleState): DriveInput {
    // 交差点で別の道に吸われないよう、直前の位置の近くだけを探す
    let best = Infinity;
    let at = this.s;
    for (let ds = -2; ds <= 4; ds += 0.5) {
      const p = roadAt(this.road, this.s + ds);
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      if (d < best) {
        best = d;
        at = this.s + ds;
      }
    }
    this.travelled += at - this.s;
    this.s = at;
    const speed = Math.hypot(v.vf, v.vl);
    const p = roadAt(this.road, at + 4 + speed * 0.55);
    const want = Math.atan2(-(p.z - p.tx * 1.3 - v.z), p.x + p.tz * 1.3 - v.x);
    const error = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
    const a = roadAt(this.road, at + 8);
    const b = roadAt(this.road, at + 8 + speed * 1.8);
    const turn = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz));
    // 凍った所が近ければ、人と同じように早めに速度を落とす
    const icy = [0, 0.8, 1.6].some((t) => {
      const q = roadAt(this.road, at + speed * t);
      return surfaceType(q.x, q.z) === 'ice';
    });
    const limit = Math.min(this.topSpeed, (3 + 8.5 / (turn + 0.15)) * (icy ? 0.75 : 1));
    return {
      steer: Math.max(-1, Math.min(1, error * 2.6)),
      throttle: speed < limit ? 1 : 0,
      brake: speed > limit + 1.5 ? 0.7 : 0,
    };
  }
}

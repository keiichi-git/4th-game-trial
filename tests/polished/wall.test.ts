import { describe, expect, it } from 'vitest';
import { spawnAt, stepVehicle } from '../../src/polished/core/vehicle';
import { roadAt, roads, surfaceAt } from '../../src/polished/core/world';

const loop = roads[0]!;

/** 環状路を 1 周する秒数。grip が 0 なら全開のまま、それ以外は曲がりの先を見て減速する（大きいほど攻める） */
function lapTime(look: number, grip: number): number {
  const v = spawnAt(34);
  let s = 34;
  let travelled = 0;
  let t = 0;
  while (travelled < loop.length && t < 200) {
    let best = Infinity;
    let at = s;
    for (let d = -2; d <= 4; d += 0.5) {
      const p = roadAt(loop, s + d);
      const far = Math.hypot(p.x - v.x, p.z - v.z);
      if (far < best) {
        best = far;
        at = s + d;
      }
    }
    travelled += at - s;
    s = at;
    const speed = Math.hypot(v.vf, v.vl);
    const goal = roadAt(loop, s + 4 + speed * look);
    const want = Math.atan2(-(goal.z - v.z), goal.x - v.x);
    const error = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
    let limit = Infinity;
    for (let d = 0; grip && d < speed * 1.6 + 4; d += 2) {
      const a = roadAt(loop, s + d);
      const b = roadAt(loop, s + d + 6);
      const bend = Math.abs(Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz)) / 6;
      const icy = surfaceAt(a.x, a.z).ice > 0.5;
      const corner = ((icy ? 0.36 : 0.8) * 9.8 * grip) / Math.max(bend, 1e-3);
      limit = Math.min(limit, Math.sqrt(corner + 2 * (icy ? 2.2 : 5) * d));
    }
    stepVehicle(v, { steer: Math.max(-1, Math.min(1, error * 2.6)), throttle: speed > limit ? 0 : 1, brake: speed > limit + 0.6 ? 1 : 0 }, 1 / 60);
    t += 1 / 60;
  }
  return t;
}

describe('雪壁', { timeout: 30_000 }, () => {
  it('壁に当たりながらの全開走行は、曲がる前に減速する走りより速くない', () => {
    const looks = [0.35, 0.45, 0.55, 0.65];
    const mean = (grip: number): number => looks.reduce((sum, look) => sum + lapTime(look, grip), 0) / looks.length;
    expect(mean(0)).toBeGreaterThan(mean(1.1));
  });

  it('壁を軽くこするだけなら、勢いの大半が残る', () => {
    const v = spawnAt(560);
    v.vf = 12;
    v.yaw += 0.12;
    let slowest = Infinity;
    for (let i = 0; i < 60; i++) {
      stepVehicle(v, { steer: 0, throttle: 1, brake: 0 }, 1 / 60);
      slowest = Math.min(slowest, Math.hypot(v.vf, v.vl));
    }
    expect(slowest).toBeGreaterThan(12 * 0.7);
  });
});

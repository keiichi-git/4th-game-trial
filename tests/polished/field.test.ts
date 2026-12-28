import { describe, expect, it } from 'vitest';
import { makeRng } from '../../src/polished/core/noise';
import { spawnAt, stepVehicle, type DriveInput, type VehicleState } from '../../src/polished/core/vehicle';
import { fieldEdge, nearestRoad, roads, snowFields, stationNear, surfaceHeight, type SnowField } from '../../src/polished/core/world';

const center = (f: SnowField): { x: number; z: number } => ({ x: (f.ax + f.bx) / 2, z: (f.az + f.bz) / 2 });

const placed = (f: SnowField, yaw: number): VehicleState => {
  const { x, z } = center(f);
  return { ...spawnAt(0), x, z, y: surfaceHeight(x, z), yaw };
};

const edgeOf = (v: VehicleState): number => nearestRoad(v.x, v.z)!.edge;

describe.each(snowFields)('雪原：$name', (f) => {
  it('道から走って中へ入れる', () => {
    const { x, z } = center(f);
    // 一番近い道の、少し手前から中心を目指す
    const options = roads.map((road, r) => ({ r, s: stationNear(road, x, z) }));
    const distance = (o: { r: number; s: number }): number => {
      const p = spawnAt(o.s, o.r);
      return Math.hypot(p.x - x, p.z - z);
    };
    const { r, s } = options.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    for (const back of [25, -25]) {
      const v = spawnAt(s - back, r);
      if (back < 0) v.yaw += Math.PI;
      expect(nearestRoad(v.x, v.z)!.roadEdge).toBeLessThan(0);
      let deepest = Infinity;
      for (let i = 0; i < 60 * 10 && deepest > -5; i++) {
        const want = Math.atan2(-(z - v.z), x - v.x);
        const error = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
        stepVehicle(v, { steer: Math.max(-1, Math.min(1, error * 2)), throttle: v.vf < 7 ? 1 : 0, brake: 0 }, 1 / 60);
        deepest = Math.min(deepest, fieldEdge(f, v.x, v.z));
      }
      expect(deepest, `back=${back}`).toBeLessThanOrEqual(-5);
    }
  });

  it('全切りで 12 秒回り続けると 1 周以上でき、外へ出ない', () => {
    for (const steer of [1, -1]) {
      const v = placed(f, 0);
      let worst = -Infinity;
      for (let i = 0; i < 60 * 12; i++) {
        stepVehicle(v, { steer, throttle: 1, brake: 0 }, 1 / 60);
        worst = Math.max(worst, edgeOf(v));
      }
      expect(v.yaw * steer, `steer=${steer}`).toBeGreaterThanOrEqual(Math.PI * 2);
      expect(worst, `steer=${steer}`).toBeLessThanOrEqual(0.95);
    }
  });

  it('でたらめに 120 秒運転しても、はまらず外にも抜けない', () => {
    const rng = makeRng(5);
    let v = placed(f, 0);
    const input: DriveInput = { steer: 0, throttle: 1, brake: 0 };
    let slow = 0;
    let longest = 0;
    let worst = -Infinity;
    for (let i = 0; i < 60 * 120; i++) {
      if (i % 50 === 0) input.steer = rng() * 2 - 1;
      stepVehicle(v, input, 1 / 60);
      // 出だしの加速は数えない
      slow = i > 60 && Math.hypot(v.vf, v.vl) < 1 ? slow + 1 / 60 : 0;
      longest = Math.max(longest, slow);
      worst = Math.max(worst, edgeOf(v));
      // 道づたいに遠くへ行ったら、雪原へ戻してやり直す
      if (fieldEdge(f, v.x, v.z) > 12) v = placed(f, rng() * Math.PI * 2);
    }
    expect(longest).toBeLessThanOrEqual(2);
    expect(worst).toBeLessThanOrEqual(1.5);
  });
});

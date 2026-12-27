import { describe, expect, it } from 'vitest';
import { CAR, NO_INPUT, rescue, spawnAt, stepVehicle, type DriveInput, type VehicleState } from '../../src/enhanced/core/vehicle';
import { nearestRoad, roadAt, roads } from '../../src/enhanced/core/world';
import { Autopilot } from './autopilot';

const gas: DriveInput = { ...NO_INPUT, throttle: 1 };
const brake: DriveInput = { ...NO_INPUT, brake: 1 };
const run = (v: VehicleState, input: DriveInput, seconds: number, fps = 60, each?: () => void): void => {
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    stepVehicle(v, input, 1 / fps);
    each?.();
  }
};

// 道の全周を何十回も走らせるので、遅い CI でも終わるよう時間に余裕を持たせる
describe('vehicle', { timeout: 30_000 }, () => {
  it('アクセルで加速し、最高速を大きく超えない', () => {
    const v = spawnAt(10);
    run(v, gas, 2);
    expect(v.vf).toBeGreaterThan(4);
    const pilot = new Autopilot(roads[0]!, 10, 100);
    const car = spawnAt(10);
    let max = 0;
    for (let i = 0; i < 60 * 90; i++) {
      stepVehicle(car, { ...pilot.drive(car), throttle: 1, brake: 0 }, 1 / 60);
      max = Math.max(max, car.vf);
    }
    expect(max).toBeLessThan(CAR.topSpeed * 1.1);
  });

  it('ブレーキで停止し、踏み続けるとバックする', () => {
    const v = spawnAt(10);
    run(v, gas, 2);
    let stopped = false;
    run(v, brake, 5, 60, () => (stopped ||= Math.abs(v.vf) < 0.4));
    expect(stopped).toBe(true);
    expect(v.vf).toBeLessThan(-1);
    expect(v.vf).toBeGreaterThan(-CAR.reverseSpeed * 1.1);
  });

  it('steer=+1 で左に曲がる（yaw が増える）', () => {
    const v = spawnAt(10);
    run(v, gas, 1);
    const yaw = v.yaw;
    run(v, { ...gas, steer: 1 }, 0.5);
    expect(v.yaw).toBeGreaterThan(yaw + 0.1);
  });

  it('入力がなければ坂でも動かない', () => {
    for (const [r, road] of roads.entries()) {
      for (let s = 2; s < road.length - 2; s += 10) {
        const v = spawnAt(s, r);
        const { x, z } = v;
        run(v, NO_INPUT, 2);
        expect(Math.hypot(v.x - x, v.z - z), `road=${r} s=${s}`).toBeLessThan(0.05);
      }
    }
  });

  it('路肩へ向かって走り続けても道の外 (edge>1.5) に出ない', () => {
    for (const [r, road] of roads.entries()) {
      for (let s = 8; s < road.length - 8; s += 25) {
        for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI / 4]) {
          const v = spawnAt(s, r);
          v.yaw += turn;
          let worst = -Infinity;
          run(v, gas, 4, 60, () => (worst = Math.max(worst, nearestRoad(v.x, v.z)!.edge)));
          expect(worst, `road=${r} s=${s} turn=${turn.toFixed(2)}`).toBeLessThanOrEqual(1.5);
        }
      }
    }
  });

  it('ハンドルを切ったまま雪壁に当たっても、アクセル全開なら止まらず沿って進む', () => {
    for (const [r, road] of roads.entries()) {
      for (let s = 12; s < road.length - 30; s += 40) {
        if (nearestRoad(roadAt(road, s).x, roadAt(road, s).z)!.bridge) continue;
        for (const steer of [1, -1]) {
          const v = spawnAt(s, r);
          run(v, gas, 2);
          run(v, { ...gas, steer }, 2.5);
          let slowest = Infinity;
          run(v, { ...gas, steer }, 2, 60, () => (slowest = Math.min(slowest, Math.hypot(v.vf, v.vl))));
          expect(slowest, `road=${r} s=${s} steer=${steer}`).toBeGreaterThan(1.5);
        }
      }
    }
  });

  it('30fps と 120fps で直線走行 3 秒後の位置がほぼ同じ', () => {
    const a = spawnAt(10);
    const b = spawnAt(10);
    run(a, gas, 3, 30);
    run(b, gas, 3, 120);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(0.5);
  });

  it('rescue は道の上へ、進行方向を保って戻す', () => {
    for (const turn of [0.3, Math.PI - 0.3]) {
      const v = spawnAt(30);
      v.yaw += turn;
      v.x += 6;
      v.z += 6;
      const next = rescue(v);
      expect(nearestRoad(next.x, next.z)!.edge).toBeLessThan(0);
      expect(Math.cos(next.yaw - v.yaw)).toBeGreaterThan(0);
      expect(next.vf).toBe(0);
    }
  });

  it.each([
    { r: 0, start: 0 },
    { r: 1, start: 3 },
  ])('自動運転で roads[$r] を衝突なく走り切れる', ({ r, start }) => {
    const road = roads[r]!;
    const goal = road.closed ? road.length : road.length - start - 5;
    const pilot = new Autopilot(road, start, 10);
    const v = spawnAt(start, r);
    let impact = 0;
    let edge = -Infinity;
    for (let i = 0; i < 60 * 300 && pilot.travelled < goal; i++) {
      stepVehicle(v, pilot.drive(v), 1 / 60);
      impact = Math.max(impact, v.impact);
      edge = Math.max(edge, nearestRoad(v.x, v.z)!.edge);
    }
    expect(pilot.travelled).toBeGreaterThanOrEqual(goal);
    expect(impact).toBeLessThanOrEqual(3);
    expect(edge).toBeLessThanOrEqual(1.5);
  });
});

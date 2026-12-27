import { describe, expect, it } from 'vitest';
import {
  createVehicle, forwardSpeed, lateralSpeed, stepVehicle, VEHICLE,
  type DriveInput, type VehicleState,
} from '../../src/baseline/core/vehicle';

/** 指定した秒数だけ同じ入力で走らせる */
function run(s: VehicleState, input: DriveInput, seconds: number, dt = 1 / 60, onRoad = true): VehicleState {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) s = stepVehicle(s, input, dt, onRoad);
  return s;
}

const gas: DriveInput = { throttle: 1, steer: 0 };
const brake: DriveInput = { throttle: -1, steer: 0 };
const start = () => createVehicle(0, 0, 0);

describe('車の挙動', () => {
  it('アクセルで加速し、最高速を超えない', () => {
    const early = run(start(), gas, 0.5);
    expect(forwardSpeed(early)).toBeGreaterThan(0);
    const late = run(early, gas, 10);
    expect(forwardSpeed(late)).toBeGreaterThan(forwardSpeed(early));
    expect(forwardSpeed(late)).toBeLessThanOrEqual(VEHICLE.maxForward + 1e-9);
    expect(forwardSpeed(late)).toBeGreaterThan(VEHICLE.maxForward * 0.9);
  });

  it('ブレーキで減速し、押し続けると後退して後退の上限で止まる', () => {
    const moving = run(start(), gas, 2);
    const braking = run(moving, brake, 0.2);
    expect(forwardSpeed(braking)).toBeGreaterThanOrEqual(0);
    expect(forwardSpeed(braking)).toBeLessThan(forwardSpeed(moving));
    const reversing = run(braking, brake, 6);
    expect(forwardSpeed(reversing)).toBeLessThan(0);
    expect(forwardSpeed(reversing)).toBeGreaterThanOrEqual(-VEHICLE.maxReverse - 1e-9);
  });

  it('前進中の右ハンドルで heading が減り、x が減る', () => {
    const s = run(start(), { throttle: 1, steer: 1 }, 0.8);
    expect(s.heading).toBeLessThan(0);
    expect(s.x).toBeLessThan(0);
  });

  it('前進中の左ハンドルで heading が増える', () => {
    const s = run(start(), { throttle: 1, steer: -1 }, 0.8);
    expect(s.heading).toBeGreaterThan(0);
    expect(s.x).toBeGreaterThan(0);
  });

  it('停止中はハンドルを切っても曲がらない', () => {
    const s = run(start(), { throttle: 0, steer: 1 }, 2);
    expect(s.heading).toBe(0);
    expect(s.x).toBeCloseTo(0, 10);
    expect(s.z).toBeCloseTo(0, 10);
  });

  it('道路の外では道路上より遅い', () => {
    const road = run(start(), gas, 4);
    const snow = run(start(), gas, 4, 1 / 60, false);
    expect(forwardSpeed(snow)).toBeLessThan(forwardSpeed(road) * 0.5);
  });

  it('横滑りは時間とともに減衰し、道路外のほうが残りやすい', () => {
    // heading 0 では x 方向の速度がそのまま横滑りになる
    const sliding = { ...start(), vx: 5 };
    const road = run(sliding, { throttle: 0, steer: 0 }, 0.5);
    const snow = run(sliding, { throttle: 0, steer: 0 }, 0.5, 1 / 60, false);
    expect(Math.abs(lateralSpeed(road))).toBeLessThan(1);
    expect(Math.abs(lateralSpeed(snow))).toBeGreaterThan(Math.abs(lateralSpeed(road)));
    expect(Math.abs(lateralSpeed(snow))).toBeLessThan(5);
  });

  it('1/60 秒刻みと 1/30 秒刻みで結果の差が小さい（フレームレート非依存）', () => {
    const input = { throttle: 1, steer: 0.5 };
    const a = run(start(), input, 3, 1 / 60);
    const b = run(start(), input, 3, 1 / 30);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(1);
    expect(Math.abs(a.heading - b.heading)).toBeLessThan(0.1);
    expect(Math.abs(forwardSpeed(a) - forwardSpeed(b))).toBeLessThan(0.5);
  });
});

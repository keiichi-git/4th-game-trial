import { describe, expect, it } from 'vitest';
import { resolveCollisions, type Collider } from '../../src/baseline/core/collision';
import { WORLD_HALF } from '../../src/baseline/core/town';
import { createVehicle, stepVehicle, VEHICLE } from '../../src/baseline/core/vehicle';

const R = VEHICLE.radius;
const box: Collider = { kind: 'box', x: 0, z: 10, hw: 4, hd: 4 };
const circle: Collider = { kind: 'circle', x: 0, z: 10, r: 2 };

describe('衝突判定', () => {
  it('箱にめり込むと外へ押し出し、内向きの速度を打ち消す', () => {
    const car = { ...createVehicle(0, 6 - R + 0.3, 0), vx: 2, vz: 10 };
    const { state, impact } = resolveCollisions(car, [box]);
    expect(state.z).toBeCloseTo(6 - R);
    expect(state.vz).toBeLessThanOrEqual(0);
    expect(state.vx).toBe(2);
    expect(impact).toBeCloseTo(10);
  });

  it('箱の内側に入り込んでも近い面から外へ出す', () => {
    const { state } = resolveCollisions(createVehicle(3, 10, 0), [box]);
    expect(state.x).toBeCloseTo(4 + R);
    expect(state.z).toBe(10);
  });

  it('円にめり込むと外へ押し出し、内向きの速度を打ち消す', () => {
    const car = { ...createVehicle(0, 8 - R + 0.3, 0), vz: 8 };
    const { state, impact } = resolveCollisions(car, [circle]);
    expect(Math.hypot(state.x, state.z - 10)).toBeCloseTo(2 + R);
    expect(state.vz).toBeLessThanOrEqual(0);
    expect(impact).toBeCloseTo(8);
  });

  it('ワールド境界の外には出られない', () => {
    for (const [sx, sz] of [[1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const car = { ...createVehicle(sx * 200, sz * 200, 0), vx: sx * 5, vz: sz * 5 };
      const { state } = resolveCollisions(car, []);
      expect(state.x).toBeCloseTo(sx * (WORLD_HALF - R));
      expect(state.z).toBeCloseTo(sz * (WORLD_HALF - R));
      expect(state.vx * sx).toBeLessThanOrEqual(0);
      expect(state.vz * sz).toBeLessThanOrEqual(0);
    }
  });

  it('触れていなければ何も変えない', () => {
    const car = { ...createVehicle(0, -20, 0), vz: 5 };
    const result = resolveCollisions(car, [box, circle]);
    expect(result.state).toEqual(car);
    expect(result.impact).toBe(0);
  });

  it('壁や街灯に全開で突っ込み続けても貫通しない（最大の dt でも）', () => {
    const lamp: Collider = { kind: 'circle', x: 0, z: 40, r: 0.2 };
    for (const [c, front] of [[{ ...box, z: 60 }, 56], [lamp, 39.8]] as const) {
      let car = createVehicle(0, 0, 0);
      for (let i = 0; i < 600; i++) {
        car = resolveCollisions(stepVehicle(car, { throttle: 1, steer: 0 }, 0.05, true), [c]).state;
        expect(car.z).toBeLessThanOrEqual(front - R + 1e-9);
      }
    }
  });
});

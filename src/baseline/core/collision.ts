import { clamp } from './math';
import { WORLD_HALF, type Town } from './town';
import { VEHICLE, type VehicleState } from './vehicle';

export interface BoxCollider { kind: 'box'; x: number; z: number; hw: number; hd: number }
export interface CircleCollider { kind: 'circle'; x: number; z: number; r: number }
export type Collider = BoxCollider | CircleCollider;

export interface CollisionResult {
  state: VehicleState;
  /** ぶつかった強さ（壁方向の速度 m/s）。0 なら衝突なし */
  impact: number;
}

export function buildColliders(town: Town): Collider[] {
  return [
    ...town.houses.map((h): Collider => ({ kind: 'box', x: h.x, z: h.z, hw: h.w / 2, hd: h.d / 2 })),
    ...town.trees.map((t): Collider => ({ kind: 'circle', x: t.x, z: t.z, r: 0.45 * t.scale })),
    ...town.lamps.map((l): Collider => ({ kind: 'circle', x: l.x, z: l.z, r: 0.2 })),
    // 広場の大きなツリー
    { kind: 'circle', x: 23, z: 23, r: 2.6 },
  ];
}

/** 車（円）が障害物にめり込んでいるときの押し出し方向と深さ */
function penetration(x: number, z: number, r: number, c: Collider) {
  if (c.kind === 'circle') {
    const dx = x - c.x;
    const dz = z - c.z;
    const dist = Math.hypot(dx, dz);
    const depth = r + c.r - dist;
    if (depth <= 0) return null;
    return dist > 1e-6 ? { nx: dx / dist, nz: dz / dist, depth } : { nx: 1, nz: 0, depth };
  }
  const px = clamp(x, c.x - c.hw, c.x + c.hw);
  const pz = clamp(z, c.z - c.hd, c.z + c.hd);
  const dx = x - px;
  const dz = z - pz;
  const dist = Math.hypot(dx, dz);
  if (dist >= r) return null;
  if (dist > 1e-6) return { nx: dx / dist, nz: dz / dist, depth: r - dist };
  // 中心が箱の中にある場合は、近い面へ押し出す
  const ox = c.hw - Math.abs(x - c.x);
  const oz = c.hd - Math.abs(z - c.z);
  return ox < oz
    ? { nx: x >= c.x ? 1 : -1, nz: 0, depth: ox + r }
    : { nx: 0, nz: z >= c.z ? 1 : -1, depth: oz + r };
}

const BOUNCE = 0.25;

/** 障害物とワールド境界から車を押し戻し、壁に向かう速度を打ち消す */
export function resolveCollisions(s: VehicleState, colliders: readonly Collider[]): CollisionResult {
  const state = { ...s };
  let impact = 0;
  const push = (nx: number, nz: number, depth: number) => {
    state.x += nx * depth;
    state.z += nz * depth;
    const into = state.vx * nx + state.vz * nz;
    if (into < 0) {
      impact = Math.max(impact, -into);
      state.vx -= (1 + BOUNCE) * into * nx;
      state.vz -= (1 + BOUNCE) * into * nz;
    }
  };

  for (const c of colliders) {
    const hit = penetration(state.x, state.z, VEHICLE.radius, c);
    if (hit) push(hit.nx, hit.nz, hit.depth);
  }

  const limit = WORLD_HALF - VEHICLE.radius;
  if (state.x > limit) push(-1, 0, state.x - limit);
  if (state.x < -limit) push(1, 0, -limit - state.x);
  if (state.z > limit) push(0, -1, state.z - limit);
  if (state.z < -limit) push(0, 1, -limit - state.z);

  return { state, impact };
}

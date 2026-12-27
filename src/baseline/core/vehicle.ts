import { clamp, damp } from './math';

/**
 * 座標系：y が上。heading = 0 のとき車は +z を向き、前方向は (sin h, cos h)。
 * 右にハンドルを切ると heading は減る。
 */
export interface VehicleState {
  x: number;
  z: number;
  heading: number;
  vx: number;
  vz: number;
  /** なめらかに追従した実際のハンドル量（-1 左 〜 1 右） */
  steer: number;
}

export interface DriveInput {
  /** 1 = アクセル、-1 = ブレーキ／後退 */
  throttle: number;
  /** -1 = 左、1 = 右 */
  steer: number;
}

export const VEHICLE = {
  radius: 1.15,
  maxForward: 22,
  maxReverse: 7,
  accel: 11,
  reverseAccel: 7,
  brake: 24,
  rollDrag: 0.45,
  offRoadDrag: 1.6,
  gripRoad: 4.5,
  gripSnow: 2.6,
  steerResponse: 7,
  maxYawRate: 1.9,
} as const;

export const createVehicle = (x: number, z: number, heading: number): VehicleState => ({
  x, z, heading, vx: 0, vz: 0, steer: 0,
});

/** 前後方向の速度（m/s、後退は負） */
export const forwardSpeed = (s: VehicleState): number =>
  s.vx * Math.sin(s.heading) + s.vz * Math.cos(s.heading);

/** 横滑りの速度（m/s、右が正） */
export const lateralSpeed = (s: VehicleState): number =>
  -s.vx * Math.cos(s.heading) + s.vz * Math.sin(s.heading);

export function stepVehicle(
  s: VehicleState,
  input: DriveInput,
  dt: number,
  onRoad: boolean,
): VehicleState {
  const throttle = clamp(input.throttle, -1, 1);
  const steer = s.steer + (clamp(input.steer, -1, 1) - s.steer) * damp(VEHICLE.steerResponse, dt);

  let forward = forwardSpeed(s);
  let side = lateralSpeed(s);

  if (throttle > 0) {
    forward += (forward < 0 ? VEHICLE.brake : VEHICLE.accel) * throttle * dt;
  } else if (throttle < 0) {
    if (forward > 0) forward = Math.max(0, forward + VEHICLE.brake * throttle * dt);
    else forward += VEHICLE.reverseAccel * throttle * dt;
  }
  const drag = onRoad ? VEHICLE.rollDrag : VEHICLE.offRoadDrag;
  forward *= Math.exp(-drag * dt);
  forward = clamp(forward, -VEHICLE.maxReverse, VEHICLE.maxForward);
  if (throttle === 0 && Math.abs(forward) < 0.05) forward = 0;

  // 低速では曲がりにくく、高速では曲がりすぎないようにする
  const speedFactor = clamp(forward / 6, -1, 1) / (1 + Math.max(0, Math.abs(forward) - 8) * 0.035);
  const heading = s.heading - steer * VEHICLE.maxYawRate * speedFactor * dt;

  // 速度の向きは車体の向きに少し遅れて追従する（雪道の滑り）
  const oldDirX = Math.sin(s.heading);
  const oldDirZ = Math.cos(s.heading);
  const vx = oldDirX * forward - oldDirZ * side;
  const vz = oldDirZ * forward + oldDirX * side;
  const dirX = Math.sin(heading);
  const dirZ = Math.cos(heading);
  const newForward = vx * dirX + vz * dirZ;
  side = -vx * dirZ + vz * dirX;
  side *= Math.exp(-(onRoad ? VEHICLE.gripRoad : VEHICLE.gripSnow) * dt);

  const nvx = dirX * newForward - dirZ * side;
  const nvz = dirZ * newForward + dirX * side;
  return { x: s.x + nvx * dt, z: s.z + nvz * dt, heading, vx: nvx, vz: nvz, steer };
}

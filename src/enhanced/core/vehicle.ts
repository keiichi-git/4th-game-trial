import { clamp, damp, lerp, smoothstep } from './noise';
import { nearestRoad, roadAt, roads, surfaceHeight, type RoadHit } from './world';

/**
 * 小さな車の運動。前後 2 輪にまとめた「自転車モデル」に、雪道らしい低い摩擦を入れている。
 * 進行方向は yaw=0 で +x、左旋回で yaw が増える（z は南向きなので進行方向は (cos, -sin)）。
 */

export interface DriveInput {
  /** -1（右）〜 1（左） */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: boolean;
}

export const NO_INPUT: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };

export interface VehicleState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** 車体座標の速度（前方・左方） */
  vf: number;
  vl: number;
  yawRate: number;
  steer: number;
  pitch: number;
  roll: number;
  /** 慣性による姿勢の揺れ（地面の傾きに足す） */
  bodyPitch: number;
  bodyRoll: number;
  bodyPitchV: number;
  bodyRollV: number;
  heave: number;
  heaveV: number;
  wheelSpin: number;
  /** 0〜1。後輪の滑り具合（雪煙・音に使う） */
  slip: number;
  /** 0〜1。路肩の雪に突っ込んでいる深さ */
  plow: number;
  /** 1→0。壁をこすった直後、車首を流れる向きへ戻す手助けの強さ */
  graze: number;
  /** この更新で受けた衝撃の強さ（m/s） */
  impact: number;
}

export const CAR = {
  mass: 560,
  inertia: 560,
  /** 重心から前後の車軸まで */
  front: 0.94,
  rear: 0.9,
  track: 0.58,
  halfWidth: 0.68,
  wheelRadius: 0.27,
  topSpeed: 21,
  reverseSpeed: 6,
  /** 圧雪を走るスタッドレスタイヤ。実際（0.3〜0.4 程度）より高くして遊びやすくする */
  grip: 0.86,
} as const;

const G = 9.8;

export function spawnAt(s: number, roadIndex = 0): VehicleState {
  const p = roadAt(roads[roadIndex]!, s);
  // 左側通行
  const offset = 1.45;
  const x = p.x + p.tz * offset;
  const z = p.z - p.tx * offset;
  return {
    x,
    y: surfaceHeight(x, z),
    z,
    yaw: Math.atan2(-p.tz, p.tx),
    vf: 0,
    vl: 0,
    yawRate: 0,
    steer: 0,
    pitch: 0,
    roll: 0,
    bodyPitch: 0,
    bodyRoll: 0,
    bodyPitchV: 0,
    bodyRollV: 0,
    heave: 0,
    heaveV: 0,
    wheelSpin: 0,
    slip: 0,
    plow: 0,
    graze: 0,
    impact: 0,
  };
}

/** 今いる場所の近くの道路の中央へ、進行方向をなるべく保って戻す */
export function rescue(v: VehicleState): VehicleState {
  const hit = nearestRoad(v.x, v.z);
  if (!hit) return spawnAt(0);
  const next = spawnAt(hit.s, roads.indexOf(hit.road));
  const same = Math.cos(next.yaw - v.yaw) >= 0;
  if (!same) {
    const p = roadAt(hit.road, hit.s);
    next.yaw += Math.PI;
    next.x = p.x - p.tz * 1.45;
    next.z = p.z + p.tx * 1.45;
    next.y = surfaceHeight(next.x, next.z);
  }
  return next;
}

const STEP = 1 / 120;

export function stepVehicle(v: VehicleState, input: DriveInput, dt: number): void {
  if (dt <= 0) return;
  const steps = Math.max(1, Math.ceil(dt / STEP - 1e-6));
  v.impact = 0;
  for (let i = 0; i < steps; i++) substep(v, input, dt / steps);
}

/** 滑り角に対する横力。ピークを過ぎるとゆるやかに抜ける */
function lateral(alpha: number, grip: number): number {
  const a = alpha * 7.5;
  return -grip * (a / Math.sqrt(1 + a * a)) * (1 - 0.14 * smoothstep(0.25, 0.9, Math.abs(alpha)));
}

function substep(v: VehicleState, input: DriveInput, dt: number): void {
  const speed = Math.abs(v.vf);
  // 高速ほど切れ角を減らす。戻しは切りより速い
  const limit = lerp(0.6, 0.11, smoothstep(2, 18, speed) ** 0.7);
  const target = clamp(input.steer, -1, 1) * limit * (1 - 0.6 * v.graze);
  v.steer += (target - v.steer) * damp(Math.abs(target) < Math.abs(v.steer) ? 11 : 6.5, dt);

  const sin = Math.sin(v.yaw);
  const cos = Math.cos(v.yaw);

  // 地面の傾き（4 輪の接地点から）
  const hF = surfaceHeight(v.x + cos * CAR.front, v.z - sin * CAR.front);
  const hR = surfaceHeight(v.x - cos * CAR.rear, v.z + sin * CAR.rear);
  const lx = -sin * CAR.track;
  const lz = -cos * CAR.track;
  const hL = surfaceHeight(v.x + lx, v.z + lz);
  const hRt = surfaceHeight(v.x - lx, v.z - lz);
  const slopePitch = Math.atan2(hF - hR, CAR.front + CAR.rear);
  // 片輪が雪壁に乗っても、柔らかい雪に沈むぶん傾きは浅い
  const slopeRoll = 0.3 * Math.tanh(Math.atan2(hL - hRt, CAR.track * 2) / 0.3);

  // 駆動・制動
  let drive = 0;
  if (input.throttle > 0) {
    drive += v.vf < -0.3 ? 7 * input.throttle : 5.4 * input.throttle * Math.max(0, 1 - (v.vf / CAR.topSpeed) ** 2);
  }
  if (input.brake > 0) {
    if (v.vf > 0.4) drive -= 6.8 * input.brake;
    else drive -= 3.2 * input.brake * Math.max(0, 1 - (v.vf / CAR.reverseSpeed) ** 2);
  }
  if (input.handbrake) drive -= clamp(v.vf * 4, -3.6, 3.6);
  const idle = input.throttle === 0 && input.brake === 0;
  const resist = 0.028 * v.vf + (idle ? clamp(v.vf * 2, -0.75, 0.75) : clamp(v.vf, -0.2, 0.2));
  let slopePull = -G * Math.sin(slopePitch) * 0.75;
  // 止まっているときは坂でもずり落ちない
  if (idle && Math.abs(v.vf) < 0.25) slopePull = 0;
  const accel = drive - resist + slopePull;

  // 横方向：低速は幾何学どおりに曲がり、速度が上がるほどタイヤの滑りが効く
  const vf = Math.max(1.2, speed);
  const alphaF = Math.atan2(v.vl + v.yawRate * CAR.front, vf) - v.steer * Math.sign(v.vf || 1);
  const alphaR = Math.atan2(v.vl - v.yawRate * CAR.rear, vf);
  const rearGrip = CAR.grip * (input.handbrake ? 0.42 : 1.2 - 0.1 * input.throttle * smoothstep(6, 14, speed));
  const load = (CAR.mass * G) / 2;
  const fF = lateral(alphaF, CAR.grip) * load;
  const fR = lateral(alphaR, rearGrip) * load;
  const dynVl = (fF * Math.cos(v.steer) + fR) / CAR.mass - v.yawRate * v.vf;
  const dynYaw = (fF * CAR.front - fR * CAR.rear) / CAR.inertia;

  const wheelbase = CAR.front + CAR.rear;
  const kinYaw = (v.vf * Math.tan(v.steer)) / wheelbase;
  const kinVl = kinYaw * CAR.rear;
  // 横へ流れているときも、低速用の（滑らない）計算に切り替えない
  const blend = smoothstep(2.5, 6.5, Math.max(speed, Math.abs(v.vl)));
  const nextYaw = v.yawRate + dynYaw * dt;
  const nextVl = v.vl + dynVl * dt;
  v.yawRate = lerp(lerp(v.yawRate, kinYaw, damp(14, dt)), nextYaw, blend);
  v.vl = lerp(lerp(v.vl, kinVl, damp(14, dt)), nextVl, blend);
  // 初心者がスピンし続けないよう、行き過ぎた回転だけを弱める
  const excess = Math.abs(v.vl) / Math.max(3, speed);
  v.yawRate *= 1 - clamp((excess - 0.55) * 3, 0, 1) * dt * 3.5;
  v.yawRate = clamp(v.yawRate, -2.6, 2.6);

  const before = v.vf;
  v.vf += (accel + v.yawRate * v.vl * blend) * dt;
  // 摩擦だけで進行方向が逆転しないようにする
  if (before * v.vf < 0 && idle) v.vf = 0;
  if (idle && Math.abs(v.vf) < 0.05 && Math.abs(slopePitch) < 0.3) v.vf = 0;

  // 壁をこすった直後は、横滑りを前への勢いに変えて走り続けられるようにする
  if (v.graze > 0.01 && v.vf > -0.3 && Math.hypot(v.vf, v.vl) > 0.8) {
    const beta = Math.atan2(v.vl, Math.max(v.vf, 0.01)) * damp(8 * v.graze, dt);
    const total = Math.hypot(v.vf, v.vl);
    const angle = Math.atan2(v.vl, v.vf) - beta;
    v.yaw += beta;
    v.vf = total * Math.cos(angle);
    v.vl = total * Math.sin(angle);
  }
  v.graze *= Math.exp(-dt * 3.2);

  // 位置
  v.yaw += v.yawRate * dt;
  let c = Math.cos(v.yaw);
  let s = Math.sin(v.yaw);
  let wx = c * v.vf - s * v.vl;
  let wz = -s * v.vf - c * v.vl;
  v.x += wx * dt;
  v.z += wz * dt;

  // 路肩の雪・欄干
  const touched = v.plow > 0;
  v.plow = 0;
  const hit = nearestRoad(v.x, v.z);
  if (hit) {
    const reach = CAR.halfWidth + 0.75 * Math.abs(c * -hit.tz + s * -hit.tx) * 0.9;
    const depth = hit.edge + reach - (hit.bridge ? 0.1 : 0.35);
    if (depth > 0) {
      const n = edgeNormal(v.x, v.z, hit);
      const out = wx * n.x + wz * n.z;
      // 触れた瞬間の、壁に向かう速さを衝撃として扱う
      if (!touched && out > 0.8) v.impact = Math.max(v.impact, out);
      const hard = hit.bridge ? 0.02 : 0.55;
      v.plow = clamp(depth / 0.55, 0, 1);
      // 雪に沈むほど強く押し返し、触れている間は減速する
      let push = -depth * (hit.bridge ? 90 : 26) * dt;
      if (out > 0) push -= out * damp(hit.bridge ? 40 : 7, dt);
      if (depth > hard) {
        const over = depth - hard;
        v.x -= n.x * over;
        v.z -= n.z * over;
        if (out > 0) {
          v.impact = Math.max(v.impact, out);
          push -= out;
        }
      }
      wx += n.x * push;
      wz += n.z * push;
      const drag = 1 - clamp(v.plow * 0.6 * dt, 0, 0.5);
      wx *= drag;
      wz *= drag;
      const along = c * hit.tx - s * hit.tz >= 0 ? 1 : -1;
      const tx = hit.tx * along;
      const tz = hit.tz * along;
      const want = Math.atan2(-tz, tx);
      const diff = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
      const inward = (c * n.x - s * n.z) * (v.vf < -0.3 ? -1 : 1) > 0.02;
      if (inward) {
        // 壁に沿う向きへ車首を戻す。止まりかけていても効かせ、雪に刺さったままにしない
        const contact = smoothstep(0, 0.03, v.plow);
        if (input.brake === 0) v.graze = Math.max(v.graze, contact);
        const turn = diff * damp(contact * (0.6 + Math.min(Math.hypot(wx, wz), 10) * 0.5 + input.throttle * 2.6), dt);
        v.yaw += turn;
        v.yawRate *= 1 - damp(contact * 5, dt);
        c = Math.cos(v.yaw);
        s = Math.sin(v.yaw);
        // 駆動輪が雪をかいて、壁沿いに車を引き出す
        const pull = input.throttle * contact * 4 * smoothstep(7, 2, Math.abs(wx * tx + wz * tz)) * dt;
        wx += tx * pull;
        wz += tz * pull;
      }
      v.vf = c * wx - s * wz;
      v.vl = -s * wx - c * wz;
    }
  } else {
    Object.assign(v, spawnAt(0));
  }

  // 接地と車体の揺れ
  const ground = (hF + hR + hL + hRt) / 4;
  const groundV = clamp((ground - v.y) / dt, -8, 8);
  v.y = lerp(v.y, ground, damp(26, dt));
  v.pitch = lerp(v.pitch, slopePitch, damp(15, dt));
  v.roll = lerp(v.roll, slopeRoll, damp(15, dt));
  const latAccel = v.yawRate * v.vf;
  const spring = (pos: number, vel: number, goal: number, k: number, d: number): number => (goal - pos) * k - vel * d;
  v.bodyPitchV += spring(v.bodyPitch, v.bodyPitchV, clamp(accel, -7, 5) * 0.0085, 130, 11) * dt;
  v.bodyRollV += spring(v.bodyRoll, v.bodyRollV, clamp(latAccel, -8, 8) * -0.0095, 120, 10) * dt;
  v.heaveV += (spring(v.heave, v.heaveV, 0, 190, 13) - groundV * 0.6) * dt;
  v.bodyPitch += v.bodyPitchV * dt;
  v.bodyRoll += v.bodyRollV * dt;
  v.heave = clamp(v.heave + v.heaveV * dt, -0.07, 0.07);

  v.wheelSpin += (v.vf / CAR.wheelRadius) * dt;
  const spin = input.throttle > 0.5 ? smoothstep(4, 0.5, speed) * 0.5 : 0;
  const slide = smoothstep(0.09, 0.34, Math.abs(alphaR)) * smoothstep(3, 7, speed);
  const lock = input.handbrake || input.brake > 0.7 ? smoothstep(4, 12, v.vf) * 0.6 : 0;
  v.slip = lerp(v.slip, Math.max(spin, slide, lock), damp(12, dt));
}

/** 道路の外へ向かう向き */
function edgeNormal(x: number, z: number, hit: RoadHit): { x: number; z: number } {
  const e = 0.25;
  const sx = (nearestRoad(x + e, z)?.edge ?? hit.edge) - (nearestRoad(x - e, z)?.edge ?? hit.edge);
  const sz = (nearestRoad(x, z + e)?.edge ?? hit.edge) - (nearestRoad(x, z - e)?.edge ?? hit.edge);
  const len = Math.hypot(sx, sz);
  if (len < 1e-6) return { x: -hit.tz, z: hit.tx };
  return { x: sx / len, z: sz / len };
}

export const speedKmh = (v: VehicleState): number => Math.hypot(v.vf, v.vl) * 3.6;

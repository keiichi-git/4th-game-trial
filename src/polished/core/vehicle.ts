import { clamp, damp, lerp, smoothstep } from './noise';
import { nearestRoad, roadAt, roads, surfaceHeight, surfaceOf, type RoadHit, type SurfaceMix, type SurfaceType } from './world';

/**
 * 小さな車の運動。前後 2 輪にまとめた「自転車モデル」に、雪道らしい低い摩擦を入れている。
 * 操作はアクセル・ブレーキ・ハンドルだけ。ブレーキで荷重が前へ移ると後輪が抜け、
 * アクセルを踏みながら大きく切ると後輪が空転して抜ける。流れた後は逆ハンドルとアクセルで角度を保つ。
 * 進行方向は yaw=0 で +x、左旋回で yaw が増える（z は南向きなので進行方向は (cos, -sin)）。
 */

export interface DriveInput {
  /** -1（右）〜 1（左） */
  steer: number;
  throttle: number;
  brake: number;
}

export const NO_INPUT: DriveInput = { steer: 0, throttle: 0, brake: 0 };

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
  /** 0〜1。前へ移った荷重。ブレーキで増え、離してもしばらく残る */
  transfer: number;
  /** 0〜1。車体を横に向けて流れている度合い */
  drift: number;
  surface: SurfaceType;
  /** 0〜1。今いる路面の新雪・氷の割合 */
  powder: number;
  ice: number;
  /** 0〜1。路肩の雪に突っ込んでいる深さ */
  plow: number;
  /** 1→0。壁をこすった直後、車首を流れる向きへ戻す手助けの強さ */
  graze: number;
  /** 1→0。強く当たった直後、車輪が雪にとられて加速が鈍っている度合い */
  bump: number;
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
} as const;

interface SurfaceFeel {
  /** 横に踏ん張る力 */
  grip: number;
  /** 加速・制動の強さ（m/s²） */
  drive: number;
  brake: number;
  /** 雪をかき分ける抵抗：一定分と、速さに比例する分 */
  drag: number;
  dragV: number;
}

/** 路面ごとの手触り。実際の雪道より高めの摩擦にして、差がはっきり分かるように離してある */
export const SURFACES: Readonly<Record<SurfaceType, SurfaceFeel>> = {
  packed: { grip: 0.8, drive: 5.8, brake: 6.6, drag: 0, dragV: 0 },
  powder: { grip: 0.56, drive: 5.6, brake: 6.2, drag: 0.55, dragV: 0.1 },
  ice: { grip: 0.36, drive: 3.4, brake: 2.6, drag: 0, dragV: 0 },
};

function feel(mix: { powder: number; ice: number }): SurfaceFeel {
  const { packed, powder, ice } = SURFACES;
  const of = (k: keyof SurfaceFeel): number => lerp(lerp(packed[k], ice[k], mix.ice), powder[k], mix.powder);
  return { grip: of('grip'), drive: of('drive'), brake: of('brake'), drag: of('drag'), dragV: of('dragV') };
}

/** 車が走る場所。試験では平らな広場に差し替えられる */
export interface Ground {
  hit(x: number, z: number): RoadHit | null;
  height(x: number, z: number): number;
  surface(hit: RoadHit): SurfaceMix;
}

const WORLD: Ground = { hit: nearestRoad, height: surfaceHeight, surface: surfaceOf };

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
    transfer: 0,
    drift: 0,
    surface: 'packed',
    powder: 0,
    ice: 0,
    plow: 0,
    graze: 0,
    bump: 0,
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

/** 壁へ向かう速さ（m/s）がこの範囲を超えるほど、強い当たりとして勢いを失う。BUMP_LOSS は最大の割合 */
const BUMP_FROM = 2.2;
const BUMP_FULL = 5;
const BUMP_LOSS = 0.85;
/** 当たった後の加速の鈍り（最大の割合）と、それが戻る速さ（1/s） */
const BUMP_BOG = 0.75;
const BUMP_RECOVER = 0.7;

const STEP = 1 / 120;

export function stepVehicle(v: VehicleState, input: DriveInput, dt: number, ground: Ground = WORLD): void {
  if (dt <= 0) return;
  const steps = Math.max(1, Math.ceil(dt / STEP - 1e-6));
  v.impact = 0;
  for (let i = 0; i < steps; i++) substep(v, input, dt / steps, ground);
}

/** 滑り角に対する横力。ピークを過ぎるとゆるやかに抜ける */
function lateral(alpha: number, grip: number): number {
  const a = alpha * 7.5;
  return -grip * (a / Math.sqrt(1 + a * a)) * (1 - 0.14 * smoothstep(0.25, 0.9, Math.abs(alpha)));
}

/** ドリフト中の車首の寄せ方：角度のずれを詰める速さ（1/s）と、その効きの強さ（1/s） */
const DRIFT_PULL = 2.2;
const DRIFT_HOLD = 5;

/** ハンドルの切り方に見合うドリフト角（slipAngle と同じ符号。左へ切ると負） */
const driftAngle = (steer: number): number => -Math.sign(steer) * 0.72 * Math.max(0, Math.min(1, Math.abs(steer)) - 0.15);

/** 車首から見た、進んでいる向き（左が正）。後退中と止まりかけは 0 */
export const slipAngle = (v: VehicleState): number => (v.vf > 0.5 || (v.vf > -0.5 && Math.abs(v.vl) > 2) ? Math.atan2(v.vl, v.vf) : 0);

function substep(v: VehicleState, input: DriveInput, dt: number, ground: Ground): void {
  const speed = Math.abs(v.vf);
  const surface = feel(v);
  const beta = slipAngle(v);
  const sliding = smoothstep(0.1, 0.32, Math.abs(beta)) * smoothstep(3.5, 6.5, Math.hypot(v.vf, v.vl));
  v.drift += (sliding - v.drift) * damp(sliding > v.drift ? 12 : 5, dt);
  // ブレーキで前のめりになった荷重は、離してから 0.5 秒ほどかけて戻る
  const nose = input.brake * smoothstep(3.5, 8, v.vf);
  v.transfer += (nose - v.transfer) * damp(nose > v.transfer ? 9 : 2.4, dt);

  // 高速ほど切れ角を減らす。滑っている向きへの逆ハンドルだけは大きく切れる
  const grip = lerp(0.6, 0.12, smoothstep(2, 18, speed) ** 0.7);
  const counter = v.drift * smoothstep(0, 0.4, input.steer * Math.sign(beta));
  const limit = lerp(grip, 0.62, counter);
  // 前輪は、放っておいても進む向きへ首を振る（キャスター効果）。これが立て直しを助ける
  const caster = clamp(beta * 0.62, -0.42, 0.42) * v.drift;
  const target = clamp(clamp(input.steer, -1, 1) * limit + caster, -0.62, 0.62) * (1 - 0.6 * v.graze);
  v.steer += (target - v.steer) * damp(Math.abs(target) < Math.abs(v.steer) ? 11 : lerp(6.5, 10, v.drift), dt);

  const sin = Math.sin(v.yaw);
  const cos = Math.cos(v.yaw);

  // 地面の傾き（4 輪の接地点から）
  const hF = ground.height(v.x + cos * CAR.front, v.z - sin * CAR.front);
  const hR = ground.height(v.x - cos * CAR.rear, v.z + sin * CAR.rear);
  const lx = -sin * CAR.track;
  const lz = -cos * CAR.track;
  const hL = ground.height(v.x + lx, v.z + lz);
  const hRt = ground.height(v.x - lx, v.z - lz);
  const slopePitch = Math.atan2(hF - hR, CAR.front + CAR.rear);
  // 片輪が雪壁に乗っても、柔らかい雪に沈むぶん傾きは浅い
  const slopeRoll = 0.3 * Math.tanh(Math.atan2(hL - hRt, CAR.track * 2) / 0.3);

  // 駆動・制動
  let drive = 0;
  if (input.throttle > 0) {
    drive += v.vf < -0.3 ? surface.brake * input.throttle : surface.drive * input.throttle * Math.max(0, 1 - (v.vf / CAR.topSpeed) ** 2);
  }
  if (input.brake > 0) {
    if (v.vf > 0.4) drive -= surface.brake * input.brake;
    else drive -= 3.2 * input.brake * Math.max(0, 1 - (v.vf / CAR.reverseSpeed) ** 2);
  }
  // 遅いときは鈍らせず、雪壁から必ず抜け出せるようにする
  if (drive > 0) drive *= 1 - BUMP_BOG * v.bump * smoothstep(3, 6, speed);
  const idle = input.throttle === 0 && input.brake === 0;
  const resist = 0.028 * v.vf + (idle ? clamp(v.vf * 2, -0.75, 0.75) : clamp(v.vf, -0.2, 0.2)) + clamp(v.vf, -1, 1) * surface.drag + v.vf * surface.dragV * (1 + 2.2 * v.drift);
  let slopePull = -G * Math.sin(slopePitch) * 0.75;
  // 止まっているときは坂でもずり落ちない
  if (idle && Math.abs(v.vf) < 0.25) slopePull = 0;
  const accel = drive - resist + slopePull;

  // 横方向：低速は幾何学どおりに曲がり、速度が上がるほどタイヤの滑りが効く
  const vf = Math.max(1.2, speed);
  const alphaF = Math.atan2(v.vl + v.yawRate * CAR.front, vf) - v.steer * Math.sign(v.vf || 1);
  const alphaR = Math.atan2(v.vl - v.yawRate * CAR.rear, vf);
  // 後輪は、荷重が前へ抜けたときと、踏みながら大きく切って空転したときに踏ん張りを失う
  const kick = input.throttle * smoothstep(0.35, 1, Math.abs(input.steer)) * smoothstep(5, 8.5, speed);
  const spun = Math.max(kick, input.throttle * v.drift * 0.85);
  const rearGrip = surface.grip * (1.16 - 0.36 * v.transfer - 0.33 * spun);
  const load = (CAR.mass * G) / 2;
  const fF = lateral(alphaF, surface.grip * (1 + 0.14 * v.transfer)) * load;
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
  // 横を向きすぎる前に、さらに回り込む回転だけを弱めてスピンを防ぐ。立て直す向きの回転は止めない
  // 流れている間は、ハンドルの切り方に応じた角度へ車首を寄せる。深く切るほど深く流れ、戻せば立ち直る
  const path = (fF * Math.cos(v.steer) + fR) / CAR.mass / Math.max(4, Math.hypot(v.vf, v.vl));
  const wanted = path + (beta - driftAngle(input.steer)) * DRIFT_PULL;
  v.yawRate += (wanted - v.yawRate) * damp(DRIFT_HOLD * v.drift, dt) * blend;
  const deeper = v.yawRate * beta < 0;
  if (deeper) v.yawRate *= 1 - damp(9 * smoothstep(0.5, 0.95, Math.abs(beta)), dt) * blend;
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
  v.bump *= Math.exp(-dt * BUMP_RECOVER);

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
  const hit = ground.hit(v.x, v.z);
  if (hit) {
    const mix = ground.surface(hit);
    v.surface = mix.type;
    v.powder = mix.powder;
    v.ice = mix.ice;
    const reach = CAR.halfWidth + 0.75 * Math.abs(c * -hit.tz + s * -hit.tx) * 0.9;
    const depth = hit.edge + reach - (hit.bridge ? 0.1 : 0.35);
    if (depth > 0) {
      const n = edgeNormal(v.x, v.z, hit, ground);
      const out = wx * n.x + wz * n.z;
      // 触れた瞬間の、壁に向かう速さを衝撃として扱う
      // 雪原の外周は深くやわらかい吹きだまりで、沈みながらゆっくり押し戻される
      const soft = hit.open && !hit.bridge;
      if (!touched && out > 0.8) v.impact = Math.max(v.impact, out * (soft ? 0.5 : 1));
      const hard = hit.bridge ? 0.02 : soft ? 0.9 : 0.55;
      v.plow = clamp(depth / 0.55, 0, 1);
      // 雪に沈むほど強く押し返し、触れている間は減速する
      let push = -depth * (hit.bridge ? 90 : soft ? 15 : 26) * dt;
      if (out > 0) push -= out * damp(hit.bridge ? 40 : soft ? 4.5 : 7, dt);
      if (depth > hard) {
        const over = depth - hard;
        v.x -= n.x * over;
        v.z -= n.z * over;
        if (out > 0) {
          v.impact = Math.max(v.impact, out * (soft ? 0.5 : 1));
          push -= out;
        }
      }
      // 硬い欄干に跳ね返されて後ろ向きに止まらないよう、戻る速さを抑える
      if (hit.bridge) push = Math.max(push, -Math.max(out, 0) - 0.25);
      // 雪原の外周では道の向きが当てにならないので、縁に沿う向きを使う
      const sideX = hit.open ? -n.z : hit.tx;
      const sideZ = hit.open ? n.x : hit.tz;
      // 壁へほぼ正面を向いているときは、車首より流れている向きを優先する
      const facing = c * sideX - s * sideZ;
      const flow = wx * sideX + wz * sideZ;
      const along = (Math.abs(facing) < 0.6 && Math.abs(flow) > 1 ? flow : facing) >= 0 ? 1 : -1;
      const tx = sideX * along;
      const tz = sideZ * along;
      // 受け止められた勢いの一部を壁沿いへ逃がし、横向きに当たっても止まらず流れ続けるようにする
      const kept = out > 0 ? Math.min(out, -push) * 0.45 : 0;
      // 強くぶつかったときは壁沿いの勢いも失う。軽くこすっただけなら流し、遅いときは止めきらない。
      // やわらかい雪原の外周と、氷で滑って当たりやすい橋では控えめにする
      const bump = smoothstep(BUMP_FROM, BUMP_FULL, out);
      const lost = Math.max(0, bump - v.bump) * BUMP_LOSS * (soft || hit.bridge ? 0.4 : 1) * smoothstep(3, 9, Math.abs(flow));
      v.bump = Math.max(v.bump, bump);
      const drag = 1 - clamp(v.plow * 0.6 * dt, 0, 0.5);
      wx = (wx * (1 - lost) + n.x * push + tx * kept) * drag;
      wz = (wz * (1 - lost) + n.z * push + tz * kept) * drag;
      const want = Math.atan2(-tz, tx);
      const diff = Math.atan2(Math.sin(want - v.yaw), Math.cos(want - v.yaw));
      const inward = (c * n.x - s * n.z) * (v.vf < -0.3 ? -1 : 1) > 0.02;
      if (inward) {
        // 壁に沿う向きへ車首を戻す。止まりかけていても効かせ、雪に刺さったままにしない
        // 欄干は硬く、ほとんど沈まないので、わずかな触れ方でも効かせる
        const contact = smoothstep(0, hit.bridge ? 0.006 : 0.03, v.plow);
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
  const floor = (hF + hR + hL + hRt) / 4;
  const groundV = clamp((floor - v.y) / dt, -8, 8);
  v.y = lerp(v.y, floor, damp(26, dt));
  v.pitch = lerp(v.pitch, slopePitch, damp(15, dt));
  v.roll = lerp(v.roll, slopeRoll, damp(15, dt));
  const latAccel = v.yawRate * v.vf;
  const spring = (pos: number, vel: number, goal: number, k: number, d: number): number => (goal - pos) * k - vel * d;
  v.bodyPitchV += spring(v.bodyPitch, v.bodyPitchV, clamp(accel, -7, 5) * 0.0085, 130, 11) * dt;
  v.bodyRollV += spring(v.bodyRoll, v.bodyRollV, clamp(latAccel, -8, 8) * -0.0095 * (1 + 0.7 * v.drift), 120, 10) * dt;
  v.heaveV += (spring(v.heave, v.heaveV, 0, 190, 13) - groundV * 0.6) * dt;
  v.bodyPitch += v.bodyPitchV * dt;
  v.bodyRoll += v.bodyRollV * dt;
  v.heave = clamp(v.heave + v.heaveV * dt, -0.07, 0.07);

  v.wheelSpin += (v.vf / CAR.wheelRadius) * dt;
  const spin = input.throttle > 0.5 ? smoothstep(lerp(4, 9, Math.max(v.powder, v.ice)), 0.5, speed) * 0.5 : 0;
  const slide = smoothstep(0.09, 0.34, Math.abs(alphaR)) * smoothstep(3, 7, speed);
  const lock = input.brake > 0.7 ? smoothstep(4, 12, v.vf) * 0.6 : 0;
  v.slip = lerp(v.slip, Math.max(spin, slide, lock), damp(12, dt));
}

/** 走れる範囲の外へ向かう向き */
function edgeNormal(x: number, z: number, hit: RoadHit, ground: Ground): { x: number; z: number } {
  const e = 0.25;
  const sx = (ground.hit(x + e, z)?.edge ?? hit.edge) - (ground.hit(x - e, z)?.edge ?? hit.edge);
  const sz = (ground.hit(x, z + e)?.edge ?? hit.edge) - (ground.hit(x, z - e)?.edge ?? hit.edge);
  const len = Math.hypot(sx, sz);
  if (len < 1e-6) return { x: -hit.tz, z: hit.tx };
  return { x: sx / len, z: sz / len };
}

export const speedKmh = (v: VehicleState): number => Math.hypot(v.vf, v.vl) * 3.6;

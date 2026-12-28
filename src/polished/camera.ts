import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from './core/noise';
import { slipAngle, type VehicleState } from './core/vehicle';
import { LOOKOUT_S, nearestRoad, roadAt, roads, surfaceHeight, terrainHeight } from './core/world';

const lookout = roadAt(roads[0]!, LOOKOUT_S);

export type View = 'chase' | 'low' | 'hood';
const ORDER: View[] = ['chase', 'low', 'hood'];

/** 追従カメラ。進行方向をゆっくり追い、路肩の雪や建物にめり込まない位置へ寄せる */
export class ChaseCamera {
  view: View = 'chase';
  private yaw = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private ready = false;
  private shake = 0;
  private time = 0;
  /** 曲がる側へ寄せる量（m）。車が行き先を隠さないようにする */
  private side = 0;
  /** 展望所で町のほうへ振り向く角度 */
  private glance = 0;
  private lean = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  next(): View {
    this.view = ORDER[(ORDER.indexOf(this.view) + 1) % ORDER.length]!;
    this.ready = false;
    return this.view;
  }

  snap(): void {
    this.ready = false;
  }

  kick(amount: number): void {
    this.shake = Math.min(0.5, this.shake + amount);
  }

  update(v: VehicleState, aspect: number, dt: number): void {
    this.time += dt;
    this.shake *= Math.exp(-dt * 6);
    const cam = this.camera;
    const speed = Math.hypot(v.vf, v.vl);
    const fast = smoothstep(4, 20, speed);
    // 縦画面では横の視野が狭くなるので、縦の視野角を広げる
    const wide = clamp(1.25 / aspect, 1, 1.5);
    const jx = Math.sin(this.time * 47) * this.shake * 0.12;
    const jy = Math.sin(this.time * 61 + 1) * this.shake * 0.16;

    if (this.view === 'hood') {
      const c = Math.cos(v.yaw);
      const s = Math.sin(v.yaw);
      const pitch = v.pitch + v.bodyPitch;
      const h = 1.12 + v.heave;
      const f = 0.62;
      cam.position.set(v.x + c * f, v.y + h + Math.sin(pitch) * f + jy * 0.4, v.z - s * f);
      const y2 = v.yaw + v.steer * 0.12;
      cam.up.set(0, 1, 0);
      cam.lookAt(cam.position.x + Math.cos(y2) * 10, cam.position.y + Math.sin(pitch) * 8 - 0.7, cam.position.z - Math.sin(y2) * 10);
      cam.rotateZ((v.roll + v.bodyRoll) * -0.45);
      this.setFov((64 + fast * 6) * Math.min(1.25, wide));
      this.ready = false;
      return;
    }

    const low = this.view === 'low';
    // 滑っているときは車首より進行方向を優先して映す
    const travel = speed > 2 && v.vf > 0 ? Math.atan2(v.vl, Math.max(2, v.vf)) * lerp(0.45, 0.62, v.drift) : 0;
    const goalYaw = v.yaw + travel;
    if (!this.ready) this.yaw = goalYaw;
    const diff = Math.atan2(Math.sin(goalYaw - this.yaw), Math.cos(goalYaw - this.yaw));
    this.yaw += diff * damp(lerp(2.6, 4.6, fast) + v.drift * 0.8, dt);
    // 流れている間は少し引いて傾け、車の向きと進む向きの差を見せる
    this.lean += (clamp(-slipAngle(v) * 0.09, -0.05, 0.05) * v.drift - this.lean) * damp(4, dt);
    const dist = (low ? 4.1 : 5.9) + v.drift * 0.7 + fast * 0.9 + (wide - 1) * 0.6;
    const height = (low ? 0.95 : 2.35) + (wide - 1) * 0.7;
    this.side += (clamp(v.steer * 3.2, -1, 1) * 0.65 * (low ? 0.6 : 1) - this.side) * damp(1.8, dt);
    // 展望所では町のほうへ目を向ける。止まるとさらに大きく見渡す
    const toLook = Math.hypot(v.x - lookout.x, v.z - lookout.z);
    const north = Math.atan2(Math.sin(Math.PI / 2 - v.yaw), Math.cos(Math.PI / 2 - v.yaw));
    const turn = Math.abs(north) < 2.4 ? clamp(north, -1, 1) * smoothstep(36, 14, toLook) * lerp(1, 0.4, smoothstep(1, 7, speed)) : 0;
    this.glance += (turn - this.glance) * damp(1.6, dt);
    const cx = Math.cos(this.yaw + this.glance);
    const cz = -Math.sin(this.yaw + this.glance);
    let gx = v.x - cx * dist + cz * this.side;
    let gz = v.z - cz * dist - cx * this.side;
    // 道の外へ出るぶんを内側へ戻す
    for (let i = 0; i < 3; i++) {
      const hit = nearestRoad(gx, gz);
      const over = hit ? hit.edge - (hit.bridge ? -0.2 : 0.7) : 0;
      if (!hit || over <= 0) break;
      const tx = v.x - gx;
      const tz = v.z - gz;
      const side = Math.sign(-hit.tz * tx + hit.tx * tz) || 1;
      gx += -hit.tz * side * over;
      gz += hit.tx * side * over;
    }
    const ground = Math.max(surfaceHeight(gx, gz), nearestRoad(gx, gz)?.bridge ? -9 : terrainHeight(gx, gz));
    // 坂では傾きに半分だけ沿わせる
    const base = v.y - Math.sin(v.pitch) * dist * 0.55;
    const gy = Math.max(base + height + Math.abs(this.glance) * 1.6, ground + 0.75);
    if (!this.ready) this.pos.set(gx, gy, gz);
    this.pos.x += (gx - this.pos.x) * damp(16, dt);
    this.pos.z += (gz - this.pos.z) * damp(16, dt);
    this.pos.y += (gy - this.pos.y) * damp(7, dt);
    const ahead = 5 + fast * 3;
    const lookYaw = goalYaw + this.glance;
    const lx = v.x + Math.cos(lookYaw) * ahead + cz * this.side * 0.6;
    const lz = v.z - Math.sin(lookYaw) * ahead - cx * this.side * 0.6;
    const ly = v.y + (low ? 0.95 : 0.85) + Math.sin(v.pitch) * ahead * 0.8 * (1 - Math.min(1, Math.abs(this.glance) * 2)) - Math.abs(this.glance) * 0.9;
    if (!this.ready) this.look.set(lx, ly, lz);
    const k = damp(12, dt);
    this.look.x += (lx - this.look.x) * k;
    this.look.z += (lz - this.look.z) * k;
    this.look.y += (ly - this.look.y) * damp(8, dt);
    this.ready = true;
    cam.position.set(this.pos.x + jx, this.pos.y + jy, this.pos.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    cam.rotateZ(clamp(v.yawRate * fast * 0.018, -0.03, 0.03) + this.lean);
    this.setFov((50 + fast * 9) * wide);
  }

  private setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }
}

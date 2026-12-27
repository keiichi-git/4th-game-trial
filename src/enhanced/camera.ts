import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from './core/noise';
import type { VehicleState } from './core/vehicle';
import { nearestRoad, surfaceHeight, terrainHeight } from './core/world';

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
    const travel = speed > 2 && v.vf > 0 ? Math.atan2(v.vl, Math.max(2, v.vf)) * 0.45 : 0;
    const goalYaw = v.yaw + travel;
    if (!this.ready) this.yaw = goalYaw;
    const diff = Math.atan2(Math.sin(goalYaw - this.yaw), Math.cos(goalYaw - this.yaw));
    this.yaw += diff * damp(lerp(2.6, 4.6, fast), dt);
    const dist = (low ? 3.9 : 5.0) + fast * 0.7 + (wide - 1) * 0.6;
    const height = (low ? 0.95 : 1.95) + (wide - 1) * 0.7;
    const cx = Math.cos(this.yaw);
    const cz = -Math.sin(this.yaw);
    let gx = v.x - cx * dist;
    let gz = v.z - cz * dist;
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
    const gy = Math.max(base + height, ground + 0.75);
    if (!this.ready) this.pos.set(gx, gy, gz);
    this.pos.x += (gx - this.pos.x) * damp(16, dt);
    this.pos.z += (gz - this.pos.z) * damp(16, dt);
    this.pos.y += (gy - this.pos.y) * damp(7, dt);
    const ahead = 2.6 + fast * 2.4;
    const lx = v.x + Math.cos(goalYaw) * ahead;
    const lz = v.z - Math.sin(goalYaw) * ahead;
    const ly = v.y + (low ? 0.95 : 1.12) + Math.sin(v.pitch) * ahead * 0.8;
    if (!this.ready) this.look.set(lx, ly, lz);
    const k = damp(12, dt);
    this.look.x += (lx - this.look.x) * k;
    this.look.z += (lz - this.look.z) * k;
    this.look.y += (ly - this.look.y) * damp(8, dt);
    this.ready = true;
    cam.position.set(this.pos.x + jx, this.pos.y + jy, this.pos.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    cam.rotateZ(clamp(v.yawRate * fast * 0.018, -0.03, 0.03));
    this.setFov((50 + fast * 9) * wide);
  }

  private setFov(fov: number): void {
    if (Math.abs(this.camera.fov - fov) < 0.01) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }
}

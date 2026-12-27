import * as THREE from 'three';
import type { Collider } from './core/collision';
import { damp } from './core/math';
import type { VehicleState } from './core/vehicle';

const VIEWS = [
  { back: 7.6, up: 3.5, ahead: 5, look: 1.1 }, // 後ろから
  { back: 14, up: 8.5, ahead: 5, look: 0 }, // 高め・遠め
  { back: -0.95, up: 1.4, ahead: 12, look: 1.0 }, // ボンネット
] as const;

export class ChaseCamera {
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 900);
  private view = 0;
  private yaw = 0;
  private back: number = VIEWS[0].back;
  private up: number = VIEWS[0].up;
  private readonly boxes;

  constructor(colliders: readonly Collider[]) {
    this.boxes = colliders.filter((c) => c.kind === 'box');
  }

  next(): void { this.view = (this.view + 1) % VIEWS.length; }

  snap(v: VehicleState): void {
    this.yaw = v.heading;
    this.back = VIEWS[this.view]!.back;
    this.up = VIEWS[this.view]!.up;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    // 縦長画面でも左右の景色が見えるよう視野を広げる
    this.camera.fov = aspect < 1 ? 74 : 60;
    this.camera.updateProjectionMatrix();
  }

  update(v: VehicleState, dt: number): void {
    const view = VIEWS[this.view]!;
    const first = view.back < 0;
    this.yaw += (v.heading - this.yaw) * (first ? 1 : damp(5, dt));
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);

    // 間に家があるときは、めり込まない距離まで寄せる
    let want: number = view.back;
    for (let d = 1.5; d <= view.back; d += 0.5) {
      const x = v.x - fx * d;
      const z = v.z - fz * d;
      if (this.boxes.some((b) => Math.abs(x - b.x) < b.hw + 0.9 && Math.abs(z - b.z) < b.hd + 0.9)) {
        want = Math.max(1.5, d - 0.5);
        break;
      }
    }
    this.back += (want - this.back) * damp(want < this.back ? 14 : 4, dt);
    this.up += (view.up - this.up) * damp(5, dt);
    this.camera.position.set(v.x - fx * this.back, this.up, v.z - fz * this.back);
    this.camera.lookAt(v.x + fx * view.ahead, view.look, v.z + fz * view.ahead);
  }
}

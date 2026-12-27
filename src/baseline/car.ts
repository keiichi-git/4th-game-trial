import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { damp } from './core/math';
import { forwardSpeed, lateralSpeed, type VehicleState } from './core/vehicle';

const WHEEL_R = 0.36;

/** 小さな赤い車。前は +z */
export class CarView {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly frontWheels: THREE.Group[] = [];
  private readonly spinners: THREE.Object3D[] = [];
  private readonly tail = new THREE.MeshStandardMaterial({ color: 0x7a0d0d, emissive: 0xff2010, emissiveIntensity: 0.8 });
  private lastSpeed = 0;

  constructor() {
    const paint = new THREE.MeshStandardMaterial({ color: 0xc8301f, roughness: 0.35, metalness: 0.15 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf2e8d5, roughness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x18243c, roughness: 0.12, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 0.8 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xb8c0cc, roughness: 0.3, metalness: 0.7 });
    const wood = new THREE.MeshStandardMaterial({ color: 0xb9793e, roughness: 0.7 });
    const lamp = new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: 0xffe2a0, emissiveIntensity: 2.5 });

    const box = (
      m: THREE.Material, w: number, h: number, d: number,
      x: number, y: number, z: number, r = 0.06,
    ) => {
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.body.add(mesh);
      return mesh;
    };

    box(paint, 1.6, 0.56, 3.0, 0, 0.66, 0, 0.2);
    box(paint, 1.3, 0.2, 0.95, 0, 0.94, 0.95, 0.1);
    box(glass, 1.36, 0.62, 1.6, 0, 1.2, -0.3, 0.16);
    box(cream, 1.42, 0.14, 1.5, 0, 1.52, -0.3, 0.07);
    for (const sx of [-1, 1]) {
      for (const z of [0.4, -0.35, -1.0]) box(cream, 0.08, 0.56, 0.09, sx * 0.67, 1.2, z, 0.03);
      box(chrome, 0.16, 0.13, 0.1, sx * 0.86, 1.02, 0.45, 0.04);
    }
    box(chrome, 1.5, 0.14, 0.16, 0, 0.45, 1.5);
    box(chrome, 1.5, 0.14, 0.16, 0, 0.45, -1.5);
    box(dark, 0.7, 0.16, 0.06, 0, 0.68, 1.49, 0.02);
    box(cream, 0.44, 0.18, 0.04, 0, 0.62, -1.51, 0.02);

    // 屋根のスキー板
    box(dark, 1.3, 0.05, 0.07, 0, 1.63, 0.15, 0.02);
    box(dark, 1.3, 0.05, 0.07, 0, 1.63, -0.75, 0.02);
    box(wood, 0.12, 0.05, 2.1, -0.3, 1.68, -0.3, 0.02);
    box(wood, 0.12, 0.05, 2.1, -0.12, 1.68, -0.3, 0.02);

    const lampGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.08, 18).rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      const l = new THREE.Mesh(lampGeo, lamp);
      l.position.set(sx * 0.56, 0.72, 1.5);
      this.body.add(l);
      box(this.tail, 0.24, 0.2, 0.06, sx * 0.6, 0.72, -1.5, 0.03);
    }

    const tire = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.26, 20).rotateZ(Math.PI / 2);
    const hub = new THREE.CylinderGeometry(0.19, 0.19, 0.28, 6).rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 0.74, WHEEL_R, sz * 0.95);
        const spin = new THREE.Group();
        const t = new THREE.Mesh(tire, dark);
        t.castShadow = true;
        spin.add(t, new THREE.Mesh(hub, chrome));
        pivot.add(spin);
        this.root.add(pivot);
        this.spinners.push(spin);
        if (sz > 0) this.frontWheels.push(pivot);
      }
    }

    const beam = new THREE.SpotLight(0xffe6b8, 260, 48, 0.5, 0.6, 1.6);
    beam.position.set(0, 1.0, 1.5);
    beam.target.position.set(0, 0, 15);
    this.root.add(beam, beam.target, this.body);
  }

  update(v: VehicleState, braking: boolean, dt: number): void {
    const speed = forwardSpeed(v);
    this.root.position.set(v.x, 0, v.z);
    this.root.rotation.y = v.heading;
    for (const w of this.frontWheels) w.rotation.y = -v.steer * 0.45;
    for (const s of this.spinners) s.rotation.x += (speed / WHEEL_R) * dt;

    // 加減速と横滑りに合わせて車体を傾ける
    const accel = dt > 0 ? (speed - this.lastSpeed) / dt : 0;
    this.lastSpeed = speed;
    const pitch = THREE.MathUtils.clamp(-accel * 0.004, -0.06, 0.06);
    const roll = THREE.MathUtils.clamp(-lateralSpeed(v) * 0.018, -0.09, 0.09);
    this.body.rotation.x += (pitch - this.body.rotation.x) * damp(7, dt);
    this.body.rotation.z += (roll - this.body.rotation.z) * damp(7, dt);
    this.tail.emissiveIntensity = braking ? 3 : 0.8;
  }
}

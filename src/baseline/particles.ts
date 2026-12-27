import * as THREE from 'three';
import { glowTexture } from './world';

const mod = (v: number, n: number) => ((v % n) + n) % n;

/** カメラの周りに降り続ける雪 */
export class Snowfall {
  private static readonly COUNT = 1800;
  private static readonly SIZE = 56;
  private static readonly HEIGHT = 26;
  private readonly pos = new Float32Array(Snowfall.COUNT * 3);
  private readonly seed = new Float32Array(Snowfall.COUNT);
  private readonly geo = new THREE.BufferGeometry();
  private time = 0;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < Snowfall.COUNT; i++) {
      this.pos[i * 3] = Math.random() * Snowfall.SIZE;
      this.pos[i * 3 + 1] = Math.random() * Snowfall.HEIGHT;
      this.pos[i * 3 + 2] = Math.random() * Snowfall.SIZE;
      this.seed[i] = Math.random();
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const points = new THREE.Points(this.geo, new THREE.PointsMaterial({
      map: glowTexture(), color: 0xffffff, size: 0.24, transparent: true, opacity: 0.85, depthWrite: false,
    }));
    points.frustumCulled = false;
    scene.add(points);
  }

  update(center: THREE.Vector3, dt: number): void {
    this.time += dt;
    const { SIZE, HEIGHT } = Snowfall;
    const minX = center.x - SIZE / 2;
    const minZ = center.z - SIZE / 2;
    for (let i = 0; i < Snowfall.COUNT; i++) {
      const s = this.seed[i]!;
      const k = i * 3;
      const x = this.pos[k]! + (0.7 + Math.sin(this.time * 1.3 + s * 40) * 0.6) * dt;
      const z = this.pos[k + 2]! + Math.cos(this.time + s * 60) * 0.5 * dt;
      this.pos[k] = minX + mod(x - minX, SIZE);
      this.pos[k + 1] = mod(this.pos[k + 1]! - (1.8 + s * 1.6) * dt, HEIGHT);
      this.pos[k + 2] = minZ + mod(z - minZ, SIZE);
    }
    this.geo.attributes.position!.needsUpdate = true;
  }
}

/** タイヤが巻き上げる雪煙 */
export class SnowSpray {
  private static readonly COUNT = 160;
  private readonly pos = new Float32Array(SnowSpray.COUNT * 3).fill(-100);
  private readonly vel = new Float32Array(SnowSpray.COUNT * 3);
  private readonly life = new Float32Array(SnowSpray.COUNT);
  private readonly geo = new THREE.BufferGeometry();
  private next = 0;
  private carry = 0;

  constructor(scene: THREE.Scene) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const points = new THREE.Points(this.geo, new THREE.PointsMaterial({
      map: glowTexture(), color: 0xdfe9ff, size: 0.8, transparent: true, opacity: 0.4, depthWrite: false,
    }));
    points.frustumCulled = false;
    scene.add(points);
  }

  /** rate：1 秒あたりに出す粒の数 */
  update(x: number, z: number, heading: number, rate: number, dt: number): void {
    this.carry += rate * dt;
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    while (this.carry >= 1) {
      this.carry -= 1;
      const i = this.next;
      this.next = (this.next + 1) % SnowSpray.COUNT;
      const side = Math.random() < 0.5 ? -0.75 : 0.75;
      this.pos.set([x - fx * 1.1 - fz * side, 0.2, z - fz * 1.1 + fx * side], i * 3);
      this.vel.set([
        -fx * 1.5 + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.6, -fz * 1.5 + (Math.random() - 0.5) * 2,
      ], i * 3);
      this.life[i] = 0.7;
    }
    for (let i = 0; i < SnowSpray.COUNT; i++) {
      if (this.life[i]! <= 0) continue;
      const k = i * 3;
      this.life[i]! -= dt;
      if (this.life[i]! <= 0) {
        this.pos[k + 1] = -100;
        continue;
      }
      this.vel[k + 1]! -= 4.5 * dt;
      for (let a = 0; a < 3; a++) this.pos[k + a]! += this.vel[k + a]! * dt;
    }
    this.geo.attributes.position!.needsUpdate = true;
  }
}

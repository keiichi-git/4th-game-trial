import * as THREE from 'three';
import { patchNight } from './shading';

/** 後輪が残すタイヤ跡。古い順に消えていく帯 */
export class Tracks {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly info: THREE.BufferAttribute;
  private readonly across: THREE.BufferAttribute;
  private head = 0;
  private length = 0;
  private last: { x: number; z: number }[] = [];
  private broken = true;

  constructor(private readonly count = 420) {
    this.headUniform.value.y = count;
    const verts = count * 2 * 2;
    this.position = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.info = new THREE.BufferAttribute(new Float32Array(verts * 4), 4);
    this.across = new THREE.BufferAttribute(new Float32Array(verts * 4), 4);
    for (const a of [this.position, this.info, this.across]) a.setUsage(THREE.DynamicDrawUsage);
    const index: number[] = [];
    for (let w = 0; w < 2; w++) {
      for (let i = 0; i < count; i++) {
        const a = (w * count + i) * 2;
        const b = (w * count + ((i + 1) % count)) * 2;
        // 進む向きに対して左・右の順に点が並ぶので、上から見て表になる向きに張る
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.position);
    const up = new Float32Array(verts * 3);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    g.setAttribute('aInfo', this.info);
    g.setAttribute('aAcross', this.across);
    g.setIndex(index);
    const material = patchNight(
      new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      {
        key: 'tracks',
        uniforms: { uHead: this.headUniform },
        // aInfo = [横 -1..1, 進んだ距離, 記録した番号, 強さ]、aAcross = [横の向き x, z, 新雪, 氷]
        vertexHead: 'attribute vec4 aInfo; attribute vec4 aAcross; varying vec4 vInfo; varying vec4 vAcross;',
        vertexBody: 'vInfo = aInfo; vAcross = aAcross;',
        head: 'uniform vec2 uHead; varying vec4 vInfo; varying vec4 vAcross;',
        surface: /* glsl */ `
          float x = vInfo.x;
          float s = vInfo.y;
          float near = smoothstep(26.0, 6.0, wDist);
          // 斜め溝のブロック模様
          float bar = smoothstep(0.30, 0.5, abs(fract(s * 11.0 + abs(x) * 0.8) - 0.5) * 2.0);
          float inside = smoothstep(0.86, 0.72, abs(x));
          float groove = smoothstep(0.02, 0.10, abs(abs(x) - 0.26));
          float press = inside * mix(0.75, bar * groove, near * 0.7);
          float ridge = smoothstep(0.68, 0.84, abs(x)) * smoothstep(1.0, 0.88, abs(x));
          float age = (uHead.x - vInfo.z) / uHead.y;
          float strength = vInfo.w * smoothstep(1.0, 0.55, age);
          diffuseColor.rgb = mix(vec3(0.36, 0.41, 0.50), vec3(0.88, 0.92, 0.98), ridge);
          diffuseColor.a = clamp(press * 0.62 + ridge * 0.42, 0.0, 1.0) * strength;
          // 新雪：タイヤが沈んだ深い溝と、両脇に盛り上がった縁
          float deep = vAcross.z;
          float lumps = texture2D(uNoise, vWPos.xz * 1.7).g;
          float trough = smoothstep(0.66, 0.40, abs(x) + (lumps - 0.5) * 0.24);
          float berm = smoothstep(0.42, 0.62, abs(x)) * smoothstep(1.0, 0.72, abs(x) + (lumps - 0.5) * 0.2);
          vec3 deepCol = mix(vec3(0.97, 0.99, 1.0), vec3(0.25, 0.32, 0.45) * (0.8 + 0.4 * lumps), trough);
          diffuseColor.rgb = mix(diffuseColor.rgb, deepCol, deep);
          diffuseColor.a = mix(diffuseColor.a, max(trough * 0.88, berm * 0.75) * strength, deep);
          // 氷：白く引っかいた細い筋だけが残る
          float scratch = smoothstep(0.55, 0.85, texture2D(uNoise, vec2(x * 0.35 + 0.2, s * 0.012)).g) * inside;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.88, 0.95), vAcross.w);
          diffuseColor.a = mix(diffuseColor.a, scratch * 0.55 * strength, vAcross.w);
          // 溝の側面で光の当たり方を変える
          wN = normalize(wN + vec3(vAcross.x, 0.0, vAcross.y) * (smoothstep(0.55, 0.8, abs(x)) * sign(x) * -0.9 * (1.0 - ridge) + ridge * sign(x) * 0.6) * (1.0 - deep));
          wN = normalize(wN + vec3(vAcross.x, 0.0, vAcross.y) * sign(x) * deep * (berm * 1.1 - trough * smoothstep(0.1, 0.5, abs(x)) * 1.3));`,
      },
    );
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = 2;
  }

  private readonly headUniform = { value: new THREE.Vector2(0, 420) };

  /** 次に置く点を過去とつなげない（リセット時） */
  cut(): void {
    this.broken = true;
  }

  /** wheels は左右の接地点。side は車体の横方向（ワールド） */
  update(wheels: readonly { x: number; y: number; z: number }[], sideX: number, sideZ: number, strength: number, slip: number, powder: number, ice: number): void {
    this.mix = [powder, ice];
    // 今回さわる輪の範囲だけを GPU へ送り直す（送り終えた範囲は three.js が消す）
    this.from = this.head;
    const first = wheels[0]!;
    const prev = this.last[0];
    const moved = prev ? Math.hypot(first.x - prev.x, first.z - prev.z) : Infinity;
    if (moved < 0.22) {
      // 先頭の点だけ車輪に追従させ、帯が車輪から離れないようにする
      if (this.head > 0) this.write(this.head, wheels, sideX, sideZ, strength, slip);
      this.stack(this.head, this.head + 1);
      this.flush();
      return;
    }
    if (moved > 3) this.broken = true;
    if (prev && !this.broken) this.length += moved;
    if (this.broken) {
      // 前の帯はその場で閉じ、離れた所から始める。間には見えない点を 2 つ挟み、帯が渡らないようにする
      this.stack(this.head, this.head + 1);
      this.head += 2;
      this.last = [];
    }
    this.write(this.head, wheels, sideX, sideZ, this.broken ? 0 : strength, slip);
    this.head++;
    this.write(this.head, wheels, sideX, sideZ, strength, slip);
    // 輪の先（最も古い点）は見えなくしておく
    for (let w = 0; w < 2; w++) {
      for (const k of [1, 2]) {
        const o = (w * this.count + ((this.head + k) % this.count)) * 2;
        this.info.setW(o, 0);
        this.info.setW(o + 1, 0);
      }
    }
    this.stack(this.head, this.head + 1);
    this.broken = false;
    this.last = wheels.map((p) => ({ x: p.x, z: p.z }));
    this.flush();
  }

  private mix: [powder: number, ice: number] = [0, 0];
  private from = 0;

  /** to の点を from の真上へ重ねて見えなくする。輪の継ぎ目（最新の点と最も古い点の間）に帯が張られるのを防ぐ */
  private stack(from: number, to: number): void {
    for (let w = 0; w < 2; w++) {
      const a = (w * this.count + (from % this.count)) * 2;
      const b = (w * this.count + (to % this.count)) * 2;
      for (const k of [0, 1]) {
        this.position.setXYZ(b + k, this.position.getX(a + k), this.position.getY(a + k), this.position.getZ(a + k));
        this.info.setW(b + k, 0);
      }
    }
  }

  private write(slot: number, wheels: readonly { x: number; y: number; z: number }[], sx: number, sz: number, strength: number, slip: number): void {
    // 新雪では雪を押しのけて太く、横滑り中はさらに広く残る
    const [powder, ice] = this.mix;
    const half = 0.092 + slip * 0.03 + powder * (0.13 + slip * 0.12);
    const i = slot % this.count;
    wheels.forEach((p, w) => {
      const o = (w * this.count + i) * 2;
      this.position.setXYZ(o, p.x - sx * half, p.y + 0.012, p.z - sz * half);
      this.position.setXYZ(o + 1, p.x + sx * half, p.y + 0.012, p.z + sz * half);
      const prev = this.last[0];
      const extra = slot === this.head && prev ? Math.hypot(wheels[0]!.x - prev.x, wheels[0]!.z - prev.z) : 0;
      this.info.setXYZW(o, -1, this.length + extra, slot, strength);
      this.info.setXYZW(o + 1, 1, this.length + extra, slot, strength);
      this.across.setXYZW(o, sx, sz, powder, ice);
      this.across.setXYZW(o + 1, sx, sz, powder, ice);
    });
  }

  private flush(): void {
    this.headUniform.value.set(this.head, this.count);
    for (const a of [this.position, this.info, this.across]) {
      for (let w = 0; w < 2; w++) {
        const first = this.from % this.count;
        const n = this.head - this.from + 3;
        const start = (w * this.count + first) * 2 * a.itemSize;
        const fit = Math.min(n, this.count - first);
        a.addUpdateRange(start, fit * 2 * a.itemSize);
        if (fit < n) a.addUpdateRange(w * this.count * 2 * a.itemSize, (n - fit) * 2 * a.itemSize);
      }
      a.needsUpdate = true;
    }
  }
}

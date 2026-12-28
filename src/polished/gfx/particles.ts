import * as THREE from 'three';
import { makeRng } from '../core/noise';
import { NIGHT_GLSL, night } from './shading';
import { makePuffTexture } from './textures';

/** 車の前照灯が空中の雪や湯気を照らす量 */
const BEAM_GLSL = /* glsl */ `
uniform vec3 uBeamPos;
uniform vec3 uBeamDir;
float beam(vec3 p) {
  vec3 d = p - uBeamPos;
  float l = length(d);
  float c = dot(d / max(l, 0.01), uBeamDir);
  return smoothstep(0.84, 0.985, c) * 26.0 / (l * l + 14.0) * smoothstep(0.2, 1.2, l);
}
`;

export const beamUniforms = {
  uBeamPos: { value: new THREE.Vector3() },
  uBeamDir: { value: new THREE.Vector3(1, 0, 0) },
};

function quads(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  return g;
}

/** 降る雪。カメラのまわりの箱の中で繰り返す。速度に応じて尾を引く */
export class Snowfall {
  readonly mesh: THREE.Mesh;
  private readonly offset = new THREE.Vector3();
  private readonly velocity = { value: new THREE.Vector3() };
  private readonly shift = { value: new THREE.Vector3() };
  private readonly pixel = { value: 0.001 };
  private readonly last = new THREE.Vector3();
  private readonly smooth = new THREE.Vector3();
  private ready = false;

  constructor(count: number) {
    const g = quads(count);
    const rng = makeRng(4);
    const seed = new Float32Array(count * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = rng();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...night, ...beamUniforms, uVelocity: this.velocity, uShift: this.shift, uPixel: this.pixel },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform vec3 uVelocity;
        uniform vec3 uShift;
        uniform float uPixel;
        varying vec2 vQ;
        varying vec3 vC;
        varying float vA;
        ${NIGHT_GLSL}
        ${BEAM_GLSL}
        const vec3 BOX = vec3(34.0, 20.0, 34.0);
        void main() {
          float w = aSeed.w;
          vec3 base = aSeed.xyz * BOX + uShift * vec3(0.75 + w * 0.5, 0.7 + w * 0.6, 0.75 + fract(w * 7.0) * 0.5);
          base += vec3(sin(uTime * (0.6 + w) + w * 40.0), 0.0, cos(uTime * (0.5 + w * 0.8) + w * 70.0)) * 0.35;
          vec3 rel = mod(base - cameraPosition, BOX) - BOX * 0.5;
          vec3 p = cameraPosition + rel;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float dist = -mv.z;
          float size = 0.0065 + 0.008 * fract(w * 13.0);
          float minSize = dist * uPixel * 0.85;
          float s = max(size, minSize);
          // 見かけの速度の向きに伸ばす
          vec3 vel = (viewMatrix * vec4(uVelocity * vec3(1.0, 0.7 + w * 0.6, 1.0), 0.0)).xyz;
          vec2 streak = (vel.xy + mv.xy / max(dist, 0.5) * vel.z) * 0.0055;
          float len = length(streak);
          vec2 axis = len > 1e-4 ? streak / len : vec2(0.0, 1.0);
          len = min(len, 0.16);
          vec2 q = position.xy;
          mv.xy += axis * q.y * (s + len) + vec2(-axis.y, axis.x) * q.x * s;
          vQ = q;
          gl_Position = projectionMatrix * mv;
          float edge = smoothstep(17.0, 12.0, max(abs(rel.x), abs(rel.z))) * smoothstep(10.0, 7.5, abs(rel.y));
          float thin = (size * size) / (s * s) * s / (s + len * 0.7);
          vA = clamp(thin * 1.5, 0.0, 1.0) * edge * smoothstep(0.35, 1.3, dist);
          vec3 light = textureLod(uLightmap, mapUv(p.xz), 1.0).rgb * lampReach(p) * 1.1;
          for (int i = 0; i < 3; i++) {
            vec3 d = uLanterns[i].xyz - p;
            light += LANTERN_COLOR * uLanterns[i].w / (dot(d, d) * 0.3 + 1.0);
          }
          vC = vec3(0.045, 0.062, 0.105) + light + vec3(1.0, 0.93, 0.78) * beam(p) * 1.1 + uFlash;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec3 vC;
        varying float vA;
        void main() {
          float r = dot(vQ, vQ);
          float a = smoothstep(1.0, 0.1, r) * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vC, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
  }

  update(camera: THREE.PerspectiveCamera, height: number, dt: number): void {
    const wind = 0.75;
    this.offset.x += wind * dt;
    this.offset.y -= 1.15 * dt;
    this.offset.z += 0.25 * dt;
    this.shift.value.copy(this.offset);
    if (this.ready && dt > 0) {
      const v = camera.position.clone().sub(this.last).divideScalar(dt);
      // カメラ切替の瞬間移動で雪が線にならないように
      if (v.length() < 60) this.smooth.lerp(v, 1 - Math.exp(-dt * 10));
    }
    this.last.copy(camera.position);
    this.ready = true;
    this.velocity.value.set(wind, -1.15, 0.25).sub(this.smooth);
    this.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / height;
  }
}

const PUFF_FRAGMENT = /* glsl */ `
  uniform sampler2D uPuff;
  varying vec2 vUv;
  varying vec4 vC;
  void main() {
    float a = texture2D(uPuff, vUv).a * vC.a;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vC.rgb, a);
  }`;

const puffTexture = { value: null as THREE.Texture | null };

/** 湯けむり・煙突の煙。発生源ごとに粒を循環させる */
export function buildSteam(vents: readonly { x: number; y: number; z: number; size: number }[]): THREE.Mesh {
  puffTexture.value ??= makePuffTexture();
  const per = 26;
  const g = quads(vents.length * per);
  const origin = new Float32Array(vents.length * per * 4);
  const seed = new Float32Array(vents.length * per * 2);
  const rng = makeRng(8);
  vents.forEach((v, i) => {
    for (let k = 0; k < per; k++) {
      const o = i * per + k;
      origin.set([v.x, v.y, v.z, v.size], o * 4);
      seed.set([k / per + rng() * 0.04, rng()], o * 2);
    }
  });
  g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origin, 4));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 2));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...night, uPuff: puffTexture },
    vertexShader: /* glsl */ `
      attribute vec4 aOrigin;
      attribute vec2 aSeed;
      varying vec2 vUv;
      varying vec4 vC;
      ${NIGHT_GLSL}
      void main() {
        float size = aOrigin.w;
        float t = fract(aSeed.x + uTime * 0.085 / (0.6 + size * 0.4));
        float rise = (1.0 - exp(-t * 1.9)) * 8.5 * (0.5 + size * 0.5);
        vec3 p = aOrigin.xyz + vec3(0.0, rise, 0.0);
        p.x += t * t * 6.5 * (0.6 + 0.4 * size) + sin(uTime * 0.4 + aSeed.y * 30.0 + t * 5.0) * 0.4 * t;
        p.z += t * t * 1.8 + cos(uTime * 0.33 + aSeed.y * 50.0 + t * 4.0) * 0.5 * t;
        float r = size * (0.35 + t * 2.3);
        float a = aSeed.y * 6.28 + t * (aSeed.y - 0.5) * 3.0;
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * r;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        mv.xy += q;
        gl_Position = projectionMatrix * mv;
        float cell = floor(aSeed.y * 4.0);
        vUv = (position.xy * 0.5 + 0.5 + vec2(mod(cell, 2.0), floor(cell / 2.0))) * 0.5;
        vec3 glow = textureLod(uLightmap, mapUv(aOrigin.xz), 4.0).rgb;
        vec3 light = vec3(0.050, 0.066, 0.105) + glow * mix(0.55, 0.10, t) + uFlash * 0.6;
        float dist = length(p - cameraPosition);
        vC = vec4(applyFog(light, p), smoothstep(0.0, 0.08, t) * pow(1.0 - t, 1.5) * 0.62 * smoothstep(1.5, 7.0, dist));
      }`,
    fragmentShader: PUFF_FRAGMENT,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return mesh;
}

export interface PuffOptions {
  life: number;
  size: number;
  grow: number;
  alpha: number;
  gravity: number;
  drag: number;
  /** 尾灯に照らされる赤み */
  red?: number;
}

/** 雪煙・排気など、車から出る粒 */
export class PuffPool {
  readonly mesh: THREE.Mesh;
  private readonly data: { p: THREE.Vector3; v: THREE.Vector3; age: number; seed: number; o: PuffOptions }[] = [];
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private cursor = 0;

  constructor(private readonly capacity: number) {
    puffTexture.value ??= makePuffTexture();
    const g = quads(0);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.b.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aPos', this.a);
    g.setAttribute('aLook', this.b);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...night, ...beamUniforms, uPuff: puffTexture },
        vertexShader: /* glsl */ `
          attribute vec4 aPos;
          attribute vec4 aLook;
          varying vec2 vUv;
          varying vec4 vC;
          ${NIGHT_GLSL}
          ${BEAM_GLSL}
          void main() {
            float a = aLook.y * 6.28;
            vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
            mv.xy += mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * aPos.w;
            gl_Position = projectionMatrix * mv;
            float cell = floor(aLook.y * 4.0);
            vUv = (position.xy * 0.5 + 0.5 + vec2(mod(cell, 2.0), floor(cell / 2.0))) * 0.5;
            vec3 light = skyLight(vec3(0.0, 1.0, 0.0)) * 1.7 + vec3(0.05, 0.065, 0.09) + textureLod(uLightmap, mapUv(aPos.xz), 1.0).rgb * 0.75;
            light += vec3(1.0, 0.93, 0.78) * beam(aPos.xyz) * 0.6 + lanternLight(aPos.xyz, vec3(0.0, 1.0, 0.0)) * 0.7;
            light += vec3(1.0, 0.06, 0.02) * aLook.z;
            // カメラのすぐ前の雪煙は薄くして、車と行き先を隠さない
            vC = vec4(light * 1.05, aLook.x * smoothstep(1.2, 6.0, -mv.z));
          }`,
        fragmentShader: PUFF_FRAGMENT,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: PuffOptions): void {
    const item = { p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(vx, vy, vz), age: 0, seed: Math.random(), o };
    if (this.data.length < this.capacity) this.data.push(item);
    else this.data[this.cursor++ % this.capacity] = item;
  }

  update(dt: number): void {
    let n = 0;
    for (let i = this.data.length - 1; i >= 0; i--) {
      const d = this.data[i]!;
      d.age += dt;
      if (d.age >= d.o.life) {
        this.data[i] = this.data[this.data.length - 1]!;
        this.data.pop();
        continue;
      }
      d.v.y -= d.o.gravity * dt;
      d.v.multiplyScalar(Math.exp(-d.o.drag * dt));
      d.p.addScaledVector(d.v, dt);
    }
    for (const d of this.data) {
      const t = d.age / d.o.life;
      this.a.setXYZW(n, d.p.x, d.p.y, d.p.z, d.o.size + d.o.grow * Math.sqrt(t));
      this.b.setXYZW(n, d.o.alpha * Math.min(1, t * 9) * (1 - t) ** 1.4, d.seed, (d.o.red ?? 0) * (1 - t), 0);
      n++;
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.a.needsUpdate = true;
    this.b.needsUpdate = true;
  }
}

/** 灯具のまわりのにじみ */
export function buildHalos(spots: readonly { x: number; y: number; z: number; size: number; color: readonly [number, number, number] }[]): THREE.Mesh {
  const g = quads(spots.length);
  const p = new Float32Array(spots.length * 4);
  const c = new Float32Array(spots.length * 3);
  spots.forEach((s, i) => {
    p.set([s.x, s.y, s.z, s.size], i * 4);
    c.set(s.color, i * 3);
  });
  g.setAttribute('aPos', new THREE.InstancedBufferAttribute(p, 4));
  g.setAttribute('aColor', new THREE.InstancedBufferAttribute(c, 3));
  const mesh = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: night,
      vertexShader: /* glsl */ `
        attribute vec4 aPos;
        attribute vec3 aColor;
        uniform float uTime;
        varying vec2 vQ;
        varying vec3 vC;
        void main() {
          vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
          float dist = -mv.z;
          mv.xyz *= 1.0 - min(0.45, 0.35 / max(dist, 0.4));
          mv.xy += position.xy * aPos.w * (1.0 + dist * 0.006);
          vQ = position.xy;
          float flick = 0.94 + 0.06 * sin(uTime * 7.0 + aPos.x * 3.0) * sin(uTime * 3.7 + aPos.z);
          vC = aColor * flick * exp(-dist * 0.0016) * smoothstep(0.6, 3.0, dist);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ;
        varying vec3 vC;
        void main() {
          float r = length(vQ);
          float a = pow(max(0.0, 1.0 - r), 2.6) * 0.26 + pow(max(0.0, 1.0 - r * 3.2), 2.0) * 0.45;
          gl_FragColor = vec4(vC * a, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 22;
  return mesh;
}

/** 前照灯の光の筋（霧と細かな雪で見える） */
export function buildBeams(): THREE.Mesh {
  const L = 13;
  const g = new THREE.CylinderGeometry(2.5, 0.09, L, 28, 10, true);
  g.translate(0, L / 2, 0);
  g.rotateZ(-Math.PI / 2);
  const both = new THREE.InstancedBufferGeometry();
  both.index = g.index;
  both.setAttribute('position', g.getAttribute('position'));
  both.setAttribute('normal', g.getAttribute('normal'));
  both.setAttribute('aSide', new THREE.InstancedBufferAttribute(new Float32Array([-0.42, 0.42]), 1));
  both.instanceCount = 2;
  const mesh = new THREE.Mesh(
    both,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: night,
      vertexShader: /* glsl */ `
        attribute float aSide;
        varying vec3 vP;
        varying vec3 vN;
        varying float vX;
        void main() {
          vec3 p = position;
          p.y *= 0.62;
          vX = position.x / ${L.toFixed(1)};
          vec4 w = modelMatrix * vec4(p + vec3(1.42, 0.62, aSide), 1.0);
          vP = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        varying vec3 vN;
        varying float vX;
        ${NIGHT_GLSL}
        void main() {
          vec3 v = normalize(cameraPosition - vP);
          float soft = pow(abs(dot(v, normalize(vN))), 2.2);
          float n = texture2D(uNoise, vP.xz * 0.12 + vec2(uTime * 0.05, vP.y * 0.2)).r;
          float a = soft * pow(1.0 - vX, 2.0) * smoothstep(0.0, 0.03, vX) * (0.45 + n);
          gl_FragColor = vec4(vec3(1.0, 0.90, 0.70) * a * 0.085, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 24;
  return mesh;
}

/** 花火 */
export class Fireworks {
  readonly group = new THREE.Group();
  private shells: { mesh: THREE.Points; uniforms: { uAge: THREE.IUniform<number>; uColorA: THREE.IUniform<THREE.Color>; uColorB: THREE.IUniform<THREE.Color>; uSize: THREE.IUniform<number>; uScale: THREE.IUniform<number> }; age: number; on: boolean }[] = [];
  private queue: { at: number; x: number; y: number; z: number; size: number }[] = [];
  private clock = 0;
  onBurst: (size: number) => void = () => {};

  constructor() {
    const count = 620;
    const g = new THREE.BufferGeometry();
    const dir = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    const rng = makeRng(17);
    for (let i = 0; i < count; i++) {
      const y = 1 - (2 * (i + 0.5)) / count;
      const a = i * 2.39996;
      const r = Math.sqrt(1 - y * y);
      const inner = i % 5 === 0 ? 0.5 : 1;
      const k = inner * (0.94 + rng() * 0.12);
      dir.set([Math.cos(a) * r * k, y * k, Math.sin(a) * r * k], i * 3);
      seed[i] = rng() + (inner < 1 ? 10 : 0);
    }
    // 1 粒につき尾の点を重ねる
    const tail = 9;
    const D = new Float32Array(count * tail * 3);
    const S = new Float32Array(count * tail * 2);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < tail; k++) {
        D.set(dir.subarray(i * 3, i * 3 + 3), (i * tail + k) * 3);
        S.set([seed[i]!, k / tail], (i * tail + k) * 2);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(D, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(S, 2));
    for (let i = 0; i < 9; i++) {
      const uniforms = { uAge: { value: 0 }, uColorA: { value: new THREE.Color() }, uColorB: { value: new THREE.Color() }, uSize: { value: 30 }, uScale: { value: 900 } };
      const mesh = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms,
          vertexShader: /* glsl */ `
            attribute vec2 aSeed;
            uniform float uAge;
            uniform float uSize;
            uniform float uScale;
            uniform vec3 uColorA;
            uniform vec3 uColorB;
            varying vec3 vC;
            void main() {
              float core = step(5.0, aSeed.x);
              float s = fract(aSeed.x);
              float t = max(0.0, uAge - aSeed.y * 0.34 * min(1.0, uAge));
              float k = (1.0 - exp(-2.1 * t)) * uSize;
              vec3 p = position * k + vec3(0.0, -1.7 * t * t, 0.0);
              vec4 mv = modelViewMatrix * vec4(p, 1.0);
              float life = 2.5 + s * 0.9;
              float fade = smoothstep(life, life * 0.35, uAge) * (1.0 - aSeed.y * 0.85);
              float twinkle = uAge > 1.5 ? 0.55 + 0.45 * sin(uAge * 34.0 + s * 90.0) : 1.0;
              vC = mix(mix(uColorA, vec3(1.0, 0.72, 0.36), smoothstep(1.2, 2.6, uAge) * 0.55), uColorB, core) * fade * twinkle * (2.6 + 7.0 * exp(-uAge * 5.0));
              gl_PointSize = max(1.0, uScale * 0.55 / -mv.z * (1.0 - aSeed.y * 0.6));
              gl_Position = projectionMatrix * mv;
            }`,
          fragmentShader: /* glsl */ `
            varying vec3 vC;
            void main() {
              vec2 q = gl_PointCoord * 2.0 - 1.0;
              float a = smoothstep(1.0, 0.0, dot(q, q));
              gl_FragColor = vec4(vC * a, 1.0);
            }`,
        }),
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 21;
      this.group.add(mesh);
      this.shells.push({ mesh, uniforms, age: 0, on: false });
    }
  }

  /** (x,z) を中心に連続して打ち上げる */
  launch(x: number, y: number, z: number, count: number): void {
    const rng = makeRng(Math.floor(Math.abs(x * 13 + z * 7)) + 1);
    let at = this.clock + 0.4;
    for (let i = 0; i < count; i++) {
      const finale = i > count - 7;
      this.queue.push({ at, x: x + (rng() - 0.5) * 130, y: y + (rng() - 0.35) * 42, z: z + (rng() - 0.5) * 60, size: 24 + rng() * 22 + (finale ? 10 : 0) });
      at += finale ? 0.32 : 0.75 + rng() * 0.8;
    }
  }

  get active(): boolean {
    return this.queue.length > 0 || this.shells.some((s) => s.on);
  }

  update(dt: number, height: number): void {
    this.clock += dt;
    const flash = night.uFlash.value;
    flash.multiplyScalar(Math.exp(-dt * 2.6));
    while (this.queue.length && this.queue[0]!.at <= this.clock) {
      const q = this.queue.shift()!;
      const shell = this.shells.reduce((a, b) => (!b.on && a.on ? b : a.on && b.on && b.age > a.age ? b : a));
      const hue = [0.98, 0.09, 0.12, 0.38, 0.55, 0.78][Math.floor(Math.random() * 6)]!;
      shell.uniforms.uColorA.value.setHSL(hue, 0.95, 0.55);
      shell.uniforms.uColorB.value.setHSL((hue + 0.45) % 1, 0.9, 0.62);
      shell.uniforms.uSize.value = q.size;
      shell.mesh.position.set(q.x, q.y, q.z);
      shell.age = 0;
      shell.on = true;
      const c = shell.uniforms.uColorA.value;
      flash.r = Math.min(0.5, flash.r + c.r * 0.2);
      flash.g = Math.min(0.5, flash.g + c.g * 0.2);
      flash.b = Math.min(0.5, flash.b + c.b * 0.2);
      this.onBurst(q.size);
    }
    for (const s of this.shells) {
      if (s.on) {
        s.age += dt;
        if (s.age > 3.6) s.on = false;
      }
      s.mesh.visible = s.on;
      s.uniforms.uAge.value = s.age;
      s.uniforms.uScale.value = height;
    }
  }
}

import * as THREE from 'three';
import { AXLE, carDistance, LAMP, meshCar } from '../core/carShape';
import { noise2 } from '../core/noise';
import type { VehicleState } from '../core/vehicle';
import { snowSlab } from './buildings';
import { Mesher, type Surface, type V3 } from './mesher';
import { CAR_LAMPS, patchNight } from './shading';
import { DETAIL, makeBeamTexture, type TownTextures } from './textures';

const col = (hex: number): THREE.Color => new THREE.Color(hex);

/** 車体のどこが窓・モール・継ぎ目かを、ピクセル単位で判定する */
const BODY_GLSL = /* glsl */ `
varying vec3 vO;
varying vec3 vON;
float quadSd(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d) {
  // 反時計回りの凸四角形（角は半径 0.05 で丸める）
  vec2 e0 = b - a, e1 = c - b, e2 = d - c, e3 = a - d;
  vec4 s = vec4(dot(p - a, normalize(vec2(e0.y, -e0.x))), dot(p - b, normalize(vec2(e1.y, -e1.x))),
                dot(p - c, normalize(vec2(e2.y, -e2.x))), dot(p - d, normalize(vec2(e3.y, -e3.x))));
  vec4 r = max(s + 0.05, 0.0);
  float inside = max(max(s.x, s.y), max(s.z, s.w));
  return inside < -0.05 ? inside : length(r) - 0.05;
}
float boxSd(vec2 p, vec2 c, vec2 h, float r) {
  vec2 q = abs(p - c) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float glassSd(vec3 o, vec3 n) {
  float d = 1.0;
  float side = smoothstep(0.45, 0.6, abs(n.z));
  if (side > 0.0) {
    d = min(d, quadSd(o.xy, vec2(-0.27, 0.925), vec2(0.475, 0.925), vec2(0.235, 1.225), vec2(-0.27, 1.27)));
    d = min(d, quadSd(o.xy, vec2(-0.93, 0.955), vec2(-0.345, 0.925), vec2(-0.345, 1.265), vec2(-0.66, 1.215)));
  }
  if (abs(n.z) < 0.62) {
    if (o.x > 0.1) d = min(d, boxSd(vec2(o.z, o.y), vec2(0.0, 1.07), vec2(0.475 - (o.y - 0.9) * 0.24, 0.155), 0.06));
    if (o.x < -0.55) d = min(d, boxSd(vec2(o.z, o.y), vec2(0.0, 1.085), vec2(0.385 - (o.y - 0.95) * 0.22, 0.115), 0.055));
  }
  return d;
}
`;

export interface CarSignals {
  brake: boolean;
  reverse: boolean;
  steer: number;
  night: number;
}

export function carMaterials(env: THREE.Texture): { paint: THREE.Material; glass: THREE.Material; chrome: THREE.Material } {
  return {
    paint: makePaint(env),
    glass: makeCarGlass(env),
    chrome: lampLit(new THREE.MeshStandardMaterial({ color: 0xd6dbe2, metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.5 }), 'chrome', 1.4),
  };
}

export class CarModel {
  readonly root = new THREE.Group();
  /** 傾き・沈み込みを受ける車体 */
  readonly body = new THREE.Group();
  readonly headlight: THREE.SpotLight;
  private wheels: { steer: THREE.Group; spin: THREE.Group; front: boolean }[] = [];
  private tail: THREE.Color;
  private reverse: THREE.MeshBasicMaterial;
  private steering = new THREE.Group();
  private driver = new THREE.Group();
  private skiTip = 0;

  constructor(tex: TownTextures, solid: THREE.MeshStandardMaterial, snow: THREE.Material, env: THREE.Texture, uFront: THREE.DataArrayTexture, shadows: boolean) {
    this.root.add(this.body);
    this.root.rotation.order = 'YZX';
    this.body.rotation.order = 'YZX';

    const mesh = meshCar();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(mesh.normal, 3));
    g.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    g.computeBoundingSphere();
    const { paint, glass: pane, chrome } = carMaterials(env);
    const shell = new THREE.Mesh(g, paint);
    shell.castShadow = true;
    shell.receiveShadow = true;
    this.body.add(shell);
    const glass = new THREE.Mesh(g, pane);
    glass.renderOrder = 5;
    this.body.add(glass);

    const trim = new Mesher();
    const S: Surface = { color: col(0xffffff) };
    buildChrome(trim, S);
    const trimMesh = new THREE.Mesh(trim.build(), chrome);
    trimMesh.castShadow = true;
    this.body.add(trimMesh);

    // 車内・荷物・黒い部品
    const parts = new Mesher();
    const cap = new Mesher();
    this.buildInterior(parts);
    this.buildLuggage(parts, cap);
    // ボンネットと屋根の前寄りに積もった、厚みのある雪
    bodySnow(cap, 0.95, 0.02, 0.27, 0.4, 0.042, 1);
    bodySnow(cap, 0.06, -0.02, 0.19, 0.36, 0.036, 2);
    const partMesh = new THREE.Mesh(parts.build(), solid);
    partMesh.castShadow = true;
    partMesh.receiveShadow = true;
    const capMesh = new THREE.Mesh(cap.build(), snow);
    capMesh.castShadow = true;
    capMesh.receiveShadow = true;
    this.body.add(partMesh, capMesh);
    this.buildDriver(solid);

    // 灯火類
    const lens = new Mesher();
    const tail = new Mesher();
    const back = new Mesher();
    const amber = new Mesher();
    for (const s of [-1, 1]) {
      dome(lens, [LAMP.x + 0.004, LAMP.y, s * LAMP.z], new THREE.Vector3(1, 0, 0), 0.099, 0.045);
      dome(tail, [-1.42, 0.62, s * 0.43], new THREE.Vector3(-1, 0.14, s * 0.42), 0.052, 0.034);
      dome(tail, [-1.425, 0.53, s * 0.435], new THREE.Vector3(-1, 0.0, s * 0.42), 0.04, 0.026);
      dome(back, [-1.42, 0.455, s * 0.43], new THREE.Vector3(-1, -0.05, s * 0.4), 0.03, 0.02);
      dome(amber, [1.37, 0.455, s * 0.45], new THREE.Vector3(1, 0, s * 0.35), 0.035, 0.022);
    }
    const lensMat = lampLens(new THREE.Color(1, 0.88, 0.66), 'head');
    const tailMat = lampLens(new THREE.Color(1.6, 0.05, 0.02), 'tail');
    this.tail = tailMat.uniforms.uColor!.value as THREE.Color;
    this.reverse = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.1, 0.1), fog: false });
    const amberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 0.25, 0.03), fog: false });
    this.body.add(new THREE.Mesh(lens.build(), lensMat), new THREE.Mesh(tail.build(), tailMat), new THREE.Mesh(back.build(), this.reverse), new THREE.Mesh(amber.build(), amberMat));
    this.addPlate(tex, uFront);
    this.addWheels(solid, chrome);
    this.addContactShade();

    this.headlight = new THREE.SpotLight(0xfff0d2, 3600, 110, 0.75, 0.9, 1.75);
    this.headlight.map = makeBeamTexture();
    // 実際の灯具より少し高く置き、雪面の凹凸に影が出る角度にする
    this.headlight.position.set(1.35, 0.98, 0);
    this.headlight.target.position.set(12, 0.22, 0);
    this.headlight.castShadow = shadows;
    this.headlight.shadow.mapSize.set(1024, 1024);
    this.headlight.shadow.camera.near = 0.4;
    this.headlight.shadow.bias = -0.0012;
    this.headlight.shadow.normalBias = 0.03;
    this.body.add(this.headlight, this.headlight.target);
  }

  update(v: VehicleState, signals: CarSignals, dt: number): void {
    this.root.position.set(v.x, v.y, v.z);
    this.root.rotation.set(v.roll, v.yaw, v.pitch);
    this.body.position.y = v.heave - 0.05;
    this.body.rotation.set(-v.bodyRoll, 0, v.bodyPitch);
    for (const w of this.wheels) {
      if (w.front) w.steer.rotation.y = v.steer;
      w.spin.rotation.z = -v.wheelSpin;
    }
    this.steering.rotation.x = -v.steer * 4;
    const glow = signals.brake ? 7.5 : 1.7;
    const c = this.tail;
    c.r += (glow - c.r) * Math.min(1, dt * 22);
    c.g = c.r * 0.035;
    c.b = c.r * 0.014;
    this.reverse.color.setScalar(signals.reverse ? 4 : 0.12);
    // 運転手は曲がる方を見て、荷重で少し揺れる
    this.driver.rotation.y += (v.steer * 1.1 - this.driver.rotation.y) * Math.min(1, dt * 7);
    this.driver.rotation.x = -v.bodyRoll * 1.6;
    this.skiTip = v.heave;
  }

  get bounce(): number {
    return this.skiTip;
  }

  private addWheels(solid: THREE.Material, chrome: THREE.Material): void {
    const rubber: Surface = { color: col(0x17181b), rough: 0.92, snow: 0 };
    const packed: Surface = { color: col(0x9aa5b4), rough: 0.95, snow: 0 };
    const rim: Surface = { color: col(0xe9dfc6), rough: 0.4, snow: 0 };
    const tire = new Mesher();
    const m = new THREE.Matrix4().makeRotationX(Math.PI / 2);
    tire.push(m);
    const R = AXLE.y;
    tire.lathe([[0.155, -0.062], [0.2, -0.07], [0.24, -0.068], [R - 0.008, -0.052], [R, -0.034], [R, 0.034], [R - 0.008, 0.052], [0.24, 0.068], [0.2, 0.07], [0.155, 0.062]], 40, rubber);
    tire.lathe([[0.16, 0.056], [0.15, 0.03], [0.13, 0.022], [0.1, 0.03], [0.001, 0.034]], 28, rim);
    tire.lathe([[0.001, -0.034], [0.15, -0.03], [0.16, -0.056]], 24, rim);
    tire.pop();
    // 溝のブロックと、溝に詰まった雪
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      for (const s of [-1, 1]) {
        tire.push(new THREE.Matrix4().makeRotationZ(a + (s > 0 ? 0.1 : 0)));
        tire.box(0, R - 0.006, s * 0.028, 0.034, 0.013, 0.042, rubber);
        if ((i * 7 + s) % 3 !== 0) tire.box(0.028, R - 0.006, s * 0.028, 0.02, 0.008, 0.04, packed);
        tire.pop();
      }
    }
    const hub = new Mesher();
    hub.push(m);
    hub.lathe([[0.112, 0.028], [0.106, 0.05], [0.07, 0.07], [0.028, 0.078], [0.001, 0.08]], 28, rim);
    hub.pop();
    const tireGeo = tire.build();
    const hubGeo = hub.build();
    for (const front of [true, false]) {
      for (const side of [-1, 1]) {
        const steer = new THREE.Group();
        const spin = new THREE.Group();
        const flip = new THREE.Group();
        if (side < 0) flip.rotation.y = Math.PI;
        const t = new THREE.Mesh(tireGeo, solid);
        t.castShadow = true;
        flip.add(t, new THREE.Mesh(hubGeo, chrome));
        spin.add(flip);
        steer.add(spin);
        steer.position.set(front ? AXLE.front : AXLE.rear, AXLE.y, side * AXLE.track);
        this.root.add(steer);
        this.wheels.push({ steer, spin, front });
      }
    }
  }

  /** 車の真下に落ちる柔らかい暗がり */
  private addContactShade(): void {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.7, 2.1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
        vertexShader: 'varying vec2 vQ; void main() { vQ = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec2 vQ;
          void main() {
            vec2 d = max(abs(vQ) - vec2(0.60, 0.42), 0.0) / vec2(0.40, 0.58);
            gl_FragColor = vec4(0.004, 0.006, 0.012, 0.80 * pow(max(0.0, 1.0 - length(d)), 1.8));
          }`,
      }),
    );
    mesh.position.y = 0.035;
    mesh.renderOrder = 3;
    this.root.add(mesh);
  }

  private buildInterior(m: Mesher): void {
    const dark: Surface = { color: col(0x1b1a1a), rough: 0.9 };
    const seat: Surface = { color: col(0x7c3a26), rough: 0.6 };
    m.box(-0.2, 0.3, 0, 1.75, 0.09, 1.0, dark);
    m.box(0.5, 0.62, 0, 0.16, 0.25, 0.98, { color: col(0xb33a22), rough: 0.4 });
    for (const s of [-0.26, 0.26]) {
      m.box(-0.1, 0.42, s, 0.44, 0.16, 0.42, seat);
      m.at(-0.33, 0.52, s, 0, 0, 0.18);
      m.box(0, 0, 0, 0.11, 0.5, 0.4, seat);
      m.pop();
    }
    m.box(-0.74, 0.5, 0, 0.36, 0.13, 0.9, seat);
    m.box(-0.93, 0.56, 0, 0.1, 0.34, 0.86, seat);
    // 床下・マフラー・泥よけ
    m.box(0, 0.2, 0, 2.3, 0.14, 0.72, dark);
    m.rod([-1.1, 0.23, 0.3], [-1.5, 0.215, 0.3], 0.025, 8, { color: col(0x6d6f73), rough: 0.35 });
    for (const s of [-1, 1]) for (const x of [AXLE.front - 0.37, AXLE.rear - 0.37]) m.box(x, 0.13, s * 0.56, 0.015, 0.2, 0.17, dark);
    // ワイパー
    for (const z of [-0.3, 0.12]) {
      m.rod([0.625, 0.9, z], [0.485, 1.06, z + 0.2], 0.008, 4, dark);
    }
  }

  /** 屋根の荷台：革の旅行かばん、毛布、スキー板 */
  private buildLuggage(m: Mesher, snow: Mesher): void {
    const steel: Surface = { color: col(0x2b2d31), rough: 0.4 };
    const y = 1.405;
    for (const x of [-0.62, -0.2, 0.12]) {
      m.rod([x, y + 0.02, -0.4], [x, y + 0.02, 0.4], 0.012, 6, steel);
      for (const s of [-1, 1]) m.rod([x, y + 0.02, s * 0.4], [x, 1.22, s * 0.475], 0.011, 5, steel);
    }
    for (const s of [-1, 1]) {
      m.rod([-0.68, y + 0.02, s * 0.4], [0.18, y + 0.02, s * 0.4], 0.013, 6, steel);
      m.rod([-0.68, y + 0.1, s * 0.4], [0.18, y + 0.1, s * 0.4], 0.01, 6, steel);
    }
    const leather: Surface = { color: col(0x8a4f26), layer: DETAIL.plaster, rough: 0.5 };
    const strap: Surface = { color: col(0x3a2012), rough: 0.6 };
    roundBox(m, -0.38, y + 0.035, 0.12, 0.5, 0.19, 0.42, 0.035, leather);
    for (const x of [-0.5, -0.26]) roundBox(m, x, y + 0.03, 0.12, 0.035, 0.202, 0.434, 0.012, strap);
    const green: Surface = { color: col(0x3f5d4a), layer: DETAIL.thatch, rough: 0.95 };
    m.push(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0.02, y + 0.12, 0.12));
    m.lathe([[0.001, -0.2], [0.07, -0.2], [0.085, -0.18], [0.085, 0.18], [0.07, 0.2], [0.001, 0.2]], 16, green);
    m.pop();
    // スキー板（進行方向に載せる）
    for (const [z, c] of [[-0.17, 0xc9992c], [-0.27, 0xc9992c]] as const) {
      const board: Surface = { color: col(c), rough: 0.3 };
      m.grid(1, 16, (u, v) => {
        const x = -0.98 + v * 1.62;
        const tip = Math.max(0, v - 0.86) / 0.14;
        return [x, y + 0.045 + tip * tip * 0.075, z + (0.5 - u) * -0.075 * Math.sqrt(1 - tip ** 3 * 0.96)];
      }, board);
      m.grid(1, 16, (u, v) => {
        const x = -0.98 + v * 1.62;
        const tip = Math.max(0, v - 0.86) / 0.14;
        return [x, y + 0.03 + tip * tip * 0.075, z + (u - 0.5) * -0.075 * Math.sqrt(1 - tip ** 3 * 0.96)];
      }, { color: col(0x23211f), rough: 0.4 });
      m.box(-0.2, y + 0.045, z, 0.22, 0.035, 0.06, steel);
    }
    m.rod([-0.85, y + 0.06, -0.345], [0.4, y + 0.06, -0.345], 0.008, 5, steel);
    snowSlab(snow, -0.38, y + 0.222, 0.12, 0.48, 0.4, 0.07, 3);
    snowSlab(snow, 0.02, y + 0.19, 0.12, 0.13, 0.36, 0.045, 5);
  }

  private buildDriver(solid: THREE.Material): void {
    const m = new Mesher();
    const coat: Surface = { color: col(0x2d4a66), rough: 0.9 };
    const skin: Surface = { color: col(0xd9a582), rough: 0.7 };
    const knit: Surface = { color: col(0xc8452c), layer: DETAIL.thatch, rough: 0.95 };
    m.lathe([[0.15, -0.4], [0.175, -0.2], [0.165, -0.06], [0.06, 0.01]], 14, coat, 1.2);
    m.lathe([[0.075, -0.03], [0.09, 0.0], [0.075, 0.04]], 12, { color: col(0xe5d3a8), layer: DETAIL.thatch, rough: 0.95 });
    m.lathe([[0.05, 0.02], [0.082, 0.07], [0.09, 0.12], [0.075, 0.18], [0.001, 0.21]], 14, skin);
    m.lathe([[0.096, 0.125], [0.1, 0.155], [0.085, 0.2], [0.04, 0.23], [0.001, 0.235]], 14, knit);
    m.lathe([[0.001, 0.225], [0.026, 0.245], [0.001, 0.27]], 8, { color: col(0xf0e8d8), rough: 0.95 });
    const mesh = new THREE.Mesh(m.build(), solid);
    this.driver.add(mesh);
    // 日本の道なので右ハンドル
    this.driver.position.set(-0.17, 0.985, 0.26);
    this.body.add(this.driver);
    const arms = new Mesher();
    for (const s of [-1, 1]) arms.rod([-0.13, 0.86, 0.26 + s * 0.17], [0.25, 0.82, 0.26 + s * 0.12], 0.045, 7, coat, 0.032);
    this.body.add(new THREE.Mesh(arms.build(), solid));
    const w = new Mesher();
    const ring: Surface = { color: col(0x26211d), rough: 0.4 };
    for (let i = 0; i < 20; i++) {
      const p = (k: number): V3 => [0, Math.cos((k / 20) * 6.2832) * 0.165, Math.sin((k / 20) * 6.2832) * 0.165];
      w.rod(p(i), p(i + 1), 0.011, 6, ring);
    }
    w.rod([0, 0, -0.16], [0, 0, 0.16], 0.009, 5, ring);
    this.steering.add(new THREE.Mesh(w.build(), solid));
    const tilt = new THREE.Group();
    tilt.rotation.z = 0.42;
    tilt.position.set(0.28, 0.83, 0.26);
    tilt.add(this.steering);
    this.body.add(tilt);
  }

  private addPlate(tex: TownTextures, front: THREE.DataArrayTexture): void {
    const layer = tex.front.sign('12-27', 'plate');
    const g = new THREE.BufferGeometry();
    const p: number[] = [];
    const uv: number[] = [];
    const add = (x: number, y: number, s: number, tilt: number): void => {
      const w = 0.165;
      const h = 0.0825;
      // s=1 が前向き
      const L: V3 = [x - tilt * h, y - h, s * w];
      const R: V3 = [x - tilt * h, y - h, -s * w];
      const RT: V3 = [x + tilt * h, y + h, -s * w];
      const LT: V3 = [x + tilt * h, y + h, s * w];
      p.push(...L, ...R, ...RT, ...L, ...RT, ...LT);
      uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    };
    add(1.5, 0.462, 1, 0);
    add(-1.512, 0.46, -1, 0.1);
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const mat = patchNight(new THREE.MeshStandardMaterial({ roughness: 0.45 }), {
      key: 'plate',
      uniforms: { uFront: { value: front }, uLayer: { value: layer } },
      vertexHead: 'varying vec2 vPUv; varying vec3 vO;',
      vertexBody: 'vPUv = uv; vO = position;',
      head: 'precision highp sampler2DArray; uniform sampler2DArray uFront; uniform float uLayer; varying vec2 vPUv; varying vec3 vO;',
      surface: 'diffuseColor.rgb = texture(uFront, vec3(vPUv, uLayer)).rgb;',
      // 後ろは番号灯で照らされる
      light: 'if (vO.x < 0.0) extra += diffuseColor.rgb * vec3(1.0, 0.86, 0.62) * (0.25 + 0.65 * smoothstep(0.0, 1.0, vPUv.y));',
    });
    const mesh = new THREE.Mesh(g, mat);
    this.body.add(mesh);
  }
}

function dome(m: Mesher, at: V3, axis: THREE.Vector3, r: number, bulge: number): void {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
  m.push(new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(1, 1, 1)));
  m.lathe([[r, 0], [r * 0.94, bulge * 0.35], [r * 0.75, bulge * 0.68], [r * 0.42, bulge * 0.93], [0.001, bulge]], 24, { color: col(0xffffff) });
  m.pop();
}

/** 反射鏡と縦溝（尾灯は同心の溝）が見えるレンズ */
function lampLens(color: THREE.Color, kind: 'head' | 'tail'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color } },
    vertexShader: 'varying vec3 vO; void main() { vO = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: kind === 'head'
      ? /* glsl */ `
        varying vec3 vO;
        uniform vec3 uColor;
        void main() {
          vec2 q = vec2(abs(vO.z) - ${LAMP.z}, vO.y - ${LAMP.y}) / 0.099;
          float r = length(q);
          float w = fwidth(q.x) * 8.0;
          float flute = 0.5 + 0.5 * sin(q.x * 44.0) * smoothstep(3.0, 0.8, w);
          float bowl = 0.35 + 0.65 * smoothstep(1.0, 0.2, r);
          float hot = exp(-r * r * 9.0);
          float rim = smoothstep(1.0, 0.86, r);
          gl_FragColor = vec4(uColor * (hot * 13.0 + bowl * (0.75 + 1.1 * flute)) * mix(0.25, 1.0, rim), 1.0);
        }`
      : /* glsl */ `
        varying vec3 vO;
        uniform vec3 uColor;
        void main() {
          bool big = vO.y > 0.575;
          vec2 q = vec2((abs(vO.z) - (big ? 0.43 : 0.435)) * 1.08, vO.y - (big ? 0.62 : 0.53)) / (big ? 0.052 : 0.04);
          float r = length(q);
          float w = fwidth(r) * 3.0;
          float groove = 0.5 + 0.5 * cos(r * 20.0) * smoothstep(1.2, 0.3, w);
          float hot = exp(-r * r * 5.0);
          gl_FragColor = vec4(uColor * (0.18 + 0.34 * groove + hot * 1.5) + vec3(0.25, 0.07, 0.02) * uColor.r * hot, 1.0);
        }`,
  });
}

/** 車体の曲面に沿って積もった雪。縁は丸く、厚みがある */
function bodySnow(m: Mesher, cx: number, cz: number, rx: number, rz: number, thick: number, seed: number): void {
  const top = (x: number, z: number): number => {
    let y = 1.48;
    for (let i = 0; i < 60; i++) {
      const d = carDistance(x, y, z);
      if (d < 0.0015) break;
      y -= d * 0.8;
    }
    return y;
  };
  m.grid(44, 9, (u, v) => {
    const a = u * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // 角の丸い四角に、溶けて欠けた縁の揺らぎを加える
    const square = 1 / (Math.abs(c) ** 3 + Math.abs(s) ** 3) ** (1 / 3);
    const edge = square * (0.92 + 0.22 * noise2(c * 1.6 + seed * 9, s * 1.6, 21) + 0.09 * noise2(c * 5 + seed, s * 5, 22));
    const r = 1 - v;
    const x = cx + c * r * edge * rx;
    const z = cz - s * r * edge * rz;
    const y = top(x, z) + thick * Math.sqrt(Math.max(0, 1 - r ** 5)) * (1 + 0.25 * noise2(x * 9, z * 9, seed)) - (v === 0 ? 0.006 : 0);
    return [x, y, z];
  }, { color: col(0xffffff) });
}

function ring(m: Mesher, at: V3, axis: THREE.Vector3, r: number, tube: number, s: Surface): void {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
  m.push(new THREE.Matrix4().compose(new THREE.Vector3(...at), q, new THREE.Vector3(1, 1, 1)));
  const prof: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    prof.push([r + Math.cos(a) * tube, Math.sin(a) * tube]);
  }
  m.lathe(prof, 28, s);
  m.pop();
}

function roundBox(m: Mesher, cx: number, y: number, cz: number, w: number, h: number, d: number, r: number, s: Surface): void {
  // 角を丸めた箱：球面の向きへ押し出した格子
  const n = 28;
  m.grid(n, 12, (u, v) => {
    const a = u * Math.PI * 2;
    const t = (v - 0.5) * Math.PI;
    const dir: V3 = [Math.sin(a) * Math.cos(t), Math.sin(t), Math.cos(a) * Math.cos(t)];
    const k = 1 / Math.max(Math.abs(dir[0]), Math.abs(dir[1]), Math.abs(dir[2]));
    const q = dir.map((c) => c * k) as V3;
    const half = [w / 2, h / 2, d / 2] as const;
    const p = q.map((c, i) => c * half[i]!) as V3;
    const inner = p.map((c, i) => Math.max(-half[i]! + r, Math.min(half[i]! - r, c))) as V3;
    const o = [p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]];
    const l = Math.hypot(o[0]!, o[1]!, o[2]!) || 1;
    const f = Math.min(1, r / l);
    return [cx + inner[0] + o[0]! * f, y + h / 2 + inner[1] + o[1]! * f, cz + inner[2] + o[2]! * f];
  }, s);
}

function buildChrome(m: Mesher, S: Surface): void {
  for (const s of [-1, 1]) {
    ring(m, [LAMP.x + 0.008, LAMP.y, s * LAMP.z], new THREE.Vector3(1, 0, 0), 0.107, 0.015, S);
    ring(m, [-1.418, 0.62, s * 0.43], new THREE.Vector3(-1, 0.14, s * 0.42), 0.055, 0.007, S);
    ring(m, [-1.423, 0.53, s * 0.435], new THREE.Vector3(-1, 0, s * 0.42), 0.043, 0.006, S);
    // ドアの取っ手
    m.rod([-0.2, 0.815, s * 0.662], [-0.06, 0.815, s * 0.662], 0.011, 6, S);
    // ドアミラー
    m.rod([0.5, 0.9, s * 0.56], [0.53, 1.0, s * 0.68], 0.009, 5, S);
    m.at(0.53, 1.035, s * 0.7);
    m.push(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    m.lathe([[0.001, -0.022], [0.05, -0.018], [0.062, 0], [0.045, 0.022], [0.001, 0.035]], 16, S);
    m.pop();
    m.pop();
  }
  // 前後のバンパー：車体に沿って回り込む丸棒
  for (const e of [1, -1]) {
    const n = 22;
    const p = (i: number): V3 => {
      const u = (i / n) * 2 - 1;
      const bow = 1 - Math.abs(u) ** 3.2;
      return [e * (1.17 + 0.345 * bow), 0.335, u * 0.63];
    };
    // 1 本の管として滑らかにつなぐ
    m.grid(44, 10, (u, v) => {
      const at = p(u * n);
      const a = p(Math.max(0, u * n - 0.2));
      const b = p(Math.min(n, u * n + 0.2));
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const t = v * Math.PI * 2 * e;
      const out = Math.cos(t) * 0.031;
      return [at[0] + ((b[2] - a[2]) / len) * out, at[1] + Math.sin(t) * 0.036, at[2] - ((b[0] - a[0]) / len) * out];
    }, S);
    for (const s of [-1, 1]) {
      m.rod([e * 1.515, 0.29, s * 0.27], [e * 1.515, 0.43, s * 0.27], 0.021, 8, S);
      m.at(e * 1.515, 0.43, s * 0.27);
      m.lathe([[0.021, 0], [0.015, 0.014], [0.001, 0.02]], 8, S);
      m.pop();
    }
  }
  // 番号灯の庇と、鼻先の飾り
  m.box(-1.5, 0.565, 0, 0.05, 0.026, 0.2, S);
  for (const s of [-1, 1]) m.rod([1.427, 0.585, s * 0.03], [1.405, 0.6, s * 0.2], 0.008, 6, S);
  ring(m, [1.432, 0.58, 0], new THREE.Vector3(1, 0.25, 0), 0.034, 0.008, S);
}

/** 近くの灯りが金属や塗装に描くハイライト */
function lampLit<T extends THREE.MeshStandardMaterial>(material: T, key: string, gain: number, extra: { head?: string; vertexHead?: string; vertexBody?: string; surface?: string; light?: string; uniforms?: Record<string, THREE.IUniform> } = {}): T {
  return patchNight(material, {
    key,
    uniforms: extra.uniforms,
    vertexHead: extra.vertexHead,
    vertexBody: extra.vertexBody,
    head: `uniform vec4 uCarLamps[${CAR_LAMPS}];\nuniform vec3 uCarLampColors[${CAR_LAMPS}];\n${extra.head ?? ''}`,
    surface: extra.surface,
    light: /* glsl */ `
      {
        vec3 r = reflect(-wV, wN);
        float rough = max(roughnessFactor, 0.12);
        float power = 2.0 / (rough * rough * rough * rough) * 0.5;
        float fr = metalnessFactor > 0.5 ? 0.9 : 0.09 + 0.91 * pow(1.0 - max(0.0, dot(wV, wN)), 5.0);
        for (int i = 0; i < ${CAR_LAMPS}; i++) {
          vec3 d = normalize(uCarLamps[i].xyz - vWPos);
          float c = max(0.0, dot(r, d));
          extra += uCarLampColors[i] * min(uCarLamps[i].w, 1.2) * (pow(c, min(power, 900.0)) * 9.0 + pow(c, 28.0) * 0.5) * fr * ${gain.toFixed(2)};
        }
        // 通りの両側に並ぶ窓明かりの映り込み。走ると車体の上を流れていく
        float near = lum(townLight(vWPos, vec3(0.0, 1.0, 0.0)));
        if (near > 0.02 && abs(r.z) > 0.12) {
          vec3 q = r * (8.5 / abs(r.z));
          vec2 cell = vec2((vWPos.x + q.x) / 1.75, (q.y + 0.4) / 2.7);
          vec2 f = abs(fract(cell) - 0.5);
          float blur = 0.05 + rough * 0.25;
          float win = smoothstep(0.42 + blur, 0.42 - blur, f.x) * smoothstep(0.32 + blur, 0.32 - blur, f.y) * step(0.0, cell.y) * step(cell.y, 3.0);
          win *= 0.45 + 0.55 * fract(sin(dot(floor(cell), vec2(12.9, 78.2))) * 43758.5);
          extra += vec3(1.0, 0.56, 0.22) * win * min(near * 1.4, 1.0) * smoothstep(0.12, 0.3, abs(r.z)) * fr * 2.4 * ${gain.toFixed(2)};
        }
        // 足元の雪からの照り返し
        extra += townLight(vWPos, vec3(0.0, 1.0, 0.0)) * max(0.0, -r.y + 0.12) * fr * 0.5 * ${gain.toFixed(2)};
      }
      ${extra.light ?? ''}`,
  });
}

function makePaint(env: THREE.Texture): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, envMap: env, envMapIntensity: 0.9, side: THREE.DoubleSide });
  return lampLit(mat, 'paint', 1, {
    vertexHead: 'varying vec3 vO; varying vec3 vON;',
    vertexBody: 'vO = position; vON = normal;',
    head: BODY_GLSL,
    surface: /* glsl */ `
      vec3 on = normalize(vON);
      float gd = glassSd(vO, on);
      if (gd < 0.0) discard;
      float px = max(fwidth(vO.x) + fwidth(vO.y) + fwidth(vO.z), 0.0008) * 0.6;
      vec3 red = vec3(0.43, 0.017, 0.011);
      vec3 ivory = vec3(0.80, 0.70, 0.50);
      // 肩の線を境に 2 色
      float belt = 0.872 + 0.012 * vO.x;
      float up = smoothstep(-px, px, vO.y - belt);
      if (vO.x > 0.60 || vO.x < -1.08) up *= smoothstep(-px, px, abs(vO.x + 0.24) < 0.92 ? 1.0 : -1.0);
      diffuseColor.rgb = mix(red, ivory, up);
      // モール
      float beltLine = abs(vO.y - belt + 0.004) - 0.0075;
      float chromeMask = (1.0 - smoothstep(-px, px, beltLine)) * step(0.4, abs(on.z)) * step(-1.18, vO.x) * step(vO.x, 1.2);
      // 窓のゴムと縁
      float rubber = 1.0 - smoothstep(0.017 - px, 0.017 + px, gd);
      float edge = smoothstep(0.017 - px, 0.017 + px, gd) * (1.0 - smoothstep(0.025 - px, 0.025 + px, gd));
      // 継ぎ目（ドア・前後のふた）
      float gap = 1.0;
      if (abs(on.z) > 0.35) {
        float door = boxSd(vO.xy, vec2(0.13, 0.80), vec2(0.445, 0.485), 0.09);
        gap = min(gap, abs(door));
      }
      if (vO.x > 0.62 && on.y > -0.1) gap = min(gap, abs(boxSd(vec2(vO.z, vO.x), vec2(0.0, 0.98), vec2(0.40, 0.33), 0.12)) + step(1.3, vO.x));
      if (vO.x < -1.02) gap = min(gap, abs(boxSd(vec2(vO.z, vO.y), vec2(0.0, 0.67), vec2(0.36, 0.165), 0.07)));
      float seam = 1.0 - smoothstep(0.0032, 0.0032 + px * 1.5, gap);
      // エンジンふたの通気口
      float louver = 0.0;
      if (vO.x < -1.05) {
        float row = abs(fract((vO.y - 0.70) / 0.022) - 0.5) * 0.022;
        louver = (1.0 - smoothstep(0.003, 0.003 + px, row)) * step(0.70, vO.y) * step(vO.y, 0.81) * step(abs(abs(vO.z) - 0.17), 0.105);
      }
      vec3 black = vec3(0.012);
      diffuseColor.rgb = mix(diffuseColor.rgb, black, max(rubber, max(seam * 0.92, louver)));
      float bright = max(chromeMask, edge);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75), bright);
      metalnessFactor = bright;
      roughnessFactor = mix(mix(0.42, 0.85, max(rubber, seam)), 0.2, bright);
      // 走っているうちに付いた雪と凍った泥はね
      vec2 skin = abs(on.x) > 0.6 ? vO.zy : (abs(on.y) > 0.7 ? vO.xz : vO.xy);
      float dirt = texture2D(uNoise, skin * 0.9 + 0.3).r * 0.6 + texture2D(uNoise, skin * 2.3).g * 0.4;
      float low = smoothstep(0.46, 0.22, vO.y + (dirt - 0.5) * 0.30);
      float rear = smoothstep(-1.2, -1.45, vO.x) * smoothstep(0.75, 0.35, vO.y + (dirt - 0.5) * 0.5) * 0.45;
      float dust = max(low * 0.6, rear) * smoothstep(0.30, 0.85, dirt + 0.18);
      float top = smoothstep(0.80, 0.97, on.y) * smoothstep(0.42, 0.66, texture2D(uNoise, vO.xz * 0.9 + 0.2).r + texture2D(uNoise, vO.xz * 3.1).g * 0.2 - 0.05) * step(0.6, vO.y) * 0.28;
      float cover = max(dust, top);
      vec3 grime = mix(vec3(0.17, 0.165, 0.165), vec3(0.42, 0.44, 0.48), smoothstep(0.55, 0.8, dirt));
      diffuseColor.rgb = mix(diffuseColor.rgb, grime, dust * (1.0 - top));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.78, 0.87), top);
      roughnessFactor = mix(roughnessFactor, 0.95, cover);
      // 車内側と車輪の奥は暗く
      float hollow = gl_FrontFacing ? 0.0 : 1.0;
      float insideCabin = step(0.62, vO.y) * step(dot(on, vec3(vO.x + 0.2, vO.y - 0.95, vO.z * 1.3)), 0.0) * step(-1.02, vO.x) * step(vO.x, 0.62);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.11), insideCabin);
      float well = step(length(vec2(abs(vO.x - 0.01) - 0.92, vO.y - 0.27)), 0.333);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.010), max(hollow, well));
      moonShade = 1.0 - 0.8 * max(insideCabin, well);`,
    light: /* glsl */ `
      // 計器の淡い明かりが車内に回る
      extra += diffuseColor.rgb * vec3(1.0, 0.62, 0.30) * insideCabin * 0.22;
      extra *= 1.0 - max(max(rubber, cover) * 0.85, well);
      clearcoatSpecularIndirect *= (1.0 - max(cover, max(insideCabin, well)));
      clearcoatSpecularDirect *= (1.0 - max(cover, max(insideCabin, well)));`,
  });
}

function makeCarGlass(env: THREE.Texture): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0x0a1014, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.32, envMap: env, envMapIntensity: 1.6, depthWrite: false });
  return lampLit(mat, 'carglass', 1.6, {
    vertexHead: 'varying vec3 vO; varying vec3 vON;',
    vertexBody: 'vO = position; vON = normal;',
    head: BODY_GLSL,
    surface: /* glsl */ `
      vec3 on = normalize(vON);
      float gd = glassSd(vO, on);
      if (gd > 0.002 || dot(on, vec3(vO.x + 0.2, vO.y - 0.95, vO.z * 1.3)) < 0.0) discard;
      // 縁から広がる霜。ワイパーが拭く範囲は透明
      vec2 skin = abs(on.x) > abs(on.z) ? vO.zy : vO.xy;
      float n = texture2D(uNoise, skin * 1.3).g * 0.65 + texture2D(uNoise, skin * 4.0).g * 0.35;
      float frost = smoothstep(-0.055, 0.0, gd + (n - 0.5) * 0.06) * 0.85;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.70, 0.78, 0.88), frost);
      diffuseColor.a = mix(0.30, 0.82, frost);
      roughnessFactor = mix(0.05, 0.9, frost);`,
    light: 'diffuseColor.a = clamp(diffuseColor.a + 0.55 * pow(1.0 - max(0.0, dot(wV, wN)), 4.0) + lum(extra) * 0.5, 0.0, 1.0);',
  });
}

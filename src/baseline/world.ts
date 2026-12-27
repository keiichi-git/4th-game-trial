import * as THREE from 'three';
import { createRng } from './core/math';
import { BLOCK, ROAD_END, ROAD_LINES, ROAD_WIDTH, type Town } from './core/town';

export const FOG_COLOR = 0x1d2b52;

/** 同じ形をまとめて描くための入れ物（描画回数を減らす） */
class Batch {
  private readonly matrices: THREE.Matrix4[] = [];
  private readonly colors: THREE.Color[] = [];

  constructor(
    private readonly geometry: THREE.BufferGeometry,
    private readonly material: THREE.Material,
    private readonly shadow = true,
  ) {}

  add(m: THREE.Matrix4, color?: THREE.ColorRepresentation): void {
    this.matrices.push(m);
    if (color !== undefined) this.colors.push(new THREE.Color(color));
  }

  build(scene: THREE.Object3D): void {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.matrices.length);
    this.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    this.colors.forEach((c, i) => mesh.setColorAt(i, c));
    mesh.castShadow = this.shadow;
    mesh.receiveShadow = this.shadow;
    mesh.computeBoundingSphere();
    scene.add(mesh);
  }
}

const place = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
    new THREE.Vector3(sx, sy, sz),
  );

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const glowTexture = () =>
  canvasTexture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });

/** 切妻屋根（幅 1・高さ 1・奥行 1、棟は z 方向） */
function gableGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1),
  ]);
  return new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function addSky(scene: THREE.Scene, moonDir: THREE.Vector3): THREE.Group {
  const sky = new THREE.Group();
  const geo = new THREE.SphereGeometry(600, 32, 24);
  const pos = geo.attributes.position!;
  const colors: number[] = [];
  const low = new THREE.Color(0x33467c);
  const high = new THREE.Color(0x070c20);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.pow(THREE.MathUtils.clamp(pos.getY(i) / 420, 0, 1), 0.6);
    colors.push(...low.clone().lerp(high, t).toArray());
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  sky.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false,
  })));

  const rng = createRng(5);
  const stars: number[] = [];
  for (let i = 0; i < 900; i++) {
    const a = rng() * Math.PI * 2;
    const y = 0.12 + rng() * 0.88;
    const r = Math.sqrt(1 - y * y);
    stars.push(Math.cos(a) * r * 560, y * 560, Math.sin(a) * r * 560);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3));
  sky.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
    color: 0xdfe8ff, size: 1.8, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85,
  })));

  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(24, 40),
    new THREE.MeshBasicMaterial({ color: 0xfff6dd, fog: false }),
  );
  moon.position.copy(moonDir).multiplyScalar(540);
  moon.lookAt(0, 0, 0);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color: 0x9db4ff, fog: false, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.position.copy(moonDir).multiplyScalar(530);
  halo.scale.setScalar(190);
  sky.add(moon, halo);
  scene.add(sky);
  return sky;
}

/** 町を囲む雪山。輪の形の地形を盛り上げる */
function addMountains(scene: THREE.Scene): void {
  const seg = 96;
  const rings = 8;
  const rng = createRng(77);
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const base = new THREE.Color(FOG_COLOR);
  const rock = new THREE.Color(0x36456f);
  const snow = new THREE.Color(0xc3d2f2);
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ridge = 0.55 + 0.25 * Math.sin(a * 5 + 1) + 0.2 * Math.sin(a * 11 + 2) + 0.15 * Math.sin(a * 23);
      const h = Math.sin(Math.min(t * 1.25, 1) * Math.PI / 2) ** 1.5 * (45 + 85 * ridge)
        + (j > 0 ? (rng() - 0.5) * 30 * t : 0);
      const r = 165 + t * 230;
      pos.push(Math.cos(a) * r, j === 0 ? -1 : Math.max(0, h), Math.sin(a) * r);
      const c = base.clone().lerp(rock, Math.min(1, h / 25)).lerp(snow, THREE.MathUtils.smoothstep(h + (rng() - 0.5) * 24, 28, 75));
      col.push(...c.toArray());
      if (j < rings) {
        const n = (i + 1) % seg;
        const [p, q, u, v] = [j * seg + i, j * seg + n, (j + 1) * seg + i, (j + 1) * seg + n];
        index.push(p, u, q, q, u, v);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
    vertexColors: true, flatShading: true, fog: false, side: THREE.DoubleSide,
  })));
}

function addGround(scene: THREE.Scene): void {
  const rng = createRng(11);
  const snowTex = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#e6edfa';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(176,194,226,0.28)';
      c.fillRect(rng() * 256, rng() * 256, 1 + rng() * 3, 1 + rng() * 2);
    }
  });
  snowTex.wrapS = snowTex.wrapT = THREE.RepeatWrapping;
  snowTex.repeat.set(50, 50);
  snowTex.anisotropy = 4;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: snowTex, roughness: 0.95 }),
  );
  ground.receiveShadow = true;
  scene.add(ground);

  // 道路：雪が踏み固められ、わだちが見えるアスファルト
  const roadTex = canvasTexture(256, 256, (c) => {
    c.fillStyle = '#6b7690';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2600; i++) {
      const x = rng() * 256;
      const edge = Math.abs(x - 128) / 128;
      c.fillStyle = rng() < 0.25 + edge * 0.6 ? 'rgba(222,231,248,0.3)' : 'rgba(58,66,86,0.3)';
      c.fillRect(x, rng() * 256, 2 + rng() * 5, 2 + rng() * 12);
    }
    c.fillStyle = 'rgba(48,55,74,0.45)';
    for (const x of [44, 82, 158, 196]) c.fillRect(x, 0, 14, 256);
  });
  roadTex.wrapT = THREE.RepeatWrapping;
  roadTex.anisotropy = 8;
  const length = ROAD_END * 2;
  roadTex.repeat.set(1, length / 12);
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.75 });
  const roadGeo = new THREE.PlaneGeometry(ROAD_WIDTH, length).rotateX(-Math.PI / 2);
  for (const line of ROAD_LINES) {
    const ns = new THREE.Mesh(roadGeo, roadMat);
    ns.position.set(line, 0.03, 0);
    const ew = new THREE.Mesh(roadGeo, roadMat);
    ew.rotation.y = Math.PI / 2;
    ew.position.set(0, 0.05, line);
    ns.receiveShadow = ew.receiveShadow = true;
    scene.add(ns, ew);
  }

  // 除雪で道端に寄せられた雪
  const bank = new Batch(
    new THREE.SphereGeometry(1, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0xe3ebfa, roughness: 1, flatShading: true }),
  );
  const run = BLOCK - ROAD_WIDTH - 4;
  for (const line of ROAD_LINES) {
    for (let k = 0; k < ROAD_LINES.length - 1; k++) {
      const c = ROAD_LINES[k]! + BLOCK / 2;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const along = c - run / 2 + ((i + 0.5) / 6) * run;
          const off = line + side * (ROAD_WIDTH / 2 + 0.45);
          const h = 0.28 + rng() * 0.3;
          bank.add(place(off, 0, along, 0.65, h, 3.1));
          bank.add(place(along, 0, off, 3.1, h, 0.65));
        }
      }
    }
  }
  bank.build(scene);
}

function addHouses(scene: THREE.Scene, town: Town): void {
  const std = (color: number, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness });
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const gable = gableGeometry();
  const walls = new Batch(unit, std(0xffffff));
  const attic = new Batch(gable, std(0xffffff));
  const snow = new Batch(gable, std(0xf0f5ff, 1));
  const trim = new Batch(unit, std(0x4a3326));
  const chimney = new Batch(unit, std(0x7a4638));
  const cap = new Batch(unit, std(0xf0f5ff, 1));
  const lit = new Batch(unit, new THREE.MeshBasicMaterial({ color: 0xffc46b }), false);
  const unlit = new Batch(unit, std(0x1b2740, 0.3), false);
  const palette = [0x9a4b3c, 0xb98a54, 0x5d7688, 0xc9b99a, 0x7d5a44, 0x66806a];
  const rng = createRng(31);

  for (const h of town.houses) {
    const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2][h.facing]!;
    const sideways = h.facing % 2 === 1;
    const w = sideways ? h.d : h.w;
    const d = sideways ? h.w : h.d;
    const roofH = w * 0.42;
    const color = palette[h.color]!;
    const base = place(h.x, 0, h.z, 1, 1, 1, ry);
    // 家の正面を +z としたローカル座標で部品を置く
    const at = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
      base.clone().multiply(place(x, y, z, sx, sy, sz));

    walls.add(at(0, h.h / 2, 0, w, h.h, d), color);
    attic.add(at(0, h.h, 0, w, roofH, d), color);
    // 壁と三角の妻壁を見せるため、雪屋根は少し浮かせて前後左右へ張り出す
    snow.add(at(0, h.h + 0.02, 0, w + 1.3, roofH + 0.62, d - 0.25));
    trim.add(at(0, h.h, d / 2 + 0.03, w, 0.2, 0.1));
    trim.add(at(0, 1.05, d / 2 + 0.05, 1.15, 2.1, 0.12));
    chimney.add(at(w * 0.24, h.h + roofH * 0.8, -d * 0.2, 0.8, roofH * 0.9, 0.8));
    cap.add(at(w * 0.24, h.h + roofH * 1.25 + 0.1, -d * 0.2, 0.95, 0.24, 0.95));

    const window = (x: number, y: number, z: number, side: boolean, on: boolean) => {
      trim.add(side ? at(x, y, z, 0.1, 1.35, 1.35) : at(x, y, z, 1.35, 1.35, 0.1));
      const s = Math.sign(side ? x : z) * 0.06;
      for (const p of [-0.29, 0.29]) {
        for (const q of [-0.29, 0.29]) {
          (on ? lit : unlit).add(side
            ? at(x + s, y + q, z + p, 0.08, 0.5, 0.5)
            : at(x + p, y + q, z + s, 0.5, 0.5, 0.08));
        }
      }
    };
    for (let y = 1.9; y < h.h; y += 2.4) {
      for (const sx of [-1, 1]) {
        window(sx * w * 0.3, y, d / 2 + 0.02, false, rng() < 0.75);
        window(sx * w * 0.3, y, -d / 2 - 0.02, false, rng() < 0.5);
        for (const z of [-d * 0.22, d * 0.22]) window(sx * (w / 2 + 0.02), y, z, true, rng() < 0.6);
      }
    }
  }
  for (const b of [walls, attic, snow, trim, chimney, cap, lit, unlit]) b.build(scene);
}

function addTrees(scene: THREE.Scene, town: Town): void {
  const trunk = new Batch(
    new THREE.CylinderGeometry(0.22, 0.32, 1.6, 7).translate(0, 0.8, 0),
    new THREE.MeshStandardMaterial({ color: 0x4b3527, roughness: 1 }),
  );
  const leaf = new Batch(
    new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x23483f, roughness: 1, flatShading: true }),
  );
  const snow = new Batch(
    new THREE.ConeGeometry(1, 1, 9).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0xe8f0ff, roughness: 1, flatShading: true }),
  );
  const add = (x: number, z: number, s: number, rot: number) => {
    trunk.add(place(x, 0, z, s, s, s, rot));
    for (const [y, r, h] of [[1.1, 1.75, 2.4], [2.4, 1.35, 2.1], [3.6, 0.95, 1.9]] as const) {
      leaf.add(place(x, y * s, z, r * s, h * s, r * s, rot));
      // 円錐の上側だけを雪で覆う
      snow.add(place(x, (y + h * 0.42) * s, z, r * 0.64 * s, h * 0.62 * s, r * 0.64 * s, rot));
    }
  };
  town.trees.forEach((t, i) => add(t.x, t.z, t.scale, i * 1.7));
  add(23, 23, 3, 0.4); // 広場の大きなツリー
  for (const b of [trunk, leaf, snow]) b.build(scene);

  // 広場のツリーの電飾
  const bulbs = new Batch(new THREE.SphereGeometry(0.17, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), false);
  const colors = [0xffc04d, 0xff5a4a, 0x66d9ff, 0x8dff9a];
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const y = 3.6 + t * 12;
    const r = 5.1 * (1 - t) + 0.3;
    const a = t * Math.PI * 12;
    bulbs.add(place(23 + Math.cos(a) * r, y, 23 + Math.sin(a) * r), colors[i % 4]!);
  }
  bulbs.build(scene);
  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), new THREE.MeshBasicMaterial({ color: 0xffe08a }));
  star.position.set(23, 17.2, 23);
  const light = new THREE.PointLight(0xffc27a, 160, 34, 1.7);
  light.position.set(23, 6, 14);
  scene.add(star, light);
}

const LAMP_HEIGHT = 4.6;
const LAMP_LIGHTS = 5;
const LAMP_RANGE = 46;

/** 街灯。実際の光源は車に近い数本だけに使い回す */
class Lamps {
  private readonly heads: THREE.Vector3[];
  private readonly lights: THREE.PointLight[] = [];

  constructor(scene: THREE.Scene, town: Town, glow: THREE.Texture) {
    const metal = new THREE.MeshStandardMaterial({ color: 0x2c3345, roughness: 0.6, metalness: 0.4 });
    const pole = new Batch(new THREE.CylinderGeometry(0.08, 0.13, LAMP_HEIGHT, 8).translate(0, LAMP_HEIGHT / 2, 0), metal);
    const arm = new Batch(new THREE.BoxGeometry(1, 1, 1), metal);
    const bulb = new Batch(new THREE.SphereGeometry(0.24, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffdf9e }), false);
    const pool = new Batch(
      new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        map: glow, color: 0xffb055, transparent: true, opacity: 0.26,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
      false,
    );
    this.heads = town.lamps.map((l) => {
      const x = l.x + l.dirX * 1.3;
      const z = l.z + l.dirZ * 1.3;
      pole.add(place(l.x, 0, l.z));
      arm.add(place(l.x + l.dirX * 0.65, LAMP_HEIGHT, l.z + l.dirZ * 0.65, l.dirX ? 1.4 : 0.09, 0.09, l.dirZ ? 1.4 : 0.09));
      bulb.add(place(x, LAMP_HEIGHT - 0.22, z));
      pool.add(place(x, 0.08, z));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color: 0xffb765, transparent: true, opacity: 0.6,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      halo.position.set(x, LAMP_HEIGHT - 0.22, z);
      halo.scale.setScalar(3.2);
      scene.add(halo);
      return new THREE.Vector3(x, LAMP_HEIGHT - 0.4, z);
    });
    for (const b of [pole, arm, bulb, pool]) b.build(scene);
    for (let i = 0; i < LAMP_LIGHTS; i++) {
      const p = new THREE.PointLight(0xffb866, 0, 20, 1.6);
      this.lights.push(p);
      scene.add(p);
    }
  }

  update(x: number, z: number): void {
    const near = this.heads
      .map((head) => ({ head, d: Math.hypot(head.x - x, head.z - z) }))
      .sort((a, b) => a.d - b.d);
    // 切り替わりが目立たないよう、次に選ばれる街灯の距離で光がゼロになるようにする
    const cutoff = Math.min(LAMP_RANGE, near[LAMP_LIGHTS]?.d ?? LAMP_RANGE);
    this.lights.forEach((light, i) => {
      const n = near[i]!;
      light.position.copy(n.head);
      light.intensity = 60 * THREE.MathUtils.clamp((cutoff - n.d) / 10, 0, 1);
    });
  }
}

/** 集める雪の結晶 */
class Crystals {
  private readonly groups: THREE.Group[];
  private time = 0;

  constructor(scene: THREE.Scene, town: Town, glow: THREE.Texture) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xb8f6ff });
    const bar = new THREE.BoxGeometry(0.13, 1.9, 0.13);
    const twig = new THREE.BoxGeometry(0.1, 0.5, 0.1);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x59d8ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const beamGeo = new THREE.CylinderGeometry(0.35, 0.35, 16, 12, 1, true).translate(0, 7, 0);
    this.groups = town.crystals.map((c) => {
      const g = new THREE.Group();
      const flake = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const arm = new THREE.Group();
        arm.rotation.z = (i * Math.PI) / 3;
        arm.add(new THREE.Mesh(bar, mat));
        for (const y of [-0.62, 0.62]) {
          for (const s of [-1, 1]) {
            const t = new THREE.Mesh(twig, mat);
            t.position.set(s * 0.16, y, 0);
            t.rotation.z = -s * Math.sign(y) * 0.8;
            arm.add(t);
          }
        }
        flake.add(arm);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color: 0x5fd4ff, transparent: true, opacity: 0.6,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      halo.scale.setScalar(4.5);
      g.add(flake, halo, new THREE.Mesh(beamGeo, beamMat));
      g.position.set(c.x, 1.5, c.z);
      scene.add(g);
      return g;
    });
  }

  update(collected: readonly boolean[], dt: number): void {
    this.time += dt;
    this.groups.forEach((g, i) => {
      g.visible = !collected[i];
      g.children[0]!.rotation.y = this.time * 1.6 + i;
      g.position.y = 1.5 + Math.sin(this.time * 2 + i) * 0.15;
    });
  }
}

const SHADOW_SIZE = 42;

export class World {
  private readonly lamps: Lamps;
  private readonly crystals: Crystals;
  private readonly sky: THREE.Group;
  private readonly moonDir = new THREE.Vector3(-0.42, 0.5, 0.76).normalize();
  private readonly moonLight = new THREE.DirectionalLight(0xa9c0ff, 1.5);

  constructor(scene: THREE.Scene, town: Town) {
    scene.fog = new THREE.Fog(FOG_COLOR, 45, 210);
    scene.add(new THREE.HemisphereLight(0x6f8bd0, 0x2c3658, 1.25));
    const { shadow } = this.moonLight;
    this.moonLight.castShadow = true;
    shadow.mapSize.set(2048, 2048);
    shadow.camera.left = shadow.camera.bottom = -SHADOW_SIZE;
    shadow.camera.right = shadow.camera.top = SHADOW_SIZE;
    shadow.camera.far = 180;
    shadow.normalBias = 0.06;
    scene.add(this.moonLight, this.moonLight.target);

    const glow = glowTexture();
    this.sky = addSky(scene, this.moonDir);
    addMountains(scene);
    addGround(scene);
    addHouses(scene, town);
    addTrees(scene, town);
    this.lamps = new Lamps(scene, town, glow);
    this.crystals = new Crystals(scene, town, glow);
  }

  update(x: number, z: number, camera: THREE.Vector3, collected: readonly boolean[], dt: number): void {
    // 影の範囲を車に追従させる。1 マス単位で動かして影のちらつきを抑える
    const sx = Math.round(x / 2) * 2;
    const sz = Math.round(z / 2) * 2;
    this.moonLight.target.position.set(sx, 0, sz);
    this.moonLight.position.copy(this.moonDir).multiplyScalar(90).add(this.moonLight.target.position);
    this.sky.position.copy(camera);
    this.lamps.update(x, z);
    this.crystals.update(collected, dt);
  }
}

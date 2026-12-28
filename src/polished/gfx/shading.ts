import * as THREE from 'three';
import { lampHeadHeight, type Lightmap } from '../core/lightmap';
import { hash2 } from '../core/noise';
import type { Lamp } from '../core/town';
import { WORLD_HALF, type HeightGrid } from '../core/world';

/**
 * 全素材で共有する夜の光。
 * - 光の地図（lightmap.ts）から灯りの色・明るさ・おおよその向きを読む
 * - 高さで薄くなる霧と、灯りのまわりのにじみ
 * - ともしたかまくらの灯り、花火の照り返し
 */

export const LANTERN_SLOTS = 3;
export const CAR_LAMPS = 6;
/** 濡れた路面と川に映る灯りの数 */
export const MIRROR_LAMPS = 14;
export const MOON_DIR = new THREE.Vector3(0.93, 0.35, 0.11).normalize();
export const MOON_COLOR = new THREE.Color(0.5, 0.68, 1);

export interface NightUniforms {
  [name: string]: THREE.IUniform;
  uLightmap: THREE.IUniform<THREE.Texture | null>;
  uGround: THREE.IUniform<THREE.Texture | null>;
  uNoise: THREE.IUniform<THREE.Texture | null>;
  uTime: THREE.IUniform<number>;
  uFlash: THREE.IUniform<THREE.Color>;
  uLanterns: THREE.IUniform<THREE.Vector4[]>;
  uMoonDir: THREE.IUniform<THREE.Vector3>;
  uCarLamps: THREE.IUniform<THREE.Vector4[]>;
  uCarLampColors: THREE.IUniform<THREE.Vector3[]>;
  uMirror: THREE.IUniform<THREE.Vector4[]>;
  uMirrorColors: THREE.IUniform<THREE.Vector3[]>;
}

export const night: NightUniforms = {
  uLightmap: { value: null },
  uGround: { value: null },
  uNoise: { value: null },
  uTime: { value: 0 },
  uFlash: { value: new THREE.Color(0, 0, 0) },
  uLanterns: { value: Array.from({ length: LANTERN_SLOTS }, () => new THREE.Vector4()) },
  uMoonDir: { value: MOON_DIR },
  uCarLamps: { value: Array.from({ length: CAR_LAMPS }, () => new THREE.Vector4()) },
  uCarLampColors: { value: Array.from({ length: CAR_LAMPS }, () => new THREE.Vector3()) },
  uMirror: { value: Array.from({ length: MIRROR_LAMPS }, () => new THREE.Vector4()) },
  uMirrorColors: { value: Array.from({ length: MIRROR_LAMPS }, () => new THREE.Vector3()) },
};

export function initNight(map: Lightmap, heights: HeightGrid): void {
  const half = new Uint16Array(map.data.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(map.data[i]!);
  const light = new THREE.DataTexture(half, map.size, map.size, THREE.RGBAFormat, THREE.HalfFloatType);
  light.minFilter = THREE.LinearMipmapLinearFilter;
  light.magFilter = THREE.LinearFilter;
  light.generateMipmaps = true;
  light.needsUpdate = true;
  night.uLightmap.value = light;

  const n = heights.size;
  const ground = new Uint16Array(n * n);
  for (let i = 0; i < n * n; i++) ground[i] = THREE.DataUtils.toHalfFloat(Math.max(-0.3, heights.data[i]!));
  const groundTex = new THREE.DataTexture(ground, n, n, THREE.RedFormat, THREE.HalfFloatType);
  groundTex.minFilter = groundTex.magFilter = THREE.LinearFilter;
  groundTex.needsUpdate = true;
  night.uGround.value = groundTex;
  night.uNoise.value = makeNoiseTexture();
}

/** 継ぎ目のない雑音。R=ゆるやか G=細かい BA=R の傾き（法線用） */
function makeNoiseTexture(): THREE.DataTexture {
  const n = 256;
  const wrapNoise = (x: number, y: number, period: number, seed: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const h = (a: number, b: number): number => hash2(((a % period) + period) % period, ((b % period) + period) % period, seed);
    const a = h(ix, iy);
    const b = h(ix + 1, iy);
    const c = h(ix, iy + 1);
    const d = h(ix + 1, iy + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const height = new Float32Array(n * n);
  const fine = new Float32Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let a = 0;
      let b = 0;
      let amp = 0.5;
      for (let o = 0; o < 4; o++) {
        const p = 8 << o;
        a += amp * wrapNoise((i / n) * p, (j / n) * p, p, o + 1);
        b += amp * wrapNoise((i / n) * p * 4, (j / n) * p * 4, p * 4, o + 21);
        amp *= 0.5;
      }
      height[j * n + i] = a / 0.9375;
      fine[j * n + i] = b / 0.9375;
    }
  }
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const o = j * n + i;
      const dx = height[j * n + ((i + 1) % n)]! - height[j * n + ((i + n - 1) % n)]!;
      const dy = height[((j + 1) % n) * n + i]! - height[((j + n - 1) % n) * n + i]!;
      data[o * 4] = height[o]! * 255;
      data[o * 4 + 1] = fine[o]! * 255;
      data[o * 4 + 2] = Math.min(255, Math.max(0, 128 + dx * 900));
      data[o * 4 + 3] = Math.min(255, Math.max(0, 128 + dy * 900));
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** GLSL：どのシェーダーからも使う関数群 */
export const NIGHT_GLSL = /* glsl */ `
uniform sampler2D uLightmap;
uniform sampler2D uGround;
uniform sampler2D uNoise;
uniform float uTime;
uniform vec3 uFlash;
uniform vec4 uLanterns[${LANTERN_SLOTS}];
uniform vec3 uMoonDir;
uniform vec4 uMirror[${MIRROR_LAMPS}];
uniform vec3 uMirrorColors[${MIRROR_LAMPS}];
const vec3 LANTERN_COLOR = vec3(1.0, 0.5, 0.17);

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec2 mapUv(vec2 xz) { return xz / ${(WORLD_HALF * 2).toFixed(1)} + 0.5; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
/** 地面からの高さによる灯りの弱まり */
float lampReach(vec3 p) {
  float h = p.y - texture2D(uGround, mapUv(p.xz)).r;
  return exp(-max(0.0, h - 3.6) / 2.6);
}
/** 町の灯り：地図の勾配から灯りの方向を推定して陰影をつける */
vec3 townLight(vec3 p, vec3 n) {
  vec2 uv = mapUv(p.xz + n.xz * 0.9);
  vec4 c = texture2D(uLightmap, uv);
  float l = lum(c.rgb);
  if (l < 0.0015) return vec3(0.0);
  float e = 1.3 / ${(WORLD_HALF * 2).toFixed(1)};
  vec2 g = vec2(lum(texture2D(uLightmap, uv + vec2(e, 0.0)).rgb) - lum(texture2D(uLightmap, uv - vec2(e, 0.0)).rgb),
                lum(texture2D(uLightmap, uv + vec2(0.0, e)).rgb) - lum(texture2D(uLightmap, uv - vec2(0.0, e)).rgb));
  g *= 1.5 / (l + 0.02);
  float gl = length(g);
  g *= min(1.0, 1.25 / max(gl, 1e-4));
  vec3 dir = normalize(vec3(g.x, 0.72, g.y));
  float d = dot(n, dir) * 0.72 + 0.28;
  return c.rgb * max(0.0, d) * 1.12 * lampReach(p);
}
vec3 lanternLight(vec3 p, vec3 n) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${LANTERN_SLOTS}; i++) {
    vec4 L = uLanterns[i];
    if (L.w <= 0.0) continue;
    vec3 d = L.xyz - p;
    float r2 = dot(d, d);
    float fall = max(0.0, 1.0 - r2 / 420.0);
    sum += LANTERN_COLOR * L.w * fall * fall * max(0.0, dot(n, d * inversesqrt(r2)) * 0.75 + 0.25) / (r2 * 0.14 + 0.9);
  }
  return sum;
}
vec3 skyLight(vec3 n) {
  vec3 amb = mix(vec3(0.006, 0.009, 0.018), vec3(0.016, 0.027, 0.057), n.y * 0.5 + 0.5);
  return amb + uFlash * (0.35 + 0.65 * max(0.0, n.y * 0.6 - n.z * 0.7));
}
float shade(vec2 xz) { return texture2D(uLightmap, mapUv(xz)).a; }
/** 夜霧。灯りの近くでは霧そのものが光って見える */
vec3 applyFog(vec3 color, vec3 p) {
  vec3 d = p - cameraPosition;
  float dist = length(d);
  float k = d.y / 70.0;
  float layer = abs(k) < 0.01 ? 1.0 : (1.0 - exp(-k)) / k;
  float f = 1.0 - exp(-0.0021 * exp(-max(0.0, cameraPosition.y) / 70.0) * layer * dist);
  vec3 v = d / max(dist, 1e-4);
  vec3 fog = vec3(0.017, 0.028, 0.056);
  fog += vec3(0.030, 0.040, 0.058) * pow(max(0.0, dot(v, uMoonDir)), 5.0);
  fog += uFlash * 0.25;
  vec3 glow = textureLod(uLightmap, mapUv(p.xz), 4.5).rgb * exp(-max(0.0, p.y - texture2D(uGround, mapUv(p.xz)).r) / 9.0);
  fog += glow * 0.42;
  return mix(color, fog, f);
}
/** 濡れた路面・水面に縦に伸びて映る灯り */
vec3 wetReflection(vec3 p, vec3 v, vec3 n) {
  vec3 r = reflect(-v, n);
  vec2 dir = normalize(r.xz + 1e-5);
  float up = max(r.y, 0.03);
  vec3 sum = vec3(0.0);
  float w = 0.0;
  for (int i = 0; i < 6; i++) {
    // 反射した視線が高さ 2〜6m（灯具・窓の高さ）を通る地点の灯りを拾う
    float h = 1.2 + float(i) * 1.0;
    float t = min(h / up, 60.0) * length(r.xz);
    vec3 c = textureLod(uLightmap, mapUv(p.xz + dir * t), 1.0 + float(i) * 0.35).rgb;
    sum += c * 0.16;
    w += 1.0;
  }
  sum /= w;
  // 灯具そのものの映り込み。横は細く、縦はさざ波で長く伸びる
  vec3 rv = normalize(r);
  float ra = length(rv.xz);
  for (int i = 0; i < ${MIRROR_LAMPS}; i++) {
    vec3 d = uMirror[i].xyz - p;
    float dl = length(d);
    d /= dl;
    float side = (d.x * rv.z - d.z * rv.x) / max(ra, 0.05);
    float front = step(0.0, dot(d.xz, rv.xz));
    float rise = d.y - rv.y;
    float width = 0.020 + 0.10 / dl;
    sum += uMirrorColors[i] * uMirror[i].w * front * exp(-side * side / (width * width) - rise * rise * (rise > 0.0 ? 16.0 : 9.0)) * 3.2 / (1.0 + dl * 0.045);
  }
  return sum;
}
`;

/** 雪面：細かな起伏ときらめき */
export const SNOW_GLSL = /* glsl */ `
vec3 snowNormal(vec3 p, vec3 n, float amount) {
  vec2 a = texture2D(uNoise, p.xz * 0.11).ba - 0.5;
  vec2 b = texture2D(uNoise, p.zx * 0.47 + 0.3).ab - 0.5;
  vec2 c = texture2D(uNoise, p.xz * 1.9 + p.y * 0.7).ba - 0.5;
  vec2 g = a * 0.75 + b * 0.55 + c * 0.5;
  return normalize(n + vec3(-g.x, 0.0, -g.y) * amount);
}
/** 結晶の面が目に光を返す点。見る角度が変わると別の粒が光る */
float snowGlint(vec3 p, vec3 v, float dist) {
  float sum = 0.0;
  float cell = 0.035 * exp2(floor(log2(max(dist, 1.6) / 1.6)));
  vec3 q = p / cell;
  vec3 id = floor(q);
  vec3 f = fract(q) - 0.5;
  float h = hash13(id);
  float h2 = hash13(id + 17.3);
  float tilt = fract(h * 7.0 + dot(v, vec3(h, h2, 1.0 - h)) * 9.0);
  float spark = smoothstep(0.93, 1.0, tilt) * step(0.80, h2);
  sum = spark * smoothstep(0.42, 0.1, length(f));
  return sum * smoothstep(38.0, 12.0, dist);
}
`;

/** アイスバーン：地面と橋で同じ見た目にする */
export const ICE_GLSL = /* glsl */ `
float iceMask(float amount, vec2 p) {
  float n = texture2D(uNoise, p * 0.09).r * 0.6 + texture2D(uNoise, p.yx * 0.37).g * 0.4;
  return smoothstep(0.25, 0.60, amount * 1.25 - n * 0.55);
}
vec3 iceColor(vec2 p, float dist) {
  float cloud = texture2D(uNoise, p * 0.17).r;
  // 白く走るひびと、閉じ込められた気泡
  float c1 = abs(texture2D(uNoise, p * 0.13 + 0.17).r - 0.5);
  float c2 = abs(texture2D(uNoise, p.yx * 0.29 + 0.41).r - 0.5);
  float crack = max(smoothstep(0.012, 0.0, c1), smoothstep(0.009, 0.0, c2) * 0.6) * smoothstep(40.0, 8.0, dist);
  vec3 col = mix(vec3(0.075, 0.155, 0.235), vec3(0.26, 0.42, 0.54), smoothstep(0.35, 0.75, cloud));
  return mix(col, vec3(0.62, 0.74, 0.84), crack * 0.7);
}
vec3 iceNormal(vec2 p, float dist) {
  vec2 a = texture2D(uNoise, p * 0.06).ba - 0.5;
  vec2 b = texture2D(uNoise, p * 0.41).ba - 0.5;
  return normalize(vec3(a.x * 0.05 + b.x * 0.035, 1.0, a.y * 0.05 + b.y * 0.035));
}
/** 灯りと月明かりの、つるりとした映り込み */
vec3 iceShine(vec3 p, vec3 v, vec3 n, float fres) {
  vec3 r = reflect(-v, n);
  vec3 col = wetReflection(p, v, n) * (0.16 + 1.5 * fres) * 1.5;
  col += mix(vec3(0.030, 0.050, 0.095), vec3(0.012, 0.022, 0.050), clamp(r.y * 1.6, 0.0, 1.0)) * (0.18 + 1.3 * fres);
  col += vec3(0.55, 0.72, 1.0) * pow(max(0.0, dot(r, uMoonDir)), 160.0) * 0.8;
  return col;
}
`;

interface PatchOptions {
  key: string;
  /** 頂点側で追加する宣言と処理（main の末尾） */
  vertexHead?: string;
  vertexBody?: string;
  /** フラグメントの宣言 */
  head?: string;
  /** 色・粗さなどを決める段階（diffuseColor, roughnessFactor, normal が使える） */
  surface?: string;
  /** 町の灯りを足した後（outgoing に加算できる `extra`、反射 `reflectedLight` が使える） */
  light?: string;
  uniforms?: Record<string, THREE.IUniform>;
  /** 灯りの地図を読まない（空中の光る物など） */
  noTown?: boolean;
}

/** three の標準素材に、共通の夜の光を差し込む */
export function patchNight<T extends THREE.MeshStandardMaterial>(material: T, options: PatchOptions): T {
  material.fog = false;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, night, options.uniforms ?? {});
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n${options.vertexHead ?? ''}`)
      .replace(
        '#include <fog_vertex>',
        /* glsl */ `
        vec4 nightPos = vec4(transformed, 1.0);
        vec3 nightNrm = objectNormal;
        #ifdef USE_INSTANCING
          nightPos = instanceMatrix * nightPos;
          nightNrm = mat3(instanceMatrix) * nightNrm;
        #endif
        vWPos = (modelMatrix * nightPos).xyz;
        vWNrm = normalize(mat3(modelMatrix) * nightNrm);
        ${options.vertexBody ?? ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n${NIGHT_GLSL}\n${SNOW_GLSL}\n${options.head ?? ''}`)
      .replace(
        '#include <clearcoat_normal_fragment_begin>',
        /* glsl */ `
        vec3 wV = normalize(cameraPosition - vWPos);
        float wDist = length(cameraPosition - vWPos);
        vec3 wN = inverseTransformDirection(normal, viewMatrix);
        vec3 extra = vec3(0.0);
        float moonShade = 1.0;
        ${options.surface ?? ''}
        normal = normalize((viewMatrix * vec4(wN, 0.0)).xyz);
        #include <clearcoat_normal_fragment_begin>`,
      )
      .replace(
        '#include <aomap_fragment>',
        /* glsl */ `
        reflectedLight.directDiffuse *= moonShade;
        vec3 fill = skyLight(wN) * moonShade + lanternLight(vWPos, wN);
        ${options.noTown ? '' : 'fill += townLight(vWPos, wN);'}
        reflectedLight.indirectDiffuse += fill * diffuseColor.rgb * (1.0 - metalnessFactor);
        ${options.light ?? ''}`,
      )
      .replace('#include <opaque_fragment>', `outgoingLight += extra;\n#include <opaque_fragment>`)
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vWPos);');
  };
  material.customProgramCacheKey = () => `night-${options.key}`;
  return material;
}

/** 屋根・小物・木などに積もった雪 */
export function makeSnowMaterial(): THREE.MeshStandardMaterial {
  return patchNight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide }), {
    key: 'snow',
    surface: /* glsl */ `
      diffuseColor.rgb = vec3(0.83, 0.88, 0.95) * (0.93 + 0.07 * texture2D(uNoise, vWPos.xz * 0.3).r);
      wN = snowNormal(vWPos, wN, 0.55 * smoothstep(60.0, 8.0, wDist) + 0.1);`,
    light: /* glsl */ `
      float lit = lum(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse);
      extra += vec3(1.0, 0.97, 0.92) * snowGlint(vWPos, wV, wDist) * lit * 9.0;`,
  });
}

/** 車体に映り込む近くの灯り（描画のたびに近い順で選ぶ） */
export function updateCarLamps(lamps: readonly Lamp[], x: number, y: number, z: number): void {
  const scored: { lamp: Lamp; w: number }[] = [];
  for (const lamp of lamps) {
    if (lamp.kind === 'ski') continue;
    const d2 = (lamp.x - x) ** 2 + (lamp.z - z) ** 2;
    if (d2 > 1600) continue;
    scored.push({ lamp, w: lamp.power / (d2 + 12) });
  }
  scored.sort((a, b) => b.w - a.w);
  // 選ばれる順番が入れ替わってもちらつかないよう、次点との差で強さを決める
  const floor = scored[CAR_LAMPS]?.w ?? 0;
  for (let i = 0; i < CAR_LAMPS; i++) {
    const slot = night.uCarLamps.value[i]!;
    const color = night.uCarLampColors.value[i]!;
    const item = scored[i];
    if (!item) {
      slot.set(x, y + 50, z, 0);
      color.set(0, 0, 0);
      continue;
    }
    const strength = Math.max(0, item.w - floor);
    slot.set(item.lamp.x, item.lamp.y + lampHeadHeight(item.lamp.kind), item.lamp.z, strength);
    color.set(item.lamp.color[0], item.lamp.color[1], item.lamp.color[2]);
  }
}


/** 路面と川に映す灯りを、カメラの少し先を中心に選ぶ */
export function updateMirrorLamps(lamps: readonly Lamp[], x: number, z: number): void {
  const scored: { lamp: Lamp; d: number }[] = [];
  for (const lamp of lamps) {
    if (lamp.kind !== 'gas' && lamp.kind !== 'street' && lamp.kind !== 'vending') continue;
    const d = Math.hypot(lamp.x - x, lamp.z - z);
    if (d < 95) scored.push({ lamp, d });
  }
  scored.sort((a, b) => a.d - b.d);
  const limit = scored[MIRROR_LAMPS]?.d ?? 95;
  for (let i = 0; i < MIRROR_LAMPS; i++) {
    const slot = night.uMirror.value[i]!;
    const item = scored[i];
    if (!item) {
      slot.set(x, 90, z, 0);
      continue;
    }
    const { lamp, d } = item;
    // 圏外に出る直前で消えるので、入れ替わりが目立たない
    slot.set(lamp.x, lamp.y + lampHeadHeight(lamp.kind), lamp.z, Math.min(1, (limit - d) / 12));
    night.uMirrorColors.value[i]!.set(lamp.color[0], lamp.color[1], lamp.color[2]);
  }
}

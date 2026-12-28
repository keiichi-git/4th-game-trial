import * as THREE from 'three';
import { smoothstep } from '../core/noise';
import { slopeMask } from '../core/town';
import { naturalHeight, nearestRoad, RIVER_HALF, riverZ, surfaceOf, terrainHeight, TOWN_X, WATER_Y, WORLD_HALF, type RoadHit } from '../core/world';
import { ICE_GLSL, NIGHT_GLSL, night, patchNight } from './shading';

const CHUNK = 32;

/** 道路の近くだけ細かい格子にした地面。継ぎ目は下向きの「すそ」で隠す */
export function buildTerrain(fine: number): THREE.Group {
  const group = new THREE.Group();
  const material = makeGroundMaterial();
  const count = (WORLD_HALF * 2) / CHUNK;
  for (let cz = 0; cz < count; cz++) {
    for (let cx = 0; cx < count; cx++) {
      const x0 = cx * CHUNK - WORLD_HALF;
      const z0 = cz * CHUNK - WORLD_HALF;
      let near = Infinity;
      for (let j = 0; j <= 4; j++) {
        for (let i = 0; i <= 4; i++) near = Math.min(near, nearestRoad(x0 + i * 8, z0 + j * 8)?.edge ?? Infinity);
      }
      const seg = near < 9 ? fine : near < 40 ? 20 : 10;
      const mesh = new THREE.Mesh(buildChunk(x0, z0, seg), material);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  return group;
}

const grids = new Map<number, THREE.BufferAttribute>();
/** 格子の三角形の並び。同じ細かさの升目どうしで使い回す */
function gridIndex(w: number): THREE.BufferAttribute {
  const known = grids.get(w);
  if (known) return known;
  const index = new Uint16Array((w - 1) * (w - 1) * 6);
  let o = 0;
  for (let j = 0; j < w - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      index.set([a, a + w, a + 1, a + 1, a + w, a + w + 1], o);
      o += 6;
    }
  }
  const attribute = new THREE.BufferAttribute(index, 1);
  grids.set(w, attribute);
  return attribute;
}

function buildChunk(x0: number, z0: number, seg: number): THREE.BufferGeometry {
  const step = CHUNK / seg;
  const w = seg + 3;
  const position = new Float32Array(w * w * 3);
  const normal = new Float32Array(w * w * 3);
  const road = new Float32Array(w * w * 4);
  const surf = new Float32Array(w * w * 2);
  const heights = new Float32Array(w * w);
  const hits: (RoadHit | null)[] = new Array<RoadHit | null>(w * w);
  // 外周 1 列は法線の計算と「すそ」に使う
  for (let j = 0; j < w; j++) {
    for (let i = 0; i < w; i++) {
      const x = x0 + (i - 1) * step;
      const z = z0 + (j - 1) * step;
      const hit = (hits[j * w + i] = nearestRoad(x, z));
      heights[j * w + i] = terrainHeight(x, z, hit);
    }
  }
  for (let j = 0; j < w; j++) {
    for (let i = 0; i < w; i++) {
      const o = j * w + i;
      const ii = Math.min(seg + 1, Math.max(1, i));
      const jj = Math.min(seg + 1, Math.max(1, j));
      const skirt = ii !== i || jj !== j;
      const x = x0 + (ii - 1) * step;
      const z = z0 + (jj - 1) * step;
      const c = jj * w + ii;
      position[o * 3] = x;
      position[o * 3 + 1] = heights[c]! - (skirt ? step * 0.8 : 0);
      position[o * 3 + 2] = z;
      const nx = heights[c - 1]! - heights[c + 1]!;
      const nz = heights[c - w]! - heights[c + w]!;
      const len = Math.hypot(nx, step * 2, nz);
      normal[o * 3] = nx / len;
      normal[o * 3 + 1] = (step * 2) / len;
      normal[o * 3 + 2] = nz / len;
      const hit = hits[c]!;
      const river = Math.abs(z - riverZ(x)) - RIVER_HALF;
      road[o * 4] = hit && !hit.bridge ? hit.roadEdge : 30;
      road[o * 4 + 1] = hit ? hit.center : 40;
      // 温泉街は消雪で路面が濡れている
      road[o * 4 + 2] = smoothstep(26, 14, Math.abs(z - riverZ(x))) * smoothstep(TOWN_X + 4, TOWN_X - 26, Math.abs(x));
      surf[o * 2] = hit && !hit.bridge ? hit.edge : 30;
      surf[o * 2 + 1] = surfaceOf(hit).ice;
      road[o * 4 + 3] = Math.max(smoothstep(1.4, 0, river), slopeMask(x, z) * -1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('aRoad', new THREE.BufferAttribute(road, 4));
  g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2));
  g.setIndex(gridIndex(w));
  g.computeBoundingSphere();
  return g;
}

export function makeGroundMaterial(): THREE.MeshStandardMaterial {
  return patchNight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93 }), {
    key: 'ground',
    vertexHead: 'attribute vec4 aRoad;\nattribute vec2 aSurf;\nvarying vec4 vRoad;\nvarying vec2 vSurf;',
    vertexBody: 'vRoad = aRoad; vSurf = aSurf;',
    head: `varying vec4 vRoad;\nvarying vec2 vSurf;\n${ICE_GLSL}`,
    surface: /* glsl */ `
      vec4 nA = texture2D(uNoise, vWPos.xz * 0.043);
      vec4 nB = texture2D(uNoise, vWPos.zx * 0.31);
      vec4 nC = texture2D(uNoise, vWPos.xz * 1.35);
      float tree = shade(vWPos.xz);
      moonShade = mix(1.0, tree, 0.75);
      vec3 snowCol = vec3(0.83, 0.88, 0.95) * (0.90 + 0.10 * nA.r);
      vec3 snowN = snowNormal(vWPos, wN, 0.62 * smoothstep(70.0, 6.0, wDist) + 0.12);

      // ふかふかの新雪：路肩と雪原。風がつけた波と、踏まれていないやわらかな起伏
      float open = smoothstep(0.4, -0.8, vSurf.x);
      float soft = open * smoothstep(-1.5, 0.2, vRoad.x);
      float wave = texture2D(uNoise, vec2(vWPos.x * 0.055 + vWPos.z * 0.02, vWPos.z * 0.16)).r;
      snowN = normalize(snowN + vec3(nA.b - 0.5, 0.0, nA.a - 0.5) * soft * 0.55 + vec3(nB.b - 0.5, 0.0, nB.a - 0.5) * soft * 0.35 * smoothstep(45.0, 6.0, wDist));
      snowCol = mix(snowCol, vec3(0.90, 0.94, 1.0) * (0.86 + 0.20 * wave), soft);

      // 圧雪の路面。路肩の新雪の内側だけを踏み固める
      float onRoad = smoothstep(-0.65, -1.45, vRoad.x + (nB.r - 0.5) * 0.9 + (nA.r - 0.5) * 0.5);
      float lane = abs(vRoad.y - 1.45 - (nA.g - 0.5) * 0.35);
      float rut = smoothstep(0.34, 0.14, abs(lane - 0.6) + (nB.g - 0.5) * 0.22);
      float grain = nC.g;
      vec3 packed = mix(vec3(0.56, 0.61, 0.69), vec3(0.72, 0.77, 0.84), nB.r * 0.7 + grain * 0.4 - 0.05);
      packed *= 1.0 - rut * 0.36;
      packed *= 0.86 + 0.22 * smoothstep(0.35, 0.65, nC.r);
      // 横に走る細かなタイヤ目と、わだちの側面
      vec3 roadN = normalize(wN + vec3(nC.b - 0.5, 0.0, nC.a - 0.5) * 0.34 * smoothstep(40.0, 5.0, wDist) + vec3(nB.b - 0.5, 0.0, nB.a - 0.5) * 0.28);

      // 消雪で溶けて濡れたアスファルト
      float melt = vRoad.z * smoothstep(0.30, 0.74, rut * 0.62 + nA.r * 0.52 + (nB.r - 0.5) * 0.45);
      float puddle = melt * smoothstep(0.50, 0.68, nB.g * 0.35 + nA.g * 0.8);
      vec3 asphalt = vec3(0.040, 0.043, 0.050) * (0.65 + 0.8 * grain);
      vec3 slush = vec3(0.30, 0.34, 0.40);
      vec3 roadCol = mix(packed, slush, smoothstep(0.0, 0.45, melt));
      roadCol = mix(roadCol, asphalt, smoothstep(0.38, 0.75, melt));
      float wet = onRoad * smoothstep(0.38, 0.8, melt);
      // アイスバーン：磨かれて青黒く光る氷。まだらに雪が残る
      float ice = iceMask(vSurf.y, vWPos.xz) * onRoad;
      roadCol = mix(roadCol, iceColor(vWPos.xz, wDist), ice);

      // 川岸の石、急斜面の岩
      float rock = smoothstep(0.66, 0.42, wN.y + (nB.r - 0.5) * 0.3);
      rock = max(rock, clamp(vRoad.w, 0.0, 1.0) * smoothstep(0.95, 0.5, wN.y));
      vec3 rockCol = vec3(0.075, 0.080, 0.092) * (0.6 + nB.r);
      vec3 offCol = mix(snowCol, rockCol, rock);
      // 除雪の雪は少し汚れて粒が粗い
      float plowed = smoothstep(2.2, 0.2, vSurf.x) * smoothstep(-0.3, 0.3, vSurf.x) * (1.0 - onRoad);
      offCol *= 1.0 - plowed * 0.15 * nB.g;
      // ゲレンデの圧雪車の筋
      float groom = max(0.0, -vRoad.w);
      offCol *= 1.0 - groom * 0.07 * (0.5 + 0.5 * sin(vWPos.x * 9.0)) * smoothstep(90.0, 20.0, wDist);

      diffuseColor.rgb = mix(offCol, roadCol, onRoad);
      vec3 wetN = normalize(vec3((nC.b - 0.5) * 0.035 + (nB.b - 0.5) * 0.03, 1.0, (nC.a - 0.5) * 0.035 + (nB.a - 0.5) * 0.03));
      wN = normalize(mix(mix(snowN, wN, rock * 0.6), roadN, onRoad));
      wN = normalize(mix(wN, normalize(wetN + (roadN - vec3(0.0, 1.0, 0.0)) * (1.0 - puddle) * 0.35), wet));
      roughnessFactor = mix(0.93, mix(0.62, 0.42, rut), onRoad);
      roughnessFactor = mix(roughnessFactor, mix(0.34, 0.12, puddle), wet);
      wN = normalize(mix(wN, iceNormal(vWPos.xz, wDist), ice * 0.94));
      roughnessFactor = mix(roughnessFactor, 0.16, ice);
      diffuseColor.rgb *= mix(1.0, 0.75, clamp(vRoad.w, 0.0, 1.0));`,
    light: /* glsl */ `
      reflectedLight.indirectDiffuse *= mix(0.62, 1.0, tree);
      float lit = lum(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse);
      extra += vec3(1.0, 0.97, 0.92) * snowGlint(vWPos, wV, wDist) * lit * (10.0 + soft * 7.0) * (1.0 - onRoad * 0.75) * (1.0 - ice) * (1.0 - rock);
      float fres = pow(1.0 - max(0.0, dot(wV, wN)), 4.0);
      if (onRoad > 0.01) {
        float mirror = wet * mix(0.30, 1.0, puddle);
        extra += wetReflection(vWPos, wV, wN) * mirror * (0.05 + 0.95 * fres) * 2.6;
        extra += vec3(0.02, 0.032, 0.06) * wet * fres;
        extra += iceShine(vWPos, wV, wN, fres) * ice;
      }`,
  });
}

/** 町の外の山並み。正方形の輪を外へ広げていく格子 */
export function buildMountains(): THREE.Mesh {
  const rings = 84;
  const side = 150;
  const per = side * 4;
  const position: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const half = WORLD_HALF - 3 + (t * 0.18 + t * t * 0.82) * 2500;
    for (let k = 0; k < per; k++) {
      const s = Math.floor(k / side);
      const f = ((k % side) / side) * 2 - 1;
      let x = [f, 1, -f, -1][s]! * half;
      let z = [-1, f, 1, -f][s]! * half;
      // 遠くほど円に近づけて、四隅の間延びを防ぐ
      const round = half / Math.hypot(x, z);
      const m = smoothstep(0, 0.4, t);
      x *= 1 + (round - 1) * m;
      z *= 1 + (round - 1) * m;
      const y = r === 0 ? terrainHeight(x, z) - 2.5 : r === 1 ? terrainHeight(x, z) : naturalHeight(x, z);
      position.push(x, y, z);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < per; k++) {
      const a = r * per + k;
      const b = r * per + ((k + 1) % per);
      index.push(a, b, b + per, a, b + per, a + per);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const material = makeMountainMaterial();
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** 川面 */
export function buildRiver(): THREE.Mesh {
  const position: number[] = [];
  const index: number[] = [];
  const n = 220;
  for (let i = 0; i <= n; i++) {
    const x = -WORLD_HALF - 40 + (i / n) * (WORLD_HALF * 2 + 80);
    const z = riverZ(x);
    for (const s of [-1, 1]) position.push(x, WATER_Y, z + s * (RIVER_HALF + 3));
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2;
    index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  const material = makeRiverMaterial();
  return new THREE.Mesh(g, material);
}

export function makeMountainMaterial(): THREE.MeshStandardMaterial {
  return patchNight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }), {
    key: 'mountain',
    noTown: true,
    surface: /* glsl */ `
      vec4 a = texture2D(uNoise, vWPos.xz * 0.0017);
      vec4 b = texture2D(uNoise, vWPos.xz * 0.0093);
      vec4 c = texture2D(uNoise, vWPos.xz * 0.047);
      vec3 geoN = wN;
      wN = normalize(wN + vec3(b.b - 0.5, 0.0, b.a - 0.5) * 0.85 + vec3(c.b - 0.5, 0.0, c.a - 0.5) * 0.4);
      // 標高が下がるほど針葉樹の森になる
      float treeLine = 170.0 + (a.r - 0.5) * 150.0;
      float forest = smoothstep(treeLine + 40.0, treeLine - 60.0, vWPos.y) * smoothstep(0.42, 0.56, b.r * 0.34 + texture2D(uNoise, vWPos.xz * 0.021).g * 0.62 + a.g * 0.08);
      // 急斜面は横から見た向きで模様を貼り、縦に走る岩筋と雪の溝を大小 2 段で入れる
      vec3 side = abs(geoN);
      float pick = smoothstep(0.35, 0.65, side.x / (side.x + side.z + 1e-4));
      vec4 g1 = mix(texture2D(uNoise, vec2(vWPos.x * 0.0085, vWPos.y * 0.0021)), texture2D(uNoise, vec2(vWPos.z * 0.0085, vWPos.y * 0.0021)), pick);
      vec4 g2 = mix(texture2D(uNoise, vec2(vWPos.x * 0.031, vWPos.y * 0.0105)), texture2D(uNoise, vec2(vWPos.z * 0.031, vWPos.y * 0.0105)), pick);
      float steep = smoothstep(0.90, 0.62, geoN.y);
      vec2 ridge = (g1.ba - 0.5) * 1.1 + (g2.ba - 0.5) * 0.7;
      wN = normalize(wN + mix(vec3(ridge.x, 0.0, 0.0), vec3(0.0, 0.0, ridge.x), pick) * steep + vec3(0.0, ridge.y * 0.5 * steep, 0.0));
      float cliff = g1.r * 0.55 + g2.g * 0.45 + (0.80 - geoN.y) * 0.35;
      float rock = steep * smoothstep(0.47, 0.60, cliff) * smoothstep(70.0, 190.0, vWPos.y);
      vec3 snow = vec3(0.80, 0.86, 0.95);
      diffuseColor.rgb = mix(mix(snow, vec3(0.115, 0.125, 0.150) * (0.55 + g2.r * 0.9), rock * 0.86), vec3(0.050, 0.068, 0.085), forest * 0.86);
      moonShade = mix(1.0, 0.8, forest);`,
    // 逆光の斜面でも、雪は空の明るさを受けて青白く見える
    light: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.020, 0.032, 0.062) * (0.5 + 0.5 * wN.y);',
  });
}

export function makeRiverMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: night,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      ${NIGHT_GLSL}
      void main() {
        vec3 v = normalize(cameraPosition - vP);
        float flow = uTime * 0.55;
        vec2 p = vP.xz;
        vec2 a = texture2D(uNoise, vec2(p.x * 0.05 - flow * 0.10, p.y * 0.13)).ba - 0.5;
        vec2 b = texture2D(uNoise, vec2(p.x * 0.16 - flow * 0.24, p.y * 0.31 + 0.4)).ba - 0.5;
        vec2 c = texture2D(uNoise, vec2(p.x * 0.55 - flow * 0.62, p.y * 0.8)).ba - 0.5;
        float dist = length(cameraPosition - vP);
        vec2 g = a * 0.5 + b * 0.42 + c * 0.32 * smoothstep(60.0, 8.0, dist);
        vec3 n = normalize(vec3(g.x * 0.42, 1.0, g.y * 0.30));
        float f = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(v, n)), 5.0);
        vec3 r = reflect(-v, n);
        vec3 col = vec3(0.004, 0.008, 0.013) + texture2D(uLightmap, mapUv(p)).rgb * vec3(0.010, 0.016, 0.018);
        col += wetReflection(vP + vec3(0.0, -2.0, 0.0), v, n) * (0.10 + 1.7 * f);
        col += mix(vec3(0.014, 0.022, 0.044), vec3(0.03, 0.045, 0.085), r.y) * (f + 0.05);
        // 月の光の帯
        col += vec3(0.6, 0.75, 1.0) * pow(max(0.0, dot(r, uMoonDir)), 220.0) * 1.1;
        // 瀬の白い泡
        float foam = smoothstep(0.62, 0.80, texture2D(uNoise, vec2(p.x * 0.045 - flow * 0.09, p.y * 0.34)).r);
        foam *= smoothstep(0.42, 0.70, texture2D(uNoise, vec2(p.x * 0.42 - flow * 0.5, p.y * 1.7)).g) * 0.8;
        vec3 light = skyLight(vec3(0.0, 1.0, 0.0)) + townLight(vP + vec3(0.0, 2.0, 0.0), vec3(0.0, 1.0, 0.0)) * 0.8;
        col += foam * light * 0.34;
        gl_FragColor = vec4(applyFog(col, vP), 1.0);
      }`,
  });
}

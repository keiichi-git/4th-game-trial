import * as THREE from 'three';
import { MOON_DIR, NIGHT_GLSL, night } from './shading';

/** 星・月・薄雲の夜空 */
export function buildSky(): THREE.Mesh {
  const material = makeSkyMaterial();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return mesh;
}

/** 塗装やガラスに映る周囲（暗い空・雪明かり・通りの灯り）を小さな箱庭で作る */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uMoon: { value: MOON_DIR } },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        uniform vec3 uMoon;
        void main() {
          vec3 d = normalize(vD);
          vec3 sky = mix(vec3(0.075, 0.105, 0.185), vec3(0.014, 0.024, 0.058), smoothstep(0.0, 0.6, d.y));
          sky += vec3(2.2, 2.5, 3.0) * pow(max(0.0, dot(d, uMoon)), 500.0) + vec3(0.12, 0.15, 0.21) * pow(max(0.0, dot(d, uMoon)), 8.0);
          vec3 snow = vec3(0.075, 0.095, 0.145);
          vec3 c = mix(snow, sky, smoothstep(-0.02, 0.03, d.y));
          // 地平に沿った山影と、遠い窓明かり
          float ridge = 0.10 + 0.05 * sin(atan(d.z, d.x) * 5.0) + 0.03 * sin(atan(d.z, d.x) * 13.0);
          c = mix(c, vec3(0.022, 0.032, 0.058), smoothstep(ridge, ridge - 0.02, d.y) * smoothstep(0.0, 0.02, d.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  scene.add(dome);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0, 0.1, 100);
  pmrem.dispose();
  return target.texture;
}

export function makeSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: night,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vD;
      void main() {
        vD = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vD;
      ${NIGHT_GLSL}
      vec3 stars(vec3 d) {
        vec3 a = abs(d);
        vec2 uv = a.x > a.y && a.x > a.z ? d.yz / a.x : (a.y > a.z ? d.xz / a.y : d.xy / a.z);
        float face = a.x > a.y && a.x > a.z ? 1.0 : (a.y > a.z ? 2.0 : 3.0);
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 2; i++) {
          float s = i == 0 ? 95.0 : 210.0;
          vec2 g = uv * s;
          vec2 id = floor(g);
          float h = hash13(vec3(id, face + float(i) * 7.0));
          if (h > 0.90) {
            vec2 o = vec2(hash13(vec3(id, face + 3.1)), hash13(vec3(id, face + 5.7))) * 0.6 + 0.2;
            float r = length(fract(g) - o);
            float w = max(fwidth(g.x) + fwidth(g.y), 0.05) * 0.5;
            float mag = pow((h - 0.90) * 10.0, 6.0) * (i == 0 ? 1.6 : 0.5) + 0.03;
            float tw = 0.8 + 0.2 * sin(uTime * (2.0 + h * 5.0) + h * 80.0);
            vec3 tint = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), hash13(vec3(id, 9.0)));
            sum += tint * mag * tw * smoothstep(0.10 + w, 0.0, r) * min(1.0, 0.12 / w);
          }
        }
        return sum;
      }
      void main() {
        vec3 d = normalize(vD);
        float h = max(d.y, 0.0);
        vec3 col = mix(vec3(0.034, 0.050, 0.092), vec3(0.0055, 0.0105, 0.030), pow(smoothstep(0.0, 0.62, h), 0.6));
        float m = max(0.0, dot(d, uMoonDir));
        // 月明かりの広がり
        col += vec3(0.060, 0.078, 0.115) * pow(m, 7.0) + vec3(0.10, 0.12, 0.16) * pow(m, 90.0);
        // 天の川
        vec3 axis = normalize(vec3(0.5, 0.42, -0.75));
        float band = exp(-pow(dot(d, axis) * 3.6, 2.0));
        float dust = texture2D(uNoise, d.xz * 0.6 + d.y * 0.4).r * 0.7 + texture2D(uNoise, d.zx * 1.9 + d.y).g * 0.3;
        col += vec3(0.012, 0.015, 0.024) * band * smoothstep(0.35, 0.8, dust) * smoothstep(0.1, 0.4, h);
        vec3 st = stars(d) * smoothstep(0.02, 0.25, h);

        // 薄雲
        vec2 p = d.xz / (d.y + 0.16);
        float drift = uTime * 0.0035;
        float c = texture2D(uNoise, p * 0.11 + vec2(drift, 0.0)).r * 0.62 + texture2D(uNoise, p * 0.31 + vec2(drift * 1.6, 0.2)).r * 0.26 + texture2D(uNoise, p * 0.9 - drift).g * 0.12;
        float cover = smoothstep(0.50, 0.74, c) * smoothstep(0.015, 0.16, d.y);
        float dense = smoothstep(0.58, 0.82, c);
        vec3 cloud = vec3(0.020, 0.028, 0.050) + vec3(0.15, 0.18, 0.24) * pow(m, 9.0) * (1.0 - dense * 0.55) + vec3(0.30, 0.34, 0.42) * pow(m, 60.0) * (1.0 - dense * 0.7);
        cloud += vec3(0.020, 0.012, 0.006) * smoothstep(0.35, 0.0, d.y);

        // 月：縁の暗さと海
        float ang = acos(clamp(dot(d, uMoonDir), -1.0, 1.0));
        float R = 0.021;
        float disc = smoothstep(R, R - max(fwidth(ang), 0.0004) * 1.5, ang);
        if (disc > 0.0) {
          vec3 t = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
          vec3 b = cross(t, uMoonDir);
          vec2 q = vec2(dot(d, t), dot(d, b)) / R;
          float mare = texture2D(uNoise, q * 0.085 + 0.31).r * 0.75 + texture2D(uNoise, q * 0.27 + 0.7).g * 0.25;
          float limb = sqrt(max(0.0, 1.0 - dot(q, q)));
          col = mix(col, vec3(3.0, 2.85, 2.5) * mix(0.52, 1.05, smoothstep(0.36, 0.60, mare)) * (0.62 + 0.38 * limb), disc);
          st *= 1.0 - disc;
        }
        col = mix(col + st, cloud, cover * 0.86 * (1.0 - disc * 0.45));
        col += uFlash * 0.16 * (0.4 + cover);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

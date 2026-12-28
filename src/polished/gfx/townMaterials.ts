import * as THREE from 'three';
import { ICE_GLSL, NIGHT_GLSL, night, patchNight } from './shading';

/** 壁・木部・石など。模様は aData.x 番の質感を重ね、上向きの面には雪を積もらせる */
export function makeSolidMaterial(detail: THREE.DataArrayTexture | null): THREE.MeshStandardMaterial {
  const uDetail = { value: detail };
  return patchNight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), {
    key: 'solid',
    uniforms: { uDetail },
    vertexHead: 'attribute vec3 aData;\nvarying vec3 vData;\nvarying vec2 vMeter;',
    vertexBody: 'vData = aData; vMeter = uv;',
    head: 'precision highp sampler2DArray;\nuniform sampler2DArray uDetail;\nvarying vec3 vData;\nvarying vec2 vMeter;\n' + ICE_GLSL,
    surface: /* glsl */ `
      float layer = floor(vData.x + 0.5);
      float scale = layer == 4.0 ? 0.36 : 0.5;
      vec3 tx = texture(uDetail, vec3(vMeter * scale, min(layer, 7.0))).rgb;
      diffuseColor.rgb *= tx * 1.95;
      roughnessFactor = vData.y;
      if (layer > 0.5 && layer < 7.5 && wDist < 45.0) {
        // 模様の濃淡を凹凸とみなして法線を傾ける
        float h = lum(tx);
        vec3 dpx = dFdx(vWPos);
        vec3 dpy = dFdy(vWPos);
        vec3 r1 = cross(dpy, wN);
        vec3 r2 = cross(wN, dpx);
        float det = dot(dpx, r1);
        vec3 grad = sign(det) * (clamp(dFdx(h), -0.25, 0.25) * r1 + clamp(dFdy(h), -0.25, 0.25) * r2);
        wN = normalize(abs(det) * wN - grad * 0.028 * smoothstep(45.0, 12.0, wDist));
      }
      float n = texture2D(uNoise, vWPos.xz * 0.6 + vWPos.y * 0.23).r;
      float cap = smoothstep(0.55, 0.8, vWNrm.y + (n - 0.5) * 0.25) * vData.z;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.93), cap);
      roughnessFactor = mix(roughnessFactor, 0.92, cap);
      // 橋の上は、川風で路面が凍っている
      float ice = layer > 7.5 ? iceMask(1.0, vWPos.xz) : 0.0;
      if (ice > 0.0) {
        diffuseColor.rgb = mix(diffuseColor.rgb, iceColor(vWPos.xz, wDist), ice);
        wN = normalize(mix(wN, iceNormal(vWPos.xz, wDist), ice));
        roughnessFactor = mix(roughnessFactor, 0.16, ice);
      }`,
    light: /* glsl */ `
      if (ice > 0.0) extra += iceShine(vWPos, wV, wN, pow(1.0 - max(0.0, dot(wV, wN)), 4.0)) * ice;`,
  });
}

/** 窓と看板。窓は視線に応じて奥の部屋がずれて見える */
export function makeGlassMaterial(front: THREE.DataArrayTexture | null, inner: THREE.DataArrayTexture | null): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...night, uFront: { value: front }, uInner: { value: inner } },
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute vec4 aWin;
      varying vec3 vP;
      varying vec3 vN;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec4 vWin;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vP = w.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vUv = uv;
        vTint = color;
        vWin = aWin;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      precision highp sampler2DArray;
      uniform sampler2DArray uFront;
      uniform sampler2DArray uInner;
      varying vec3 vP;
      varying vec3 vN;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec4 vWin;
      ${NIGHT_GLSL}
      void main() {
        vec3 v = normalize(cameraPosition - vP);
        vec3 n = normalize(vN);
        if (!gl_FrontFacing) n = -n;
        vec4 f = texture(uFront, vec3(vUv, floor(vWin.x + 0.5)));
        vec3 lit = townLight(vP, n) + skyLight(n) + lanternLight(vP, n);
        vec3 col;
        float alpha = 1.0;
        if (vWin.y > -0.5) {
          vec3 t = normalize(cross(vec3(0.0, 1.0, 0.0), n) + 1e-5);
          vec3 d = -v;
          float depth = floor(vWin.y + 0.5) < 2.5 ? 0.03 : 0.75;
          float into = max(0.18, -dot(d, n));
          vec2 shift = vec2(dot(d, t), d.y) / into * depth / vec2(max(vWin.w, 0.5), 1.7);
          shift = clamp(shift, vec2(-0.9, -0.6), vec2(0.9, 0.6));
          vec2 iuv = vUv * 0.94 + 0.03 + shift;
          // 斜めから見ると部屋の横の壁が見えるように、端で折り返して少し暗くする
          vec2 past = max(max(-iuv, iuv - 1.0), 0.0);
          iuv = clamp(1.0 - abs(1.0 - abs(iuv)), 0.01, 0.99);
          vec3 room = texture(uInner, vec3(iuv, floor(vWin.y + 0.5))).rgb * exp(-(past.x + past.y) * 1.1);
          room *= room * 1.15 + 0.35;
          col = room * vWin.z * 1.75;
          // 隅に凍りついた霜
          vec2 q = abs(vUv - 0.5) * 2.0;
          float frost = smoothstep(0.78, 1.15, max(q.x, 1.0 - vUv.y) + texture2D(uNoise, vP.xz * 0.7 + vP.y * 0.9).g * 0.42 - 0.12);
          col = mix(col, col * 0.55 + lit * 0.35, frost * 0.6);
          float fres = 0.04 + 0.6 * pow(1.0 - max(0.0, dot(v, n)), 5.0);
          col += vec3(0.022, 0.034, 0.064) * fres * 3.0;
          col = mix(col, f.rgb * (lit * 0.9 + room * vWin.z * 0.10), f.a);
          col *= vTint;
        } else if (vWin.y > -1.5) {
          col = f.rgb * (vWin.z * 1.5 + lit * 0.7) * vTint;
          alpha = f.a;
        } else {
          // 暖簾：布越しの明かり
          col = f.rgb * (lit * 0.9 + vec3(1.0, 0.62, 0.30) * vWin.z * 2.1);
          alpha = f.a;
        }
        if (alpha < 0.35) discard;
        gl_FragColor = vec4(applyFog(col, vP), 1.0);
      }`,
  });
}

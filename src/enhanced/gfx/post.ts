import * as THREE from 'three';

/** 描画後の仕上げ：光のにじみ・露出・階調・周辺減光・粒子 */
export class Post {
  readonly scene: THREE.WebGLRenderTarget;
  private readonly chain: THREE.WebGLRenderTarget[] = [];
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly root = new THREE.Scene();
  private readonly down: THREE.ShaderMaterial;
  private readonly up: THREE.ShaderMaterial;
  private readonly final: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer, samples: number, private readonly levels = 6) {
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: true });
    for (let i = 0; i < levels; i++) this.chain.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const base = { vertexShader, depthTest: false, depthWrite: false };
    this.down = new THREE.ShaderMaterial({
      ...base,
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
        vec3 s(float x, float y) {
          vec3 c = min(texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb, vec3(24.0));
          // 1 段目は明るい点のちらつきを抑える重みを付ける
          return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : c;
        }
        void main() {
          vec3 a = s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
          vec3 b = s(-2.0, -2.0) + s(2.0, -2.0) + s(-2.0, 2.0) + s(2.0, 2.0);
          vec3 c = s(-2.0, 0.0) + s(2.0, 0.0) + s(0.0, -2.0) + s(0.0, 2.0);
          vec3 o = a * 0.125 + b * 0.03125 + c * 0.0625 + s(0.0, 0.0) * 0.125;
          gl_FragColor = vec4(max(o, vec3(0.0)), 1.0);
        }`,
    });
    this.up = new THREE.ShaderMaterial({
      ...base,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
        vec3 s(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uTexel).rgb; }
        void main() {
          vec3 o = s(0.0, 0.0) * 4.0 + (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0)) * 2.0 + s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0);
          gl_FragColor = vec4(o / 16.0 * uGain, 1.0);
        }`,
    });
    this.final = new THREE.ShaderMaterial({
      ...base,
      uniforms: { tMap: { value: null }, tBloom: { value: null }, uTime: { value: 0 }, uExposure: { value: 1 }, uAspect: { value: 1 }, uFade: { value: 0 } },
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform sampler2D tBloom; uniform float uTime; uniform float uExposure; uniform float uAspect; uniform float uFade;
        varying vec2 vUv;
        // ACES 近似（Narkowicz）。明るい灯りが白へ滑らかに飛ぶよう、輝度と色別を混ぜる
        vec3 curve(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        void main() {
          vec3 c = texture2D(tMap, vUv).rgb;
          vec3 b = texture2D(tBloom, vUv).rgb;
          c = mix(c, b, 0.075) + b * 0.035;
          c *= uExposure;
          vec2 q = (vUv - 0.5) * vec2(mix(1.0, uAspect, 0.35), 1.0);
          c *= 1.0 - smoothstep(0.32, 1.02, length(q)) * 0.62;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          vec3 byLum = c * (curve(vec3(l)).r / max(l, 1e-4));
          c = mix(curve(c), clamp(byLum, 0.0, 1.0), 0.28);
          // 影をわずかに青く、明部をわずかに暖かく
          float t = dot(c, vec3(0.3, 0.6, 0.1));
          c = mix(c, c * vec3(0.92, 0.99, 1.13), (1.0 - smoothstep(0.0, 0.42, t)) * 0.8);
          c = mix(c, c * vec3(1.03, 1.0, 0.955), smoothstep(0.35, 0.95, t));
          c = pow(c, vec3(1.0 / 2.2));
          c += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.020;
          c *= 1.0 - uFade;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g, this.final);
    this.quad.frustumCulled = false;
    this.root.add(this.quad);
  }

  setSize(w: number, h: number): void {
    this.scene.setSize(w, h);
    let x = w;
    let y = h;
    for (const t of this.chain) {
      x = Math.max(2, Math.floor(x / 2));
      y = Math.max(2, Math.floor(y / 2));
      t.setSize(x, y);
    }
    this.final.uniforms.uAspect!.value = w / h;
  }

  private pass(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.root, this.camera);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number, exposure: number, fade: number): void {
    const r = this.renderer;
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, camera);
    let source = this.scene;
    this.chain.forEach((t, i) => {
      this.down.uniforms.tMap!.value = source.texture;
      this.down.uniforms.uTexel!.value.set(1 / source.width, 1 / source.height);
      this.down.uniforms.uFirst!.value = i === 0 ? 1 : 0;
      this.pass(this.down, t);
      source = t;
    });
    r.autoClear = false;
    for (let i = this.levels - 1; i > 0; i--) {
      const from = this.chain[i]!;
      this.up.uniforms.tMap!.value = from.texture;
      this.up.uniforms.uTexel!.value.set(1 / from.width, 1 / from.height);
      this.up.uniforms.uGain!.value = 0.92;
      this.pass(this.up, this.chain[i - 1]!);
    }
    r.autoClear = true;
    this.final.uniforms.tMap!.value = this.scene.texture;
    this.final.uniforms.tBloom!.value = this.chain[0]!.texture;
    this.final.uniforms.uTime!.value = time;
    this.final.uniforms.uExposure!.value = exposure;
    this.final.uniforms.uFade!.value = fade;
    this.pass(this.final, null);
  }
}

import { clamp, damp, smoothstep } from './core/noise';

/** すべて合成音。最初の操作があるまで鳴らさない（ブラウザの決まりに合わせる） */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private hall!: ConvolverNode;
  private engine!: { a: OscillatorNode; b: OscillatorNode; c: OscillatorNode; filter: BiquadFilterNode; gain: GainNode; wobble: OscillatorNode };
  private snow!: { filter: BiquadFilterNode; gain: GainNode };
  private wind!: { filter: BiquadFilterNode; gain: GainNode };
  private crunch!: { source: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode };
  private glide!: { filter: BiquadFilterNode; gain: GainNode };
  private river!: GainNode;
  private rpm = 0.2;
  private nextNote = 0;
  private step = 0;
  /** 0〜1。灯した割合。増えるほど伴奏が重なる */
  progress = 0;
  private gear = 0;
  private shift = 0;
  muted: boolean;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  start(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(limiter);
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, ctx.currentTime, 0.6);

    // 雪の町の、やわらかく短い残響
    this.hall = ctx.createConvolver();
    const len = ctx.sampleRate * 2.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.42 * (i / len));
        d[i] = lp * (1 - i / len) ** 3.2;
      }
    }
    this.hall.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.hall.connect(wet).connect(this.master);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const n = noise.getChannelData(0);
    for (let i = 0; i < n.length; i++) n[i] = Math.random() * 2 - 1;
    const bed = (type: BiquadFilterType, freq: number, q: number): { filter: BiquadFilterNode; gain: GainNode } => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start(0, Math.random() * 2);
      return { filter, gain };
    };
    this.snow = bed('bandpass', 900, 0.7);
    this.wind = bed('lowpass', 320, 0.3);
    this.river = bed('bandpass', 620, 0.45).gain;

    // 氷の上を滑る、薄く高い「シャー」
    this.glide = bed('bandpass', 3000, 2.4);
    this.crunch = this.makeCrunch(ctx);

    // 2 気筒の小さなエンジン
    const osc = (type: OscillatorType, detune: number): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = detune;
      o.start();
      return o;
    };
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.2;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const a = osc('sawtooth', 0);
    const b = osc('square', 9);
    const c = osc('triangle', -5);
    const mix = (o: OscillatorNode, g: number): void => {
      const x = ctx.createGain();
      x.gain.value = g;
      o.connect(x).connect(filter);
    };
    mix(a, 0.4);
    mix(b, 0.22);
    mix(c, 0.8);
    // 回転のばらつきを音量の揺れとして加え、「トトト」という感じを出す
    const wobble = osc('sine', 0);
    const depth = ctx.createGain();
    depth.gain.value = 0.4;
    const am = ctx.createGain();
    am.gain.value = 0.7;
    wobble.connect(depth).connect(am.gain);
    filter.connect(am).connect(gain).connect(this.master);
    this.engine = { a, b, c, filter, gain, wobble };
    this.nextNote = ctx.currentTime + 1.5;
  }

  /** 新雪を踏みしめる「ザクザク」。雪の粒がつぶれる短い音を、不ぞろいな間隔で並べて繰り返す */
  private makeCrunch(ctx: AudioContext): Sound['crunch'] {
    const rate = ctx.sampleRate;
    const n = Math.floor(rate * 2.2);
    const buffer = ctx.createBuffer(1, n, rate);
    const d = buffer.getChannelData(0);
    const beat = 0.11;
    for (let t = 0; t < 2.2 - beat; t += beat) {
      const from = t + (Math.random() - 0.5) * 0.02;
      const loud = 0.6 + Math.random() * 0.4;
      // 1 歩ぶんは、細かなつぶれる音の集まり
      for (let k = 0; k < 14; k++) {
        const at = Math.floor(Math.max(0, from + Math.random() ** 1.5 * 0.075) * rate);
        const len = Math.floor((0.002 + Math.random() * 0.007) * rate);
        const a = loud * (0.3 + Math.random() * 0.7);
        for (let i = 0; i < len && at + i < n; i++) d[at + i]! += (Math.random() * 2 - 1) * a * (1 - i / len) ** 2;
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.master);
    source.start();
    return { source, filter, gain };
  }

  toggle(): boolean {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.12);
    return this.muted;
  }

  suspend(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  update(s: { speed: number; throttle: number; slip: number; plow: number; powder: number; ice: number; river: number }, dt: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    // 4 段変速の回転数。変速の瞬間に回転が落ちる
    const gears = [5.2, 9.8, 15, 23];
    const gear = Math.max(0, gears.findIndex((g) => s.speed < g));
    if (gear !== this.gear) {
      this.gear = gear;
      this.shift = 1;
    }
    this.shift *= Math.exp(-dt * 9);
    const lo = gear > 0 ? gears[gear - 1]! * 0.62 : 0;
    const target = clamp((s.speed - lo) / (gears[gear]! - lo), 0, 1) * 0.72 + 0.18 + s.throttle * 0.1;
    this.rpm += (target - this.rpm) * damp(7, dt);
    const f = 26 + this.rpm * 92;
    const e = this.engine;
    e.a.frequency.setTargetAtTime(f, t, 0.03);
    e.b.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    e.c.frequency.setTargetAtTime(f, t, 0.03);
    e.wobble.frequency.setTargetAtTime(f * 0.25, t, 0.03);
    e.filter.frequency.setTargetAtTime(180 + this.rpm * 520 + s.throttle * 380, t, 0.06);
    e.gain.gain.setTargetAtTime((0.055 + this.rpm * 0.055 + s.throttle * 0.045) * (1 - 0.65 * this.shift), t, 0.07);
    const roll = smoothstep(0.4, 14, s.speed);
    // 路面で走行音が入れ替わる：圧雪はザー、新雪は低いザクザク、氷は薄いシャー
    this.snow.gain.gain.setTargetAtTime((roll * 0.05 + s.slip * 0.13) * (1 - 0.75 * s.ice) + s.powder * roll * 0.07 + s.plow * roll * 0.3, t, 0.05);
    this.crunch.gain.gain.setTargetAtTime(s.powder * smoothstep(0.3, 6, s.speed) * (0.34 + s.slip * 0.16), t, 0.06);
    this.crunch.source.playbackRate.setTargetAtTime(0.7 + Math.min(s.speed, 16) * 0.045, t, 0.1);
    this.crunch.filter.frequency.setTargetAtTime(900 + s.speed * 35 + s.slip * 300, t, 0.08);
    this.glide.gain.gain.setTargetAtTime(s.ice * roll * (0.025 + s.slip * 0.09), t, 0.06);
    this.glide.filter.frequency.setTargetAtTime(2500 + s.speed * 70, t, 0.1);
    this.snow.filter.frequency.setTargetAtTime(520 + s.speed * 60 - s.plow * 260 - s.powder * 200, t, 0.08);
    this.wind.gain.gain.setTargetAtTime(0.035 + 0.02 * Math.sin(t * 0.37) + roll * 0.11, t, 0.2);
    this.river.gain.setTargetAtTime(s.river * 0.035, t, 0.3);
    this.music(t);
  }

  /** ときどき鳴る、オルゴールのような短い旋律（ヨナ抜き音階） */
  private music(t: number): void {
    if (t < this.nextNote) return;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19];
    const phrase = [4, 5, 7, 5, 4, 2, 1, 2, 4, 3, 2, 0, 1, 2, 4, 2, 5, 7, 8, 7, 5, 4, 5, 2, 1, 0, 2, 1, 0, -1, -1, -1];
    const i = this.step % phrase.length;
    const beat = 0.62;
    const p = phrase[i]!;
    if (p >= 0) this.bell(t + 0.02, 392 * 2 ** (scale[p]! / 12), 0.045 + 0.018 * Math.sin(i * 0.8) + (i % 4 === 0 ? 0.012 : 0), 2.4);
    // 灯りが増えると、高い和音と、ゆれる低音が順に加わる
    if (this.progress >= 0.33 && i % 2 === 1 && p >= 0) this.bell(t + 0.02 + beat / 2, 784 * 2 ** (scale[Math.max(0, p - 2)]! / 12), 0.018, 1.6);
    if (this.progress >= 0.75 && i % 8 === 4) for (const k of [0, 4, 7]) this.bell(t + 0.02 + k * 0.012, 196 * 2 ** (([0, 9, 5, 7][Math.floor(i / 4) % 4]! + k) / 12), 0.03, 3.8);
    if (i % 4 === 0) this.bell(t + 0.02, 98 * 2 ** ([0, 9, 5, 7][Math.floor(i / 4) % 4]! / 12), 0.06, 3.4);
    this.step++;
    this.nextNote = t + beat * (i % 16 === 15 ? 5 : 1);
  }

  private bell(t: number, freq: number, level: number, decay: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(this.hall);
    g.connect(this.master);
    for (const [ratio, amp] of [[1, 1], [2.01, 0.28], [5.4, 0.07]] as const) {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      a.gain.value = amp;
      o.frequency.value = freq * ratio;
      o.connect(a).connect(g);
      o.start(t);
      o.stop(t + decay);
    }
  }

  chime(count: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const root = 523 * 2 ** (([0, 2, 4, 7, 9][count % 5]!) / 12);
    [1, 1.5, 2, 3].forEach((r, i) => this.bell(t + i * 0.09, root * r, 0.11, 2.8));
  }

  thud(force: number): void {
    this.burst(this.ctx?.currentTime ?? 0, clamp(force / 9, 0.05, 0.6), 190, 0.22);
  }

  firework(size: number): void {
    if (!this.ctx) return;
    // 光ってから少し遅れて届く
    const t = this.ctx.currentTime + 0.42;
    this.burst(t, 0.42 + size * 0.006, 130, 1.5);
    for (let i = 0; i < 16; i++) this.burst(t + 1.1 + Math.random() * 1.1, 0.025, 4200, 0.05);
  }

  private burst(t: number, level: number, freq: number, decay: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    const n = Math.floor(ctx.sampleRate * decay);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2.4;
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = freq > 1000 ? 'highpass' : 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = level * (freq > 1000 ? 1 : 2.2);
    src.connect(f).connect(g);
    g.connect(this.master);
    g.connect(this.hall);
    src.start(t);
  }
}

import { describe, expect, it } from 'vitest';
import { slipAngle, spawnAt, stepVehicle, type DriveInput, type Ground, type VehicleState } from '../../src/polished/core/vehicle';
import { roads, type SurfaceType } from '../../src/polished/core/world';

const TYPES: readonly SurfaceType[] = ['packed', 'powder', 'ice'];

/** どこまでも平らで壁のない、路面が一種類だけの試験場 */
const pad = (type: SurfaceType): Ground => ({
  hit: () => ({ edge: -99, roadEdge: -99, center: 0, height: 0, bridge: false, tx: 1, tz: 0, s: 0, road: roads[0]!, open: false }),
  height: () => 0,
  surface: () => ({ type, powder: +(type === 'powder'), ice: +(type === 'ice') }),
});

const start = (vf: number, type: SurfaceType): VehicleState => ({
  ...spawnAt(0),
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  vf,
  surface: type,
  powder: +(type === 'powder'),
  ice: +(type === 'ice'),
});

type Driver = (t: number, v: VehicleState) => DriveInput;

const input = (steer: number, throttle = 0, brake = 0): DriveInput => ({ steer, throttle, brake });

const sim = (v: VehicleState, type: SurfaceType, seconds: number, drive: Driver, each?: (t: number) => void, fps = 60): VehicleState => {
  const ground = pad(type);
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    stepVehicle(v, drive(i / fps, v), 1 / fps, ground);
    each?.((i + 1) / fps);
  }
  return v;
};

const peakSlip = (vf: number, type: SurfaceType, seconds: number, drive: Driver): number => {
  const v = start(vf, type);
  let peak = 0;
  sim(v, type, seconds, drive, () => (peak = Math.max(peak, Math.abs(slipAngle(v)))));
  return peak;
};

/** ブレーキをちょんと踏みながら切り、そのあとアクセル */
const flick = (side: number): Driver => (t) => input(side, t > 0.4 ? 1 : 0, t < 0.35 ? 1 : 0);

describe('drift', () => {
  it('13m/s でブレーキをちょんと踏んで切ると、後輪が流れる', () => {
    expect(peakSlip(13, 'packed', 2, flick(1))).toBeGreaterThan(0.25);
  });

  it('11m/s でアクセルを踏んだまま大きく切ると流れる', () => {
    expect(peakSlip(11, 'packed', 3, () => input(1, 1))).toBeGreaterThan(0.25);
  });

  it.each(TYPES)('%s：低速（5m/s）の全切りは流れず、よく曲がる', (type) => {
    const v = start(5, type);
    let peak = 0;
    sim(v, type, 2, (_, c) => input(1, c.vf < 5 ? 0.5 : 0), () => (peak = Math.max(peak, Math.abs(slipAngle(v)))));
    expect(peak).toBeLessThan(0.25);
    expect(v.yaw).toBeGreaterThan(type === 'ice' ? 0.7 : 1.2);
  });

  it('逆ハンドルとアクセルで、流れた角度を 3 秒保てる', () => {
    const v = start(13, 'packed');
    let min = Infinity;
    let max = 0;
    sim(
      v,
      'packed',
      5,
      (t, c) => (t < 0.6 ? input(1, 0, t < 0.35 ? 1 : 0) : input(Math.max(-1, Math.min(1, (0.6 + slipAngle(c)) * 1.6)), 1)),
      (t) => {
        if (t < 1.5 || t > 4.5) return;
        const a = Math.abs(slipAngle(v));
        min = Math.min(min, a);
        max = Math.max(max, a);
      },
    );
    expect(min).toBeGreaterThan(0.25);
    expect(max).toBeLessThan(0.8);
  });

  it('圧雪では、逆ハンドル全開で約 2 秒以内に立て直せる', () => {
    const v = sim(start(13, 'packed'), 'packed', 1.2, flick(1));
    expect(Math.abs(slipAngle(v))).toBeGreaterThan(0.25);
    let settled = Infinity;
    sim(v, 'packed', 2.2, () => input(-1, 1), (t) => {
      if (settled === Infinity && Math.abs(slipAngle(v)) < 0.12) settled = t;
    });
    expect(settled).toBeLessThanOrEqual(2);
  });

  it.each(TYPES)('%s：全切りとアクセルを 8 秒続けてもスピンしない', (type) => {
    for (const vf of [8, 13, 18]) {
      for (const side of [1, -1]) {
        expect(peakSlip(vf, type, 8, () => input(side, 1)), `vf=${vf} side=${side}`).toBeLessThanOrEqual(1);
        expect(peakSlip(vf, type, 8, flick(side)), `flick vf=${vf} side=${side}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('氷では、圧雪の 1.8 倍以上の制動距離になる', () => {
    const distance = (type: SurfaceType): number => {
      const v = start(12, type);
      for (let i = 0; i < 1200 && v.vf > 0.4; i++) stepVehicle(v, input(0, 0, 1), 1 / 60, pad(type));
      expect(v.vf).toBeLessThanOrEqual(0.4);
      return v.x;
    };
    expect(distance('ice') / distance('packed')).toBeGreaterThanOrEqual(1.8);
  });

  it('新雪の最高速は圧雪よりはっきり低い', () => {
    const top = (type: SurfaceType): number => sim(start(0, type), type, 20, () => input(0, 1)).vf;
    expect(top('powder')).toBeLessThan(top('packed') * 0.85);
  });

  it('定常の横加速度は 圧雪 > 新雪 > 氷', () => {
    const grip = (type: SurfaceType): number => {
      let peak = 0;
      for (const steer of [0.3, 0.6, 1]) {
        const v = start(10, type);
        let sum = 0;
        let n = 0;
        sim(v, type, 4, (_, c) => input(steer, c.vf < 10 ? 1 : 0), (t) => {
          if (t <= 2) return;
          sum += Math.abs(v.yawRate) * Math.hypot(v.vf, v.vl);
          n++;
        });
        peak = Math.max(peak, sum / n);
      }
      return peak;
    };
    const [packed, powder, ice] = TYPES.map(grip);
    expect(packed).toBeGreaterThan(powder!);
    expect(powder).toBeGreaterThan(ice!);
  });

  it.each(TYPES)('%s：左右で同じ動きになる', (type) => {
    const a = sim(start(13, type), type, 4, flick(1));
    const b = sim(start(13, type), type, 4, flick(-1));
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(-a.z, 6);
    expect(b.yaw).toBeCloseTo(-a.yaw, 6);
    expect(slipAngle(b)).toBeCloseTo(-slipAngle(a), 6);
  });

  it('30fps と 120fps でドリフトの結果がほぼ同じ', () => {
    // 入力の切り替わりが両方の更新の境目に乗る時刻にする
    const drive: Driver = (t) => input(1, t >= 0.4 ? 1 : 0, t < 0.4 ? 1 : 0);
    const run = (fps: number): { v: VehicleState; peak: number } => {
      const v = start(13, 'packed');
      let peak = 0;
      sim(v, 'packed', 3, drive, () => (peak = Math.max(peak, Math.abs(slipAngle(v)))), fps);
      return { v, peak };
    };
    const a = run(30);
    const b = run(120);
    expect(Math.abs(a.peak - b.peak)).toBeLessThan(0.05);
    expect(Math.hypot(a.v.x - b.v.x, a.v.z - b.v.z)).toBeLessThan(1);
    expect(Math.abs(a.v.yaw - b.v.yaw)).toBeLessThan(0.15);
  });

  it.each(TYPES)('%s：ハンドルを深く切るほど、段階的に深く流れる', (type) => {
    const angle = (steer: number): number => Math.abs(slipAngle(sim(start(13, type), type, 4, () => input(steer, 1))));
    const [half, most, full] = [angle(0.5), angle(0.7), angle(1)];
    const step = 0.1;
    expect(half).toBeGreaterThan(0.15);
    expect(most).toBeGreaterThan(half + step);
    expect(full).toBeGreaterThan(most + step);
  });

  it.each(TYPES)('%s：流れていても、ハンドルを戻せば 1.5 秒以内に立ち直る', (type) => {
    const v = sim(start(13, type), type, 1.5, flick(1));
    expect(Math.abs(slipAngle(v))).toBeGreaterThan(0.4);
    sim(v, type, 1.5, () => input(0, 1));
    expect(Math.abs(slipAngle(v))).toBeLessThan(0.17);
  });
});

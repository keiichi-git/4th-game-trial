import type { Lantern } from './core/town';
import { formatTime, type Quest } from './core/quest';
import { riverZ, roads, snowFields, type SurfaceType } from './core/world';

/** 画面の文字と小さな地図 */
export class Hud {
  private readonly map: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly paths: Path2D[];
  private readonly river = new Path2D();
  private speed = -1;
  private surface: SurfaceType = 'packed';
  private toastTimer = 0;
  private charge = 0;

  constructor(private readonly root: HTMLElement) {
    this.map = this.el<HTMLCanvasElement>('.map');
    this.ctx = this.map.getContext('2d')!;
    this.paths = roads.map((r) => {
      const p = new Path2D();
      r.samples.forEach((s, i) => (i ? p.lineTo(s.x, s.z) : p.moveTo(s.x, s.z)));
      return p;
    });
    for (let x = -340; x <= 340; x += 10) this.river.lineTo(x, riverZ(x));
  }

  private el<T extends HTMLElement>(s: string): T {
    const e = this.root.querySelector<T>(s);
    if (!e) throw new Error(`${s} がありません`);
    return e;
  }

  ready(): void {
    this.root.classList.add('ready');
  }

  fail(message: string): void {
    this.el('.boot p').textContent = message;
    this.el('.bar').remove();
  }

  started(): void {
    this.root.classList.add('driving');
  }

  setSpeed(kmh: number): void {
    const v = Math.round(kmh);
    if (v === this.speed) return;
    this.speed = v;
    this.el('.speed b').textContent = String(v);
  }

  /** ふだんの圧雪では何も出さず、手触りが変わる所だけ名前を添える */
  setSurface(type: SurfaceType): void {
    if (type === this.surface) return;
    this.surface = type;
    const e = this.el('.surface');
    e.classList.toggle('show', type !== 'packed');
    if (type !== 'packed') {
      e.textContent = type === 'powder' ? '新雪' : 'アイスバーン';
      e.classList.toggle('ice', type === 'ice');
    }
  }

  setQuest(q: Quest): void {
    this.el('.count b').textContent = String(q.count);
    this.el('.count i').textContent = `/${q.lit.length}`;
  }

  setMuted(muted: boolean): void {
    const b = this.el('[data-action="sound"]');
    b.classList.toggle('off', muted);
    b.setAttribute('aria-pressed', String(!muted));
  }

  toast(text: string, ms = 2600): void {
    const t = this.el('.toast');
    t.textContent = text;
    t.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
  }

  finale(time: number, best: number | undefined): void {
    this.el('.finale .time').textContent = formatTime(time);
    this.el('.finale .best').textContent = best !== undefined && best < time ? `これまでの最短 ${formatTime(best)}` : '最短記録です';
    this.root.classList.add('done');
  }

  closeFinale(): void {
    this.root.classList.remove('done');
  }

  /** 火が移る間だけ出る小さな輪（0〜1、0 で消える） */
  setCharge(ratio: number): void {
    const value = Math.round(ratio * 100);
    if (value === this.charge) return;
    this.charge = value;
    const e = this.el('.charge');
    e.classList.toggle('show', value > 0);
    if (value > 0) e.style.setProperty('--p', `${value}%`);
  }

  /** 進行方向を上にした地図。まだ灯っていないかまくらは輪郭だけ */
  drawMap(x: number, z: number, yaw: number, lanterns: readonly Lantern[], lit: readonly boolean[], time: number): void {
    const size = this.map.clientWidth;
    if (!size) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.map.width !== Math.round(size * dpr)) this.map.width = this.map.height = Math.round(size * dpr);
    const g = this.ctx;
    const R = this.map.width / 2;
    const scale = this.map.width / 210;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, R * 2, R * 2);
    g.save();
    g.beginPath();
    g.arc(R, R, R, 0, 7);
    g.clip();
    g.fillStyle = 'rgba(12,20,38,0.58)';
    g.fillRect(0, 0, R * 2, R * 2);
    g.translate(R, R * 1.14);
    g.scale(scale, scale);
    g.rotate(yaw - Math.PI / 2);
    g.translate(-x, -z);
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = 'rgba(92,140,190,0.5)';
    g.lineWidth = 7;
    g.stroke(this.river);
    // 走れる雪原は、道とつながった淡い広がりで示す
    g.strokeStyle = 'rgba(158,196,244,0.62)';
    for (const f of snowFields) {
      g.lineWidth = f.r * 2;
      g.beginPath();
      g.moveTo(f.ax, f.az);
      g.lineTo(f.bx, f.bz);
      g.stroke();
    }
    g.strokeStyle = 'rgba(232,240,252,0.88)';
    g.lineWidth = 5;
    for (const p of this.paths) g.stroke(p);
    g.restore();
    const c = Math.cos(yaw - Math.PI / 2);
    const s = Math.sin(yaw - Math.PI / 2);
    lanterns.forEach((l, i) => {
      const dx = (l.x - x) * scale;
      const dz = (l.z - z) * scale;
      let px = R + dx * c - dz * s;
      let py = R * 1.14 + dx * s + dz * c;
      const far = Math.hypot(px - R, py - R);
      const limit = R - 6 * dpr;
      if (far > limit) {
        if (lit[i]) return;
        // 地図の外は縁に小さく示す
        px = R + ((px - R) / far) * limit;
        py = R + ((py - R) / far) * limit;
      }
      g.beginPath();
      g.arc(px, py, (far > limit ? 2.4 : 4) * dpr, 0, 7);
      if (lit[i]) {
        g.fillStyle = '#ffb454';
        g.fill();
      } else {
        g.fillStyle = `rgba(255,170,80,${0.25 + 0.2 * Math.sin(time * 3 + i)})`;
        g.fill();
        g.strokeStyle = '#ffc884';
        g.lineWidth = 1.3 * dpr;
        g.stroke();
      }
    });
    g.setTransform(dpr, 0, 0, dpr, R, R * 1.14);
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(180,40,24,0.95)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(0, -7);
    g.lineTo(5, 5);
    g.lineTo(0, 2.4);
    g.lineTo(-5, 5);
    g.closePath();
    g.fill();
    g.stroke();
  }
}

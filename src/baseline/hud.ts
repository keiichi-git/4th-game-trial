import { collectedCount, type GameState } from './core/game';
import { ROAD_END, ROAD_LINES, ROAD_WIDTH, WORLD_HALF } from './core/town';
import { forwardSpeed } from './core/vehicle';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const formatTime = (sec: number): string =>
  `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export class Hud {
  private readonly kmh = el('kmh');
  private readonly count = el('count');
  private readonly time = el('time');
  private readonly help = el('help');
  private readonly messageEl = el('message');
  private readonly map = el<HTMLCanvasElement>('map');
  private readonly ctx = this.map.getContext('2d')!;
  private messageTimer = 0;

  setTouch(on: boolean): void {
    document.body.classList.toggle('touch', on);
    this.help.textContent = on
      ? '光る雪の結晶を 12 個集めよう'
      : '光る雪の結晶を 12 個集めよう\u3000 矢印 / WASD：運転\u3000 C：視点\u3000 R：スタートへ戻る';
  }

  hideHelp(): void { this.help.classList.add('hide'); }

  /** seconds = 0 で出したままにする */
  message(text: string, seconds: number): void {
    this.messageEl.textContent = text;
    this.messageEl.classList.add('show');
    this.messageTimer = seconds || Infinity;
  }

  clearMessage(): void { this.messageTimer = 0; this.messageEl.classList.remove('show'); }

  update(game: GameState, dt: number): void {
    this.messageTimer -= dt;
    if (this.messageTimer <= 0) this.messageEl.classList.remove('show');
    this.kmh.textContent = String(Math.round(Math.abs(forwardSpeed(game.vehicle)) * 3.6));
    this.count.textContent = `結晶 ${collectedCount(game)} / ${game.collected.length}`;
    this.time.textContent = formatTime(game.time);
    this.drawMap(game);
  }

  private drawMap(game: GameState): void {
    const { ctx } = this;
    const size = this.map.width;
    const k = size / (WORLD_HALF * 2);
    // スタート時の進行方向（+z）が上になるように描く。このとき +x は左になる
    const px = (x: number) => (WORLD_HALF - x) * k;
    const py = (z: number) => (WORLD_HALF - z) * k;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(16, 26, 56, 0.72)';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#7f92c4';
    ctx.lineWidth = ROAD_WIDTH * k * 0.7;
    ctx.beginPath();
    for (const r of ROAD_LINES) {
      ctx.moveTo(px(r), py(-ROAD_END)); ctx.lineTo(px(r), py(ROAD_END));
      ctx.moveTo(px(-ROAD_END), py(r)); ctx.lineTo(px(ROAD_END), py(r));
    }
    ctx.stroke();

    ctx.fillStyle = '#8ff1ff';
    game.town.crystals.forEach((c, i) => {
      if (game.collected[i]) return;
      ctx.beginPath();
      ctx.arc(px(c.x), py(c.z), 6, 0, Math.PI * 2);
      ctx.fill();
    });

    const { x, z, heading } = game.vehicle;
    ctx.save();
    ctx.translate(px(x), py(z));
    ctx.rotate(-heading);
    ctx.fillStyle = '#ff6a52';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(8, 9); ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

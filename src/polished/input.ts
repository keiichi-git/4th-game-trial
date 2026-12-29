import { clamp, damp } from './core/noise';
import type { DriveInput } from './core/vehicle';

export type Action = 'camera' | 'reset' | 'sound' | 'again' | 'continue';

const KEYS: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
};
const ACTIONS: Record<string, Action> = { KeyC: 'camera', KeyR: 'reset', KeyM: 'sound', Enter: 'again', Escape: 'continue' };

type Pedal = 'gas' | 'brake';

/** キーボードとタッチを、同じ DriveInput にまとめる */
export class Input {
  private held = new Set<string>();
  private touchSteer = 0;
  /** 右側のペダルに触れている指と、今踏んでいるペダル */
  private readonly feet = new Map<number, Pedal>();
  private showPedals: () => void = () => {};
  private dropSteer: () => void = () => {};
  private smooth = 0;
  readonly drive: DriveInput = { steer: 0, throttle: 0, brake: 0 };
  onAction: (a: Action) => void = () => {};
  /** 最初の操作（音の再生許可に使う） */
  onGesture: () => void = () => {};

  constructor(private readonly root: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.onGesture();
      const key = KEYS[e.code];
      if (key) {
        this.held.add(key);
        e.preventDefault();
      } else if (!e.repeat && ACTIONS[e.code]) this.onAction(ACTIONS[e.code]!);
    });
    window.addEventListener('keyup', (e) => {
      const key = KEYS[e.code];
      if (key) this.held.delete(key);
    });
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => this.release());
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') document.documentElement.classList.add('touch');
      this.onGesture();
    }, { passive: true });
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    this.bindSteer(this.find('.zone'), this.find('.steer'));
    this.bindPedals(this.find('.brake'), this.find('.gas'));
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
      b.addEventListener('click', () => {
        this.onAction(b.dataset.action as Action);
        b.blur();
      });
    }
  }

  private find(selector: string): HTMLElement {
    const el = this.root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`${selector} がありません`);
    return el;
  }

  /** 触れている指をすべて離したことにする。操作パッドを隠すときは指を離した合図が届かないので、必ず呼ぶ */
  release(): void {
    this.held.clear();
    this.feet.clear();
    this.showPedals();
    this.dropSteer();
  }

  /** 画面左側のどこでも、触れた所を中心に左右へなぞって曲がる。パッドは指の位置へついてくる */
  private bindSteer(zone: HTMLElement, pad: HTMLElement): void {
    const knob = pad.querySelector<HTMLElement>('.knob')!;
    const REACH = 58;
    let id: number | null = null;
    let origin = 0;
    const move = (e: PointerEvent): void => {
      const raw = (e.clientX - origin) / REACH;
      // 大きくなぞったら中心もついてくるので、すぐに切り返せる
      if (Math.abs(raw) > 1.15) origin = e.clientX - Math.sign(raw) * REACH * 1.15;
      const v = clamp(raw, -1, 1);
      this.touchSteer = -Math.sign(v) * Math.max(0, (Math.abs(v) - 0.06) / 0.94);
      knob.style.transform = `translateX(${v * 50}px)`;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      zone.setPointerCapture(id);
      const r = pad.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const inside = Math.abs(e.clientX - cx) < r.width / 2 && Math.abs(e.clientY - cy) < r.height / 2;
      // パッドの矢印を直接押したときは、その向きにすぐ曲がる
      origin = inside ? cx : e.clientX;
      if (!inside) pad.style.transform = `translate(${Math.max(e.clientX - cx, 0)}px, ${e.clientY - cy}px)`;
      pad.classList.add('on');
      move(e);
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) move(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === id) this.dropSteer();
    };
    this.dropSteer = () => {
      id = null;
      this.touchSteer = 0;
      knob.style.transform = pad.style.transform = '';
      pad.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private pressed(pedal: Pedal): boolean {
    for (const p of this.feet.values()) if (p === pedal) return true;
    return false;
  }

  /** ブレーキとアクセルは並んだひと組として扱い、押したまま指を滑らせると踏み替わる。2 本の指なら同時に踏める */
  private bindPedals(brake: HTMLElement, gas: HTMLElement): void {
    this.showPedals = () => {
      brake.classList.toggle('on', this.pressed('brake'));
      gas.classList.toggle('on', this.pressed('gas'));
    };
    const place = (e: PointerEvent): void => {
      // 2 つのボタンのすき間の真ん中を境目にする
      const border = (brake.getBoundingClientRect().right + gas.getBoundingClientRect().left) / 2;
      this.feet.set(e.pointerId, e.clientX < border ? 'brake' : 'gas');
      this.showPedals();
    };
    const lift = (e: PointerEvent): void => {
      this.feet.delete(e.pointerId);
      this.showPedals();
    };
    for (const el of [brake, gas]) {
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        place(e);
        e.preventDefault();
      });
      el.addEventListener('pointermove', (e) => {
        if (this.feet.has(e.pointerId)) place(e);
      });
      el.addEventListener('pointerup', lift);
      el.addEventListener('pointercancel', lift);
    }
  }

  update(dt: number): DriveInput {
    const k = (this.held.has('left') ? 1 : 0) - (this.held.has('right') ? 1 : 0);
    // キーは 0/1 なので、押した瞬間に全開で切れないよう少しならす
    this.smooth += (k - this.smooth) * damp(k === 0 ? 14 : 8, dt);
    this.drive.steer = clamp(this.smooth + this.touchSteer, -1, 1);
    this.drive.throttle = this.held.has('up') || this.pressed('gas') ? 1 : 0;
    this.drive.brake = this.held.has('down') || this.pressed('brake') ? 1 : 0;
    return this.drive;
  }
}

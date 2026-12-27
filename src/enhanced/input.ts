import { clamp, damp } from './core/noise';
import type { DriveInput } from './core/vehicle';

export type Action = 'camera' | 'reset' | 'sound' | 'pause';

const KEYS: Record<string, 'left' | 'right' | 'up' | 'down' | 'hand'> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Space: 'hand',
};
const ACTIONS: Record<string, Action> = { KeyC: 'camera', KeyR: 'reset', KeyM: 'sound' };

/** キーボードとタッチを、同じ DriveInput にまとめる */
export class Input {
  private held = new Set<string>();
  private touchSteer = 0;
  private touch = { gas: false, brake: false };
  private smooth = 0;
  readonly drive: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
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

    this.bindSteer(this.find('.steer'));
    this.bindHold(this.find('.gas'), 'gas');
    this.bindHold(this.find('.brake'), 'brake');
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

  private release(): void {
    this.held.clear();
    this.touch.gas = this.touch.brake = false;
    this.touchSteer = 0;
  }

  /** 左右のパッド：押した位置で切れ角が変わり、指をずらせば連続して調整できる */
  private bindSteer(el: HTMLElement): void {
    const knob = el.querySelector<HTMLElement>('.knob')!;
    let id: number | null = null;
    const move = (e: PointerEvent): void => {
      const r = el.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 2 - 1;
      const v = clamp(x * 1.35, -1, 1);
      this.touchSteer = -Math.sign(v) * Math.max(0, (Math.abs(v) - 0.08) / 0.92);
      knob.style.transform = `translateX(${v * (r.width / 2 - 34)}px)`;
    };
    el.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      el.setPointerCapture(id);
      el.classList.add('on');
      move(e);
      e.preventDefault();
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) move(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = null;
      this.touchSteer = 0;
      knob.style.transform = '';
      el.classList.remove('on');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  private bindHold(el: HTMLElement, key: 'gas' | 'brake'): void {
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.touch[key] = true;
      el.classList.add('on');
      e.preventDefault();
    });
    const end = (): void => {
      this.touch[key] = false;
      el.classList.remove('on');
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  update(dt: number): DriveInput {
    const k = (this.held.has('left') ? 1 : 0) - (this.held.has('right') ? 1 : 0);
    // キーは 0/1 なので、押した瞬間に全開で切れないよう少しならす
    this.smooth += (k - this.smooth) * damp(k === 0 ? 14 : 8, dt);
    this.drive.steer = clamp(this.smooth + this.touchSteer, -1, 1);
    this.drive.throttle = this.held.has('up') || this.touch.gas ? 1 : 0;
    this.drive.brake = this.held.has('down') || this.touch.brake ? 1 : 0;
    this.drive.handbrake = this.held.has('hand');
    return this.drive;
  }
}

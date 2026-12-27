import { clamp, damp } from './core/noise';
import type { DriveInput } from './core/vehicle';

export type Action = 'camera' | 'reset' | 'sound' | 'again' | 'continue';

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
const ACTIONS: Record<string, Action> = { KeyC: 'camera', KeyR: 'reset', KeyM: 'sound', Enter: 'again', Escape: 'continue' };

/** キーボードとタッチを、同じ DriveInput にまとめる */
export class Input {
  private held = new Set<string>();
  private touchSteer = 0;
  private touch = { gas: false, brake: false, hand: false };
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

    this.bindSteer(this.find('.zone'), this.find('.steer'));
    this.bindHold(this.find('.hand'), 'hand');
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
    this.touch.gas = this.touch.brake = this.touch.hand = false;
    this.touchSteer = 0;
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
      if (e.pointerId !== id) return;
      id = null;
      this.touchSteer = 0;
      knob.style.transform = pad.style.transform = '';
      pad.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private bindHold(el: HTMLElement, key: 'gas' | 'brake' | 'hand'): void {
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
    this.drive.handbrake = this.held.has('hand') || this.touch.hand;
    return this.drive;
  }
}

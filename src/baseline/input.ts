import type { DriveInput } from './core/vehicle';

type Control = 'left' | 'right' | 'gas' | 'brake';

const KEYS: Record<string, Control> = {
  ArrowUp: 'gas', KeyW: 'gas',
  ArrowDown: 'brake', KeyS: 'brake', Space: 'brake',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export interface InputActions { camera(): void; reset(): void; firstTouch(): void }

/** キーボードとタッチを 1 つの運転入力にまとめる */
export class InputManager {
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, HTMLElement>();
  private readonly buttons: HTMLElement[];

  constructor(actions: InputActions) {
    this.buttons = [...document.querySelectorAll<HTMLElement>('[data-control]')];

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (KEYS[e.code]) {
        this.keys.add(e.code);
        e.preventDefault();
      } else if (!e.repeat && e.code === 'KeyC') actions.camera();
      else if (!e.repeat && e.code === 'KeyR') actions.reset();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => this.releaseAll());
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') actions.firstTouch();
    });

    for (const button of this.buttons) {
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.pointers.set(e.pointerId, button);
        this.paint();
      });
      // 指を離さず左右やアクセル／ブレーキを行き来できるようにする
      button.addEventListener('pointermove', (e) => {
        if (!this.pointers.has(e.pointerId)) return;
        const over = this.buttons.find((b) => {
          const r = b.getBoundingClientRect();
          return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        });
        if (over) this.pointers.set(e.pointerId, over);
        this.paint();
      });
      const release = (e: PointerEvent) => {
        this.pointers.delete(e.pointerId);
        this.paint();
      };
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);
    }

    const tap = (id: string, fn: () => void) => {
      const el = document.getElementById(id)!;
      el.addEventListener('click', () => {
        fn();
        el.blur(); // Space キーで再度押されないように
      });
    };
    tap('btn-camera', actions.camera);
    tap('btn-reset', actions.reset);
  }

  read(): DriveInput {
    const on = (c: Control) =>
      [...this.keys].some((k) => KEYS[k] === c) ||
      [...this.pointers.values()].some((b) => b.dataset.control === c);
    return {
      throttle: on('brake') ? -1 : on('gas') ? 1 : 0,
      steer: Number(on('right')) - Number(on('left')),
    };
  }

  private paint(): void {
    const active = new Set(this.pointers.values());
    for (const b of this.buttons) b.classList.toggle('on', active.has(b));
  }

  private releaseAll(): void {
    this.keys.clear();
    this.pointers.clear();
    this.paint();
  }
}

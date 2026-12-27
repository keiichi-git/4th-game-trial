import * as THREE from 'three';
import { makeRng, type Rng } from '../core/noise';

/** すべてその場で描くテクスチャ。外部画像は使わない。 */

export const DETAIL = { plain: 0, wood: 1, plaster: 2, kawara: 3, stone: 4, thatch: 5, metal: 6, bark: 7 } as const;
export const INNER = { shoji: 0, shojiVase: 1, shojiPerson: 2, room: 3, shop: 4, curtain: 5, hall: 6, dark: 7, tv: 8, goods: 9 } as const;

/** 窓の手前側（格子や枠）。文字看板は SIGN_BASE 以降に追加していく */
export const FRONT = {
  shojiGrid: 0,
  sash: 1,
  lattice: 2,
  shopDoor: 3,
  curtainSash: 4,
  largeGlass: 5,
  fineLattice: 6,
  vending: 7,
} as const;

type Ctx = CanvasRenderingContext2D;
const MINCHO = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","Noto Serif JP","Noto Serif CJK JP","IPAMincho","IPAGothic",serif';
const GOTHIC = '"Hiragino Sans","Yu Gothic","Noto Sans JP","Noto Sans CJK JP","IPAGothic",sans-serif';

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas が使えません');
  return [c, ctx];
}

class Layers {
  private images: Uint8ClampedArray[] = [];
  constructor(readonly size: number) {}

  add(draw: (g: Ctx, s: number, rng: Rng) => void): number {
    const [, g] = canvas(this.size, this.size);
    draw(g, this.size, makeRng(this.images.length * 101 + 7));
    this.images.push(g.getImageData(0, 0, this.size, this.size).data);
    return this.images.length - 1;
  }

  build(repeat: boolean, anisotropy: number): THREE.DataArrayTexture {
    const bytes = this.size * this.size * 4;
    const all = new Uint8Array(bytes * this.images.length);
    // canvas は上が原点なので、行を反転して v=0 を下にする
    const row = this.size * 4;
    this.images.forEach((img, n) => {
      for (let y = 0; y < this.size; y++) all.set(img.subarray(y * row, (y + 1) * row), n * bytes + (this.size - 1 - y) * row);
    });
    const tex = new THREE.DataArrayTexture(all, this.size, this.size, this.images.length);
    tex.format = THREE.RGBAFormat;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  }
}

const rgba = (r: number, g: number, b: number, a = 1): string => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

/** 質感（中間の灰色が基準。素材の色に掛け合わせる） */
function buildDetail(anisotropy: number): THREE.DataArrayTexture {
  const L = new Layers(512);
  const fill = (g: Ctx, s: number, v: number): void => {
    g.fillStyle = rgba(v, v, v);
    g.fillRect(0, 0, s, s);
  };
  const speckle = (g: Ctx, s: number, rng: Rng, n: number, spread: number, size: number, alpha: number): void => {
    for (let i = 0; i < n; i++) {
      const v = 186 + (rng() - 0.5) * spread;
      g.fillStyle = rgba(v, v, v, alpha);
      const r = size * (0.3 + rng());
      g.beginPath();
      g.ellipse(rng() * s, rng() * s, r, r * (0.5 + rng() * 0.5), rng() * 3, 0, 7);
      g.fill();
    }
  };
  // plain
  L.add((g, s, rng) => {
    fill(g, s, 190);
    speckle(g, s, rng, 500, 24, 14, 0.12);
  });
  // wood：1 枚 = 2m。縦板 10 枚
  L.add((g, s, rng) => {
    const n = 10;
    for (let i = 0; i < n; i++) {
      const w = s / n;
      const base = 168 + rng() * 46;
      g.fillStyle = rgba(base, base * 0.985, base * 0.96);
      g.fillRect(i * w, 0, w, s);
      for (let k = 0; k < 34; k++) {
        const x = i * w + rng() * w;
        g.strokeStyle = rgba(90, 80, 70, 0.05 + rng() * 0.16);
        g.lineWidth = 0.6 + rng() * 1.3;
        g.beginPath();
        g.moveTo(x, 0);
        const wob = (rng() - 0.5) * 7;
        g.bezierCurveTo(x + wob, s * 0.33, x - wob, s * 0.66, x, s);
        g.stroke();
      }
      if (rng() < 0.5) {
        const ky = rng() * s;
        g.fillStyle = rgba(70, 60, 52, 0.5);
        g.beginPath();
        g.ellipse(i * w + w * 0.5, ky, 3, 5, 0, 0, 7);
        g.fill();
      }
      g.fillStyle = rgba(40, 34, 30, 0.85);
      g.fillRect(i * w - 1.3, 0, 2.6, s);
      g.fillStyle = rgba(235, 228, 215, 0.25);
      g.fillRect(i * w + 1.5, 0, 1.2, s);
    }
  });
  // plaster
  L.add((g, s, rng) => {
    fill(g, s, 205);
    speckle(g, s, rng, 900, 34, 22, 0.08);
    for (let i = 0; i < 26; i++) {
      const x = rng() * s;
      const grd = g.createLinearGradient(0, 0, 0, s * (0.3 + rng() * 0.6));
      grd.addColorStop(0, rgba(120, 112, 100, 0.12));
      grd.addColorStop(1, rgba(120, 112, 100, 0));
      g.fillStyle = grd;
      g.fillRect(x, 0, 3 + rng() * 14, s);
    }
  });
  // kawara：1 枚 = 2m
  L.add((g, s) => {
    fill(g, s, 120);
    const n = 8;
    const w = s / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const grd = g.createLinearGradient(i * w, 0, (i + 1) * w, 0);
        grd.addColorStop(0, rgba(70, 72, 78));
        grd.addColorStop(0.3, rgba(215, 218, 226));
        grd.addColorStop(0.75, rgba(140, 143, 150));
        grd.addColorStop(1, rgba(60, 62, 68));
        g.fillStyle = grd;
        g.fillRect(i * w, j * w, w, w);
      }
      g.fillStyle = rgba(25, 26, 30, 0.75);
      g.fillRect(0, j * w, s, 5);
    }
  });
  // stone：石積み 1 枚 = 3m
  L.add((g, s, rng) => {
    fill(g, s, 62);
    const rows = 8;
    const h = s / rows;
    for (let j = 0; j < rows; j++) {
      let x = -rng() * 50;
      while (x < s) {
        const w = 44 + rng() * 60;
        const v = 128 + rng() * 74;
        for (const ox of [0, s, -s]) {
          g.fillStyle = rgba(v, v * 0.985, v * 0.95);
          g.beginPath();
          g.roundRect(x + 3 + ox, j * h + 3 + rng() * 2, w - 6, h - 6, 11);
          g.fill();
          g.fillStyle = rgba(255, 255, 255, 0.1);
          g.beginPath();
          g.roundRect(x + 7 + ox, j * h + 6, w - 15, h * 0.32, 7);
          g.fill();
        }
        x += w;
      }
    }
    speckle(g, s, rng, 900, 130, 5, 0.12);
  });
  // thatch
  L.add((g, s, rng) => {
    fill(g, s, 150);
    for (let i = 0; i < 5200; i++) {
      const v = 90 + rng() * 130;
      g.strokeStyle = rgba(v, v * 0.95, v * 0.85, 0.35);
      const x = rng() * s;
      const y = rng() * s;
      g.lineWidth = 1 + rng();
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rng() - 0.5) * 7, y + 20 + rng() * 30);
      g.stroke();
    }
    for (let j = 0; j < 9; j++) {
      g.fillStyle = rgba(50, 42, 34, 0.25);
      g.fillRect(0, (j / 9) * s, s, 4);
    }
  });
  // metal：金属サイディング
  L.add((g, s, rng) => {
    fill(g, s, 196);
    for (let i = 0; i < 16; i++) {
      const y = (i / 16) * s;
      g.fillStyle = rgba(80, 82, 86, 0.6);
      g.fillRect(0, y, s, 3);
      g.fillStyle = rgba(250, 250, 250, 0.3);
      g.fillRect(0, y + 3, s, 3);
    }
    speckle(g, s, rng, 300, 40, 18, 0.07);
  });
  // bark
  L.add((g, s, rng) => {
    fill(g, s, 150);
    for (let i = 0; i < 700; i++) {
      const v = 70 + rng() * 130;
      g.strokeStyle = rgba(v, v * 0.93, v * 0.86, 0.5);
      g.lineWidth = 1 + rng() * 4;
      const x = rng() * s;
      const y = rng() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (rng() - 0.5) * 14, y + 60 + rng() * 90);
      g.stroke();
    }
  });
  return L.build(true, anisotropy);
}

/** 部屋の中（窓の奥に見える明かり） */
function buildInner(): THREE.DataArrayTexture {
  const L = new Layers(256);
  const glow = (g: Ctx, s: number, x: number, y: number, r: number, inner: string, outer: string): void => {
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, inner);
    grd.addColorStop(1, outer);
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
  };
  const paper = (g: Ctx, s: number, rng: Rng): void => {
    g.fillStyle = '#d98f45';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * (0.35 + rng() * 0.3), s * 0.34, s * 0.75, 'rgba(255,226,165,1)', 'rgba(196,112,44,0.55)');
    const low = g.createLinearGradient(0, s * 0.7, 0, s);
    low.addColorStop(0, 'rgba(110,50,14,0)');
    low.addColorStop(1, 'rgba(110,50,14,0.55)');
    g.fillStyle = low;
    g.fillRect(0, 0, s, s);
  };
  const blurred = (g: Ctx, px: number, draw: () => void): void => {
    g.save();
    g.filter = `blur(${px}px)`;
    draw();
    g.restore();
  };
  L.add((g, s, rng) => paper(g, s, rng));
  L.add((g, s, rng) => {
    paper(g, s, rng);
    blurred(g, 5, () => {
      g.fillStyle = 'rgba(80,34,10,0.6)';
      g.beginPath();
      g.ellipse(s * 0.7, s * 0.86, 16, 30, 0, 0, 7);
      g.fill();
      g.strokeStyle = 'rgba(80,34,10,0.55)';
      g.lineWidth = 5;
      for (const [dx, dy] of [[-30, -95], [12, -112], [38, -74]] as const) {
        g.beginPath();
        g.moveTo(s * 0.7, s * 0.78);
        g.quadraticCurveTo(s * 0.7 + dx * 0.2, s * 0.78 + dy * 0.6, s * 0.7 + dx, s * 0.78 + dy);
        g.stroke();
      }
    });
  });
  L.add((g, s, rng) => {
    paper(g, s, rng);
    blurred(g, 6, () => {
      g.fillStyle = 'rgba(74,30,10,0.62)';
      g.beginPath();
      g.arc(s * 0.38, s * 0.52, 21, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(s * 0.38, s * 0.92, 44, 72, 0, 0, 7);
      g.fill();
    });
  });
  // room：天井灯と家具
  L.add((g, s) => {
    g.fillStyle = '#a8662c';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * 0.5, s * 0.16, s * 0.8, 'rgba(255,232,180,1)', 'rgba(140,80,34,0.4)');
    g.fillStyle = '#5b3014';
    g.fillRect(0, s * 0.8, s, s * 0.2);
    g.fillRect(s * 0.08, s * 0.42, s * 0.2, s * 0.42);
    g.fillStyle = '#7c4a20';
    g.fillRect(s * 0.62, s * 0.3, s * 0.26, s * 0.2);
    g.fillStyle = '#fff3d2';
    g.beginPath();
    g.ellipse(s * 0.5, s * 0.14, 30, 11, 0, 0, 7);
    g.fill();
  });
  // shop：棚と品物
  L.add((g, s, rng) => {
    g.fillStyle = '#b87434';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * 0.5, 0, s, 'rgba(255,236,190,1)', 'rgba(150,84,34,0.35)');
    for (let j = 0; j < 4; j++) {
      const y = s * (0.34 + j * 0.17);
      let x = 6;
      while (x < s - 10) {
        const w = 8 + rng() * 14;
        const h = 14 + rng() * 16;
        const hue = [12, 28, 42, 95, 205, 350][Math.floor(rng() * 6)]!;
        g.fillStyle = `hsl(${hue} ${35 + rng() * 40}% ${32 + rng() * 38}%)`;
        g.fillRect(x, y - h, w, h);
        x += w + 2 + rng() * 5;
      }
      g.fillStyle = '#4a2812';
      g.fillRect(0, y, s, 5);
    }
  });
  // curtain
  L.add((g, s, rng) => {
    g.fillStyle = '#e0a863';
    g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 7) {
      g.fillStyle = rgba(96, 48, 20, 0.12 + rng() * 0.28);
      g.fillRect(x, 0, 3 + rng() * 3, s);
    }
    glow(g, s, s * 0.5, s * 0.3, s * 0.8, 'rgba(255,236,196,0.75)', 'rgba(110,60,26,0.35)');
  });
  // hall：旅館の玄関
  L.add((g, s) => {
    g.fillStyle = '#c07a34';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * 0.5, s * 0.2, s * 0.9, 'rgba(255,238,196,1)', 'rgba(150,80,30,0.3)');
    g.fillStyle = '#6b3414';
    g.fillRect(0, s * 0.74, s, s * 0.05);
    g.fillStyle = '#92532a';
    g.fillRect(0, s * 0.79, s, s * 0.21);
    g.fillStyle = '#54280f';
    g.fillRect(s * 0.12, 0, 9, s * 0.75);
    g.fillRect(s * 0.85, 0, 9, s * 0.75);
    g.fillStyle = '#4c5e2c';
    g.beginPath();
    g.arc(s * 0.73, s * 0.55, 20, 0, 7);
    g.fill();
    g.fillStyle = '#2e4a6a';
    g.fillRect(s * 0.7, s * 0.62, 18, 30);
  });
  // dark
  L.add((g, s) => {
    g.fillStyle = '#0b0f18';
    g.fillRect(0, 0, s, s);
  });
  // tv：青白いテレビの明かり
  L.add((g, s) => {
    g.fillStyle = '#26344a';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * 0.3, s * 0.65, s * 0.7, 'rgba(180,215,255,1)', 'rgba(30,44,70,0.4)');
  });
  // goods：土産物の吊るし
  L.add((g, s, rng) => {
    g.fillStyle = '#c98a48';
    g.fillRect(0, 0, s, s);
    glow(g, s, s * 0.5, s * 0.1, s, 'rgba(255,240,205,1)', 'rgba(170,96,40,0.3)');
    for (let i = 0; i < 26; i++) {
      const x = rng() * s;
      const y = s * (0.2 + rng() * 0.5);
      g.fillStyle = `hsl(${[8, 40, 200, 340, 130][i % 5]} 55% 45%)`;
      g.fillRect(x, y, 10 + rng() * 10, 22 + rng() * 24);
    }
    g.fillStyle = '#5b3216';
    g.fillRect(0, s * 0.78, s, s * 0.22);
  });
  return L.build(false, 2);
}

export interface SignSet {
  texture: THREE.DataArrayTexture;
  layer(text: string, style: SignStyle): number;
}
export type SignStyle = 'board' | 'lamp' | 'chochin' | 'noren' | 'nobori' | 'road' | 'arrow' | 'plate' | 'poster';

/** 窓枠・格子・看板。alpha=1 の所は不透明、0 の所から奥の部屋が見える */
class FrontAtlas {
  private L = new Layers(256);
  private cache = new Map<string, number>();

  constructor() {
    const wood = '#3a2414';
    const L = this.L;
    // shojiGrid
    L.add((g, s) => {
      g.strokeStyle = wood;
      g.lineWidth = 5;
      for (let i = 1; i < 6; i++) line(g, (i / 6) * s, 0, (i / 6) * s, s);
      for (let j = 1; j < 6; j++) line(g, 0, (j / 6) * s, s, (j / 6) * s);
      g.lineWidth = 16;
      g.strokeRect(0, 0, s, s);
      line(g, s / 2, 0, s / 2, s);
    });
    // sash
    L.add((g, s) => {
      g.strokeStyle = '#2a2320';
      g.lineWidth = 14;
      g.strokeRect(0, 0, s, s);
      line(g, s / 2, 0, s / 2, s);
      g.lineWidth = 7;
      line(g, 0, s * 0.4, s, s * 0.4);
    });
    // lattice：京格子
    L.add((g, s) => {
      g.fillStyle = wood;
      for (let i = 0; i < 17; i++) g.fillRect((i / 17) * s, 0, 7.5, s);
      for (const y of [0, 0.32, 0.66, 0.97]) g.fillRect(0, y * s, s, 10);
    });
    // shopDoor
    L.add((g, s) => {
      g.fillStyle = wood;
      g.fillRect(0, s * 0.78, s, s * 0.22);
      g.strokeStyle = wood;
      g.lineWidth = 13;
      g.strokeRect(0, 0, s, s);
      for (const x of [0.25, 0.5, 0.75]) line(g, x * s, 0, x * s, s);
      g.lineWidth = 5;
      for (const y of [0.26, 0.52]) line(g, 0, y * s, s, y * s);
    });
    // curtainSash
    L.add((g, s) => {
      g.strokeStyle = '#cfcfcb';
      g.lineWidth = 13;
      g.strokeRect(0, 0, s, s);
      line(g, s / 2, 0, s / 2, s);
    });
    // largeGlass
    L.add((g, s) => {
      g.strokeStyle = '#241b16';
      g.lineWidth = 10;
      g.strokeRect(0, 0, s, s);
    });
    // fineLattice：欄間
    L.add((g, s) => {
      g.strokeStyle = wood;
      g.lineWidth = 6;
      for (let i = -6; i < 13; i++) {
        line(g, (i / 6) * s, 0, (i / 6 + 0.55) * s, s);
        line(g, (i / 6 + 0.55) * s, 0, (i / 6) * s, s);
      }
      g.lineWidth = 16;
      g.strokeRect(0, 0, s, s);
    });
    // vending：飲み物の見本が並ぶ自動販売機の正面
    L.add((g, s, rng) => {
      g.fillStyle = '#e9eef2';
      g.fillRect(0, 0, s, s);
      const grd = g.createLinearGradient(0, 0, 0, s * 0.6);
      grd.addColorStop(0, '#ffffff');
      grd.addColorStop(1, '#cfe0ee');
      g.fillStyle = grd;
      g.fillRect(12, 14, s - 24, s * 0.56);
      const cols = ['#c9281f', '#1f5fa8', '#2d8a4a', '#e7a321', '#5a3018', '#f2f2ee', '#0f2746'];
      for (let j = 0; j < 3; j++) {
        for (let i = 0; i < 9; i++) {
          const x = 20 + i * 24.5;
          const y = 24 + j * 46;
          g.fillStyle = cols[Math.floor(rng() * cols.length)]!;
          g.beginPath();
          g.roundRect(x, y, 15, 30, 4);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.7)';
          g.fillRect(x + 3, y + 9, 9, 7);
          g.fillStyle = j === 2 ? '#d8322a' : '#2b74c4';
          g.fillRect(x, y + 33, 15, 5);
        }
      }
      g.fillStyle = '#9fb0bd';
      g.fillRect(12, s * 0.62, s - 24, 4);
      g.fillStyle = '#27323b';
      g.fillRect(28, s * 0.8, s * 0.55, s * 0.1);
      g.fillRect(s * 0.76, s * 0.66, 30, 38);
      g.fillStyle = '#ff5a3c';
      g.fillRect(s * 0.78, s * 0.68, 20, 8);
    });
  }

  sign(text: string, style: SignStyle): number {
    const key = `${style}:${text}`;
    const known = this.cache.get(key);
    if (known !== undefined) return known;
    const n = this.L.add((g, s, rng) => drawSign(g, s, rng, text, style));
    this.cache.set(key, n);
    return n;
  }

  build(anisotropy: number): THREE.DataArrayTexture {
    return this.L.build(false, anisotropy);
  }
}

function line(g: Ctx, x0: number, y0: number, x1: number, y1: number): void {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.stroke();
}

function vertical(g: Ctx, text: string, x: number, y0: number, y1: number, maxWidth: number, font: string): void {
  const chars = [...text];
  const size = Math.min(maxWidth, ((y1 - y0) / chars.length) * 0.92);
  g.font = `bold ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const step = (y1 - y0) / chars.length;
  chars.forEach((c, i) => {
    const cy = y0 + step * (i + 0.5);
    if (c === 'ー') {
      g.save();
      g.translate(x, cy);
      g.rotate(Math.PI / 2);
      g.fillText(c, 0, 0);
      g.restore();
    } else g.fillText(c, x, cy);
  });
}

/** 256×256 に描き、使う側が縦横比を引き伸ばす（縦書きは中央 1/4 幅ぶんの比率で描く） */
function drawSign(g: Ctx, s: number, rng: Rng, text: string, style: SignStyle): void {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  switch (style) {
    case 'lamp': {
      // 縦長の行灯看板（実寸 0.5×2.0）。横方向に 4 倍つぶれるので先に広げておく
      g.fillStyle = '#ffe3b4';
      g.fillRect(0, 0, s, s);
      g.strokeStyle = '#27160c';
      g.lineWidth = 26;
      line(g, 0, 0, 0, s);
      line(g, s, 0, s, s);
      g.lineWidth = 8;
      line(g, 0, 3, s, 3);
      line(g, 0, s - 3, s, s - 3);
      g.fillStyle = '#1c0f08';
      g.save();
      g.translate(s / 2, 0);
      g.scale(4, 1);
      vertical(g, text, 0, 14, s - 14, 42, MINCHO);
      g.restore();
      break;
    }
    case 'board': {
      // 横長の木の看板（3:1）
      g.fillStyle = '#5a3820';
      g.fillRect(0, 0, s, s);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = rgba(30, 16, 8, rng() * 0.25);
        g.fillRect(0, rng() * s, s, 1 + rng() * 4);
      }
      g.strokeStyle = '#2a170b';
      g.lineWidth = 12;
      g.strokeRect(0, 0, s, s);
      g.save();
      g.translate(s / 2, s / 2);
      g.scale(1, 3);
      const size = Math.min(62, 225 / [...text].length);
      g.font = `bold ${size}px ${MINCHO}`;
      g.fillStyle = '#f4dfae';
      g.fillText(text, 0, 2);
      g.restore();
      break;
    }
    case 'chochin': {
      const grd = g.createLinearGradient(0, 0, 0, s);
      grd.addColorStop(0, '#d9622a');
      grd.addColorStop(0.5, '#ffb463');
      grd.addColorStop(1, '#cf5422');
      g.fillStyle = grd;
      g.fillRect(0, 0, s, s);
      g.fillStyle = 'rgba(90,20,6,0.3)';
      for (let y = 0; y < s; y += 17) g.fillRect(0, y, s, 4);
      g.fillStyle = '#1d0f0a';
      g.fillRect(0, 0, s, 17);
      g.fillRect(0, s - 17, s, 17);
      for (const x of [0.25, 0.75]) {
        g.save();
        g.translate(s * x, 0);
        g.scale(0.55, 1);
        g.fillStyle = '#23100a';
        vertical(g, text, 0, 40, s - 40, 120, MINCHO);
        g.restore();
      }
      break;
    }
    case 'noren': {
      // 3 枚に割れた暖簾
      const color = text === 'ゆ' ? '#22386e' : ['#25345c', '#6e2320', '#2f4a35', '#4c2a4e'][Math.floor(rng() * 4)]!;
      g.clearRect(0, 0, s, s);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = color;
        g.fillRect((i * s) / 4 + 2, 0, s / 4 - 4, s - 6 - rng() * 8);
        const f = g.createLinearGradient((i * s) / 4, 0, ((i + 1) * s) / 4, 0);
        f.addColorStop(0, 'rgba(0,0,0,0.3)');
        f.addColorStop(0.4, 'rgba(255,255,255,0.1)');
        f.addColorStop(1, 'rgba(0,0,0,0.25)');
        g.fillStyle = f;
        g.fillRect((i * s) / 4 + 2, 0, s / 4 - 4, s);
      }
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = '#efe6d2';
      const chars = [...text];
      if (chars.length === 1) {
        g.save();
        g.translate(s / 2, s / 2);
        g.scale(1, 2.2);
        g.font = `bold 100px ${MINCHO}`;
        g.fillText(text, 0, 4);
        g.restore();
      } else {
        const size = Math.min(78, 230 / chars.length);
        g.font = `bold ${size}px ${MINCHO}`;
        g.save();
        g.translate(0, s / 2);
        g.scale(1, 2);
        chars.forEach((c, i) => g.fillText(c, ((i + 0.5) / chars.length) * s, 0));
        g.restore();
      }
      g.globalCompositeOperation = 'source-over';
      break;
    }
    case 'nobori': {
      g.fillStyle = ['#b5231c', '#1d4f86', '#d4691e'][Math.floor(rng() * 3)]!;
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#fff6e4';
      g.save();
      g.translate(s / 2, 0);
      g.scale(3, 1);
      vertical(g, text, 0, 16, s - 16, 52, GOTHIC);
      g.restore();
      break;
    }
    case 'road': {
      // 黄色い警戒標識（ひし形）
      g.clearRect(0, 0, s, s);
      g.translate(s / 2, s / 2);
      g.rotate(Math.PI / 4);
      g.fillStyle = '#1a1712';
      g.beginPath();
      g.roundRect(-88, -88, 176, 176, 12);
      g.fill();
      g.fillStyle = '#f3b917';
      g.beginPath();
      g.roundRect(-81, -81, 162, 162, 8);
      g.fill();
      g.rotate(-Math.PI / 4);
      g.strokeStyle = '#1a1712';
      g.fillStyle = '#1a1712';
      if (text === '雪') {
        g.font = `bold 34px ${GOTHIC}`;
        g.fillText('スリップ', 0, -22);
        g.fillText('注意', 0, 22);
      } else {
        g.lineWidth = 17;
        g.beginPath();
        g.moveTo(-8, 62);
        g.bezierCurveTo(-46, 10, 46, 0, 4, -44);
        g.stroke();
        g.beginPath();
        g.moveTo(-8, -78);
        g.lineTo(-28, -36);
        g.lineTo(28, -42);
        g.fill();
      }
      break;
    }
    case 'arrow': {
      // 矢羽根
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 ? '#f2f2ee' : '#d5281f';
        g.fillRect(0, (i * s) / 4, s, s / 4);
      }
      break;
    }
    case 'plate': {
      g.fillStyle = '#f3d21c';
      g.fillRect(0, 0, s, s);
      g.strokeStyle = '#1b1b18';
      g.lineWidth = 8;
      g.strokeRect(4, 4, s - 8, s - 8);
      g.fillStyle = '#16160f';
      g.save();
      g.scale(1, 2);
      g.font = `bold 26px ${GOTHIC}`;
      g.fillText('雪ノ瀬 580', s / 2, 24);
      g.font = `bold 66px ${GOTHIC}`;
      g.fillText(text, s / 2 + 12, 82);
      g.font = `bold 30px ${GOTHIC}`;
      g.fillText('ゆ', 24, 86);
      g.restore();
      break;
    }
    case 'poster': {
      g.fillStyle = `hsl(${rng() * 360} 40% 62%)`;
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#fff';
      g.beginPath();
      g.moveTo(20, s - 40);
      g.lineTo(s * 0.45, 70);
      g.lineTo(s - 20, s - 40);
      g.fill();
      g.fillStyle = '#1c2a3c';
      g.font = `bold 40px ${GOTHIC}`;
      g.fillText(text, s / 2, 38);
      break;
    }
  }
}

export interface TownTextures {
  detail: THREE.DataArrayTexture;
  inner: THREE.DataArrayTexture;
  front: FrontAtlas;
}

export function makeTownTextures(anisotropy: number): TownTextures {
  return { detail: buildDetail(anisotropy), inner: buildInner(), front: new FrontAtlas() };
}

/** 杉の枝：雪をのせた葉の房。uv は u=枝の横幅、v=0 が根元 */
export function makeFrondTexture(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  const rng = makeRng(99);
  const cx = 128;
  const needle = (x: number, y: number, len: number, a: number, color: string, w: number): void => {
    g.strokeStyle = color;
    g.lineWidth = w;
    line(g, x, y, x + Math.sin(a) * len, y - Math.cos(a) * len);
  };
  // 側枝を根元から先へ
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 30; i++) {
      const t = i / 30;
      const y = 505 - t * 470;
      const reach = (t < 0.18 ? 40 + t * 380 : 118) * (1 - Math.max(0, t - 0.25) * 1.18) + 6;
      for (const side of [-1, 1]) {
        const a = side * (0.95 - t * 0.35 + (rng() - 0.5) * 0.25);
        const steps = Math.ceil(reach / 5);
        for (let k = 0; k < steps; k++) {
          const px = cx + Math.sin(a) * k * 5;
          const py = y - Math.cos(a) * k * 5 + (k * k) * 0.05;
          const shade = 0.55 + rng() * 0.6;
          if (pass === 0) {
            for (const s2 of [-1, 1]) needle(px, py, 11 + rng() * 8, a + s2 * (0.6 + rng() * 0.35), rgba(26 * shade, 48 * shade, 36 * shade), 3.2);
          } else if (rng() < 0.8 - k / steps * 0.25) {
            // 雪は枝の芯に沿ってこんもり
            const v = 214 + rng() * 40;
            g.fillStyle = rgba(v * 0.95, v * 0.98, v, 0.93);
            g.beginPath();
            g.ellipse(px, py, 5 + rng() * 5.5, 4 + rng() * 4, a, 0, 7);
            g.fill();
          }
        }
      }
    }
  }
  g.fillStyle = rgba(236, 242, 250);
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    g.beginPath();
    g.ellipse(cx + (rng() - 0.5) * 7, 505 - t * 470, 10 * (1 - t * 0.7), 9, 0, 0, 7);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** ヘッドライトの配光。左右 2 灯の明るい芯と、上側の明暗の境目 */
export function makeBeamTexture(): THREE.CanvasTexture {
  const n = 256;
  const [c, g] = canvas(n, n);
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x / n) * 2 - 1;
      const v = 1 - (y / n) * 2;
      let e = 0;
      for (const cx of [-0.13, 0.13]) {
        const dx = (u - cx) / 0.34;
        const dy = (v + 0.09) / 0.15;
        e += 0.62 * Math.exp(-(dx * dx + dy * dy));
        const wx = (u - cx * 1.6) / 0.66;
        const wy = (v + 0.26) / 0.34;
        e += 0.3 * Math.exp(-(wx * wx + wy * wy));
      }
      // すれ違い用ライトの明暗境界（左側だけ少し上がる）
      const cut = 0.06 + Math.max(0, -u) * 0.12;
      e *= 0.06 + 0.94 / (1 + Math.exp((v - cut) * 34));
      e *= Math.max(0, 1 - (u * u + v * v)) ** 0.5;
      const o = (y * n + x) * 4;
      const k = Math.min(1, e);
      img.data[o] = 255 * k;
      img.data[o + 1] = 246 * k;
      img.data[o + 2] = 222 * k;
      img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** 湯気・雪煙に使う、ちぎれた雲のような粒 */
export function makePuffTexture(): THREE.CanvasTexture {
  const n = 128;
  const [c, g] = canvas(n * 2, n * 2);
  const rng = makeRng(5);
  for (let q = 0; q < 4; q++) {
    const ox = (q % 2) * n;
    const oy = Math.floor(q / 2) * n;
    for (let i = 0; i < 46; i++) {
      const a = rng() * 7;
      const d = rng() ** 0.7 * n * 0.25;
      const x = ox + n / 2 + Math.cos(a) * d;
      const y = oy + n / 2 + Math.sin(a) * d;
      const r = n * (0.08 + rng() * 0.14);
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.17)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  return new THREE.CanvasTexture(c);
}

import * as THREE from 'three';
import { lampHead } from '../core/lightmap';
import { makeRng } from '../core/noise';
import type { Lamp, Prop, Town } from '../core/town';
import { RIVER_HALF, riverZ, roads, TOWN_X, WATER_Y } from '../core/world';
import { chochin, snowSlab, type Parts } from './buildings';
import { Mesher, type Surface, type V3 } from './mesher';
import { DETAIL, FRONT, type TownTextures } from './textures';

const col = (hex: number): THREE.Color => new THREE.Color(hex);
const WHITE = col(0xffffff);
const IRON: Surface = { color: col(0x23262b), rough: 0.45, snow: 1 };
const CONCRETE: Surface = { color: col(0x8c8f93), layer: DETAIL.plaster, rough: 0.9, snow: 1 };
const WOOD: Surface = { color: col(0x6a452c), layer: DETAIL.wood, rough: 0.8, snow: 1 };
const RED: Surface = { color: col(0xa52a18), rough: 0.5, snow: 0.95 };
const GALV: Surface = { color: col(0xaab0b6), rough: 0.35, snow: 1 };
const STONE: Surface = { color: col(0x8d9094), layer: DETAIL.stone, rough: 0.9, snow: 0.9 };
const ROCK: Surface = { color: col(0x7c8086), layer: DETAIL.plaster, rough: 0.95, snow: 1 };
const SNOW: Surface = { color: WHITE };

export function buildLamp(lamp: Lamp, out: Parts): void {
  const { solid: m, snow, glass } = out;
  if (lamp.kind === 'window' || lamp.kind === 'vending') return;
  for (const q of [m, snow, glass, out.fine]) q.at(lamp.x, lamp.y, lamp.z, lamp.yaw);
  if (lamp.kind === 'gas') {
    // 六角の灯具を載せた鋳鉄のガス灯
    m.lathe([[0.17, -0.5], [0.17, 0.12], [0.13, 0.18], [0.11, 0.5], [0.07, 0.58], [0.055, 0.7], [0.045, 1.6], [0.062, 1.64], [0.045, 1.7], [0.04, 2.75], [0.08, 2.82], [0.05, 2.9]], 10, IRON);
    m.rod([-0.3, 2.62, 0], [0.3, 2.62, 0], 0.018, 5, IRON);
    for (const s of [-1, 1]) {
      m.at(s * 0.3, 2.6, 0);
      m.lathe([[0.001, 0], [0.032, 0.02], [0.001, 0.055]], 6, IRON);
      m.pop();
    }
    const r0 = 0.115;
    const r1 = 0.2;
    const y0 = 2.94;
    const y1 = 3.4;
    for (let k = 0; k < 6; k++) {
      const p = (i: number, r: number, y: number): V3 => [Math.sin((i / 6) * Math.PI * 2) * r, y, Math.cos((i / 6) * Math.PI * 2) * r];
      glass.pane(p(k, r0, y0), p(k + 1, r0, y0), p(k + 1, r1, y1), p(k, r1, y1), FRONT.vending, -1, 5.2, col(0xffc27a), 0.3, 0.31, 0.93, 0.94);
      m.rod(p(k, r0 + 0.008, y0), p(k, r1 + 0.008, y1), 0.011, 4, IRON);
      m.rod(p(k, r1 + 0.008, y1), p(k + 1, r1 + 0.008, y1), 0.013, 4, IRON);
    }
    m.at(0, 3.4, 0);
    m.lathe([[0.25, 0], [0.25, 0.03], [0.13, 0.15], [0.06, 0.19], [0.05, 0.25], [0.001, 0.31]], 6, IRON);
    m.pop();
    snow.mound(0, 3.43, 0, 0.26, 0.24, 0.26, SNOW, 10, 4);
  } else if (lamp.kind === 'street') {
    m.cylinder(0.075, 0.05, -0.6, 5.5, 8, GALV);
    snow.mound(0.05, 0.18, 0, 0.42, 0.3, 0.36, SNOW, 12, 4);
    m.rod([0, 5.45, 0], [0, 5.72, 0.75], 0.032, 6, GALV);
    m.rod([0, 5.72, 0.75], [0, 5.76, 1.1], 0.03, 6, GALV);
    m.at(0, 5.66, 1.35);
    m.lathe([[0.26, 0], [0.23, 0.06], [0.13, 0.15], [0.05, 0.19]], 12, IRON);
    m.pop();
    glass.at(0, 5.655, 1.35);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const b = ((k + 1) / 10) * Math.PI * 2;
      const t = new THREE.Color(...lamp.color).lerp(WHITE, 0.35);
      const r = 0.2;
      glass.pane([Math.sin(b) * r, 0, Math.cos(b) * r], [Math.sin(a) * r, 0, Math.cos(a) * r], [Math.sin(a) * 0.1, -0.09, Math.cos(a) * 0.1], [Math.sin(b) * 0.1, -0.09, Math.cos(b) * 0.1], FRONT.vending, -1, 6, t, 0.3, 0.31, 0.93, 0.94);
      glass.pane([Math.sin(b) * 0.1, -0.09, Math.cos(b) * 0.1], [Math.sin(a) * 0.1, -0.09, Math.cos(a) * 0.1], [0, -0.1, 0], [0, -0.1, 0.001], FRONT.vending, -1, 6, t, 0.3, 0.31, 0.93, 0.94);
    }
    glass.pop();
    snow.mound(0, 5.78, 1.35, 0.24, 0.16, 0.24, SNOW, 10, 3);
  } else if (lamp.kind === 'ski') {
    m.cylinder(0.12, 0.08, -1, 9.2, 8, GALV);
    m.box(0, 8.9, 0.1, 1.7, 0.1, 0.1, GALV);
    for (const s of [-0.6, 0, 0.6]) {
      m.box(s, 8.72, 0.28, 0.44, 0.4, 0.22, IRON);
      glass.pane([s - 0.19, 8.72, 0.4], [s + 0.19, 8.72, 0.4], [s + 0.19, 9.08, 0.4], [s - 0.19, 9.08, 0.4], FRONT.vending, -1, 10, col(0xe8f3ff), 0.3, 0.31, 0.93, 0.94);
    }
  } else {
    // 石灯籠
    m.lathe([[0.3, -0.4], [0.3, 0.14], [0.15, 0.22], [0.12, 0.8], [0.28, 0.92], [0.28, 1.0], [0.2, 1.02]], 6, ROCK);
    for (let k = 0; k < 6; k++) {
      const p = (i: number, y: number): V3 => [Math.sin((i / 6) * 6.2832) * 0.17, y, Math.cos((i / 6) * 6.2832) * 0.17];
      glass.pane(p(k, 1.02), p(k + 1, 1.02), p(k + 1, 1.32), p(k, 1.32), FRONT.shojiGrid, 0, 1.6, WHITE);
    }
    m.at(0, 1.32, 0);
    m.lathe([[0.42, 0], [0.4, 0.06], [0.16, 0.24], [0.09, 0.3], [0.1, 0.38], [0.001, 0.5]], 6, ROCK);
    m.pop();
    snow.mound(0, 1.4, 0, 0.42, 0.34, 0.42, SNOW, 10, 4);
  }
  for (const q of [m, snow, glass]) q.pop();
}

export function buildProp(p: Prop, out: Parts, tex: TownTextures): void {
  const { solid: m, snow, glass } = out;
  const rng = makeRng(p.seed + 3);
  for (const q of [m, snow, glass, out.fine]) q.at(p.x, p.y, p.z, p.yaw);
  switch (p.kind) {
    case 'vending': {
      const body: Surface = { color: col(rng() < 0.5 ? 0xb8241c : 0xd9dde0), rough: 0.35, snow: 1 };
      m.box(0, -0.4, 0, 1.0, 2.25, 0.62, body);
      glass.pane([-0.47, 0.05, 0.32], [0.47, 0.05, 0.32], [0.47, 1.8, 0.32], [-0.47, 1.8, 0.32], FRONT.vending, -1, 1.05, WHITE);
      snowSlab(snow, 0, 1.84, 0, 1.06, 0.68, 0.34, p.seed % 17);
      break;
    }
    case 'post': {
      // 丸型の郵便ポスト
      m.lathe([[0.25, -0.5], [0.25, 0.1], [0.19, 0.14], [0.19, 1.1], [0.23, 1.14], [0.23, 1.2], [0.19, 1.25], [0.08, 1.34], [0.001, 1.36]], 16, { color: col(0xb01c12), rough: 0.35, snow: 0.9 });
      m.box(0, 0.93, 0.17, 0.2, 0.035, 0.06, IRON);
      m.box(0, 0.55, 0.18, 0.15, 0.2, 0.03, { color: col(0xe8e4da), rough: 0.6 });
      snow.mound(0, 1.21, 0, 0.23, 0.27, 0.23, SNOW, 12, 4);
      break;
    }
    case 'snowman': {
      snow.at(0, 0, 0);
      ball(snow, 0, 0.36, 0, 0.44, p.seed);
      ball(snow, 0, 0.98, 0, 0.3, p.seed + 5);
      snow.pop();
      const coal: Surface = { color: col(0x15130f), rough: 0.7 };
      for (const s of [-1, 1]) {
        m.at(s * 0.1, 1.04, 0.275);
        m.lathe([[0.001, -0.025], [0.026, 0], [0.001, 0.025]], 6, coal);
        m.pop();
        m.rod([s * 0.38, 0.55, 0.02], [s * 0.78, 0.82 + rng() * 0.2, 0.12], 0.014, 4, WOOD, 0.008);
      }
      m.rod([0, 0.98, 0.29], [0.01, 0.97, 0.47], 0.026, 6, { color: col(0xd9641a), rough: 0.6 }, 0.004);
      // 赤いバケツの帽子とマフラー
      m.at(0.03, 1.2, -0.02, 0, -0.12, 0.1);
      m.cylinder(0.17, 0.12, 0, 0.24, 12, { color: col([0xb02a20, 0x2a5a94, 0x3c7a48][p.seed % 3]!), rough: 0.4, snow: 0.7 });
      m.pop();
      m.at(0, 0.74, 0);
      m.lathe([[0.2, -0.05], [0.27, 0], [0.24, 0.07], [0.18, 0.09]], 12, { color: col([0xc7a02c, 0xb02a20, 0xd8d2c2][p.seed % 3]!), layer: DETAIL.thatch, rough: 0.95 });
      m.pop();
      break;
    }
    case 'parked': buried(out, rng); break;
    case 'person': {
      // 丹前に足もとは雪靴、手には番傘
      const cloth: Surface = { color: col([0x34506e, 0x7a3b34, 0x4c5a44, 0x6b5a7c][p.seed % 4]!), layer: DETAIL.thatch, rough: 0.95, snow: 0.25 };
      const under: Surface = { color: col([0xb9c4d2, 0xd3c5ac, 0xa7b3b0][p.seed % 3]!), layer: DETAIL.plaster, rough: 0.95, snow: 0 };
      const skin: Surface = { color: col(0xd3a283), rough: 0.7, snow: 0 };
      const hair: Surface = { color: col(0x1c1613), rough: 0.6, snow: 0.4 };
      const tall = 0.94 + rng() * 0.12;
      m.push(new THREE.Matrix4().makeScale(tall, tall, tall));
      for (const s of [-1, 1]) {
        m.at(s * 0.09, 0, 0.03);
        m.lathe([[0.075, -0.1], [0.08, 0.06], [0.06, 0.2], [0.055, 0.3]], 8, { color: col(0x3a2a20), rough: 0.8, snow: 0.6 }, 1.5);
        m.pop();
      }
      m.lathe([[0.17, 0.16], [0.185, 0.3], [0.17, 0.6]], 14, under, 0.8);
      m.lathe([[0.215, 0.36], [0.225, 0.42], [0.195, 0.78], [0.18, 0.92], [0.205, 1.12], [0.2, 1.28], [0.13, 1.37], [0.05, 1.4]], 16, cloth, 0.72);
      m.lathe([[0.187, 0.84], [0.192, 0.88], [0.187, 0.95]], 16, { color: col(0xc9a24a), rough: 0.7, snow: 0 }, 0.76);
      m.lathe([[0.1, 1.33], [0.115, 1.38], [0.09, 1.43]], 12, { color: col([0xb3402c, 0xe2d6bd, 0x3f6b62][p.seed % 3]!), layer: DETAIL.thatch, rough: 0.95, snow: 0 });
      m.lathe([[0.05, 1.4], [0.082, 1.46], [0.092, 1.53], [0.08, 1.61], [0.001, 1.65]], 14, skin, 1.08);
      m.at(0, 0, -0.018);
      m.lathe([[0.09, 1.5], [0.1, 1.55], [0.092, 1.63], [0.05, 1.68], [0.001, 1.69]], 14, hair, 1.05);
      m.pop();
      // 袖と、傘を持つ手
      m.rod([-0.19, 1.24, 0], [-0.23, 0.92, 0.1], 0.075, 8, cloth, 0.085);
      m.rod([0.19, 1.24, 0], [0.23, 1.0, 0.17], 0.075, 8, cloth, 0.075);
      m.rod([0.23, 1.0, 0.17], [0.15, 1.16, 0.27], 0.07, 8, cloth, 0.08);
      m.rod([0.14, 1.12, 0.26], [0.14, 1.2, 0.27], 0.036, 6, skin);
      const shade = col([0xa8281c, 0x5a2f6a, 0xc58a2c, 0x2e5a50][(p.seed >> 3) % 4]!);
      m.rod([0.14, 0.98, 0.26], [0.1, 2.02, 0.1], 0.012, 6, WOOD);
      m.at(0.1, 1.72, 0.1, 0, -0.06);
      m.lathe([[0.62, 0], [0.6, 0.02], [0.36, 0.17], [0.1, 0.285], [0.03, 0.31], [0.001, 0.33]], 20, { color: shade, layer: DETAIL.plaster, rough: 0.6, snow: 0.55 });
      m.lathe([[0.001, 0.27], [0.36, 0.15], [0.61, 0]], 20, { color: shade.clone().multiplyScalar(0.7), rough: 0.8, snow: 0 });
      m.pop();
      m.pop();
      break;
    }
    case 'pole': {
      m.cylinder(0.16, 0.11, -0.8, 8.8, 9, CONCRETE);
      snow.mound(0, 0.16, 0.05, 0.55, 0.36, 0.48, SNOW, 12, 4);
      m.box(0, 7.9, 0, 1.7, 0.1, 0.1, GALV);
      m.box(0, 7.2, 0, 1.3, 0.09, 0.09, GALV);
      for (const x of [-0.75, -0.3, 0.3, 0.75]) {
        m.at(x, 8, 0);
        m.lathe([[0.03, 0], [0.055, 0.04], [0.04, 0.09], [0.05, 0.13], [0.001, 0.17]], 7, { color: col(0xe8e8e4), rough: 0.25, snow: 0.6 });
        m.pop();
      }
      if (p.seed % 3 === 1) {
        m.at(0.34, 6.1, 0);
        m.cylinder(0.24, 0.24, 0, 0.8, 12, GALV);
        m.pop();
        snow.mound(0.34, 6.88, 0, 0.26, 0.22, 0.26, SNOW, 10, 3);
      }
      for (let i = 0; i < 9; i++) m.box((i % 2 ? 1 : -1) * 0.18, 2 + i * 0.45, 0, 0.14, 0.02, 0.02, GALV);
      snow.mound(0, 8.78, 0, 0.13, 0.13, 0.13, SNOW, 8, 3);
      snowSlab(snow, 0, 7.99, 0, 1.7, 0.13, 0.08, 3);
      break;
    }
    case 'mirror': {
      snow.mound(0, -0.08, 0, 0.28, 0.22, 0.26, SNOW, 10, 3);
      m.cylinder(0.045, 0.045, -0.6, 2.9, 8, { color: col(0xd46a16), rough: 0.5, snow: 1 });
      m.at(0, 2.45, 0.09, 0, 0.12);
      m.push(new THREE.Matrix4().makeRotationX(Math.PI / 2));
      m.lathe([[0.42, -0.05], [0.43, 0], [0.4, 0.03], [0.38, 0.035]], 24, { color: col(0xd8621a), rough: 0.45 });
      m.lathe([[0.385, 0.03], [0.3, 0.06], [0.16, 0.085], [0.001, 0.095]], 24, { color: col(0x6f7f92), rough: 0.04 });
      m.pop();
      m.pop();
      m.box(0, 2.88, 0.12, 0.55, 0.03, 0.3, { color: col(0xd8621a), rough: 0.45, snow: 1 });
      snowSlab(snow, 0, 2.9, 0.12, 0.6, 0.34, 0.16, 2);
      break;
    }
    case 'snowpole': {
      // 路肩を示す紅白の柱と、下向きの矢羽根
      for (let i = 0; i < 6; i++) {
        m.at(0, i * 0.42 - 0.35, 0);
        m.cylinder(0.034, 0.034, 0, 0.42, 7, { color: col(i % 2 ? 0xc42a1c : 0xe9e7e0), rough: 0.45 }, i === 5);
        m.pop();
      }
      if (p.seed % 2 === 0) {
        const layer = tex.front.sign('', 'arrow');
        for (const s of [1, -1]) {
          glass.pane([-0.09 * s, 1.62, s * 0.05], [0.09 * s, 1.62, s * 0.05], [0.09 * s, 2.12, s * 0.05], [-0.09 * s, 2.12, s * 0.05], layer, -1, 0.1, WHITE);
        }
      }
      snow.mound(0, 2.14, 0, 0.06, 0.09, 0.06, SNOW, 7, 3);
      break;
    }
    case 'torii': {
      for (const s of [-1, 1]) {
        m.rod([s * 1.75, -0.6, 0], [s * 1.55, 3.75, 0], 0.17, 12, RED, 0.15);
        m.at(s * 1.75, -0.3, 0);
        m.cylinder(0.25, 0.25, 0, 0.75, 12, { color: col(0x1c1a1a), rough: 0.7, snow: 0.6 });
        m.pop();
      }
      m.box(0, 3.0, 0, 4.1, 0.24, 0.17, RED);
      const curve = (u: number): number => 3.78 + (Math.abs(u - 0.5) * 2) ** 2.4 * 0.28;
      for (const [w, h, d, y, s] of [[4.9, 0.24, 0.26, 0, RED], [5.3, 0.13, 0.38, 0.24, { color: col(0x1f1c1c), rough: 0.6, snow: 0 }]] as const) {
        const n = 12;
        for (let i = 0; i < n; i++) {
          const x = (u: number): number => (u - 0.5) * w;
          const a = i / n;
          const b = (i + 1) / n;
          const ya = curve(a) + y;
          const yb = curve(b) + y;
          m.quad([x(a), ya, d / 2], [x(b), yb, d / 2], [x(b), yb + h, d / 2], [x(a), ya + h, d / 2], s);
          m.quad([x(b), yb, -d / 2], [x(a), ya, -d / 2], [x(a), ya + h, -d / 2], [x(b), yb + h, -d / 2], s);
          m.quad([x(a), ya + h, d / 2], [x(b), yb + h, d / 2], [x(b), yb + h, -d / 2], [x(a), ya + h, -d / 2], s);
          m.quad([x(a), ya, -d / 2], [x(b), yb, -d / 2], [x(b), yb, d / 2], [x(a), ya, d / 2], s);
        }
        for (const e of [0, 1]) {
          const xe = (e - 0.5) * w;
          const y0 = curve(e) + y;
          const z = e ? d / 2 : -d / 2;
          m.quad([xe, y0, z], [xe, y0, -z], [xe, y0 + h, -z], [xe, y0 + h, z], s);
        }
      }
      const us = [0, 0.004, 0.02, 0.05, 0.12, 0.25, 0.4, 0.5, 0.6, 0.75, 0.88, 0.95, 0.98, 0.996, 1];
      const vs = [0, 0.04, 0.15, 0.35, 0.65, 0.85, 0.96, 1];
      snow.grid(us.length - 1, vs.length - 1, (u, v) => {
        const ex = Math.min(1, (Math.min(u, 1 - u) * 5.4) / 0.25);
        const ez = Math.min(1, (Math.min(v, 1 - v) * 0.46) / 0.2);
        return [(u - 0.5) * 5.4, curve(u) + 0.36 + 0.34 * Math.sqrt(1 - (1 - ex) ** 2) * Math.sqrt(1 - (1 - ez) ** 2), (0.5 - v) * 0.46];
      }, SNOW, us, vs);
      const board = tex.front.sign('雪灯', 'lamp');
      glass.pane([-0.24, 3.2, 0.16], [0.24, 3.2, 0.16], [0.24, 3.84, 0.16], [-0.24, 3.84, 0.16], board, -1, 0.35, WHITE);
      break;
    }
    case 'jizo': {
      m.box(0, -0.4, 0, 0.42, 0.65, 0.36, ROCK);
      m.at(0, 0.25, 0);
      m.lathe([[0.15, 0], [0.16, 0.14], [0.13, 0.36], [0.07, 0.43]], 10, ROCK);
      m.lathe([[0.05, 0.41], [0.105, 0.47], [0.115, 0.54], [0.09, 0.62], [0.001, 0.66]], 10, { ...ROCK, snow: 0 });
      m.lathe([[0.175, 0.28], [0.18, 0.32], [0.09, 0.42]], 10, { color: col(0xb0221a), rough: 0.9 });
      m.pop();
      snow.mound(0, 0.84, 0, 0.13, 0.17, 0.13, SNOW, 9, 4);
      break;
    }
    case 'bench': {
      for (const s of [-0.65, 0.65]) m.box(s, -0.4, 0, 0.08, 0.84, 0.42, IRON);
      for (let i = 0; i < 4; i++) m.box(0, 0.42, -0.16 + i * 0.11, 1.6, 0.04, 0.09, WOOD);
      for (let i = 0; i < 3; i++) m.box(0, 0.6 + i * 0.13, -0.22, 1.6, 0.09, 0.035, WOOD);
      snowSlab(snow, 0, 0.45, 0.02, 1.62, 0.44, 0.24, 5);
      snowSlab(snow, 0, 0.94, -0.22, 1.6, 0.1, 0.1, 6);
      break;
    }
    case 'sign': {
      m.cylinder(0.038, 0.038, -0.6, 2.9, 7, GALV);
      snow.mound(0, -0.08, 0, 0.26, 0.2, 0.24, SNOW, 10, 3);
      const layer = tex.front.sign(p.seed % 2 ? '雪' : '曲', 'road');
      for (const s of [1, -1]) {
        if (s > 0) glass.pane([-0.42, 2.0, 0.05], [0.42, 2.0, 0.05], [0.42, 2.84, 0.05], [-0.42, 2.84, 0.05], layer, -1, 0.12, WHITE);
      }
      snow.mound(0, 2.76, 0.03, 0.1, 0.13, 0.07, SNOW, 8, 3);
      break;
    }
    case 'nobori': {
      m.cylinder(0.02, 0.02, -0.4, 2.9, 6, GALV);
      m.rod([0, 2.75, 0], [0.62, 2.75, 0], 0.012, 5, GALV);
      const layer = tex.front.sign(['スキー', '温泉', '甘酒', '湯めぐり'][Math.floor(rng() * 4)]!, 'nobori');
      const wave = (u: number, v: number): V3 => [0.03 + u * 0.58, 0.85 + v * 1.88, Math.sin(u * 3 + v * 5 + p.x) * 0.05 * u];
      for (let i = 0; i < 6; i++) {
        glass.pane(wave(0, i / 6), wave(1, i / 6), wave(1, (i + 1) / 6), wave(0, (i + 1) / 6), layer, -1, 0.1, WHITE, 0, 1, i / 6, (i + 1) / 6);
      }
      break;
    }
    case 'pylon': {
      m.cylinder(0.22, 0.16, -1, 8.5, 10, GALV);
      m.box(0, 8.4, 0, 4.4, 0.2, 0.24, GALV);
      snowSlab(snow, 0, 8.6, 0, 4.4, 0.3, 0.2, 4);
      break;
    }
  }
  for (const q of [m, snow, glass]) q.pop();
}

function ball(m: Mesher, x: number, y: number, z: number, r: number, seed: number): void {
  const n = 14;
  const rng = makeRng(seed);
  const wob = [rng() * 6, rng() * 6];
  m.grid(n, 9, (u, v) => {
    const a = u * Math.PI * 2;
    const t = (v - 0.5) * Math.PI;
    const rr = r * (1 + 0.035 * Math.sin(a * 3 + wob[0]!) * Math.cos(t * 2 + wob[1]!));
    return [x + Math.sin(a) * Math.cos(t) * rr, y + Math.sin(t) * rr * 0.94, z + Math.cos(a) * Math.cos(t) * rr];
  }, SNOW);
}

/** 雪に埋もれた駐車車両 */
function buried(out: Parts, rng: () => number): void {
  const paint: Surface = { color: col([0x34506e, 0x8a8f94, 0x6d2a26, 0x2f4a3c][Math.floor(rng() * 4)]!), rough: 0.35, snow: 0.5 };
  const m = out.solid;
  m.box(0, 0.22, 0, 3.3, 0.55, 1.42, paint);
  m.box(-0.1, 0.77, 0, 1.9, 0.5, 1.28, { color: col(0x10151c), rough: 0.1 });
  for (const x of [-1.05, 1.05]) for (const z of [-0.6, 0.6]) {
    m.at(x, 0.28, z);
    m.push(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    m.cylinder(0.29, 0.29, -0.1, 0.1, 14, { color: col(0x101113), rough: 0.9 });
    m.pop();
    m.pop();
  }
  const top = (x: number): number => {
    const roof = Math.min(1, Math.max(0, (1.18 - Math.abs(x + 0.1)) / 0.38));
    return 0.78 + 0.5 * roof * roof * (3 - 2 * roof);
  };
  const us = Array.from({ length: 23 }, (_, i) => i / 22);
  const vs = [0, 0.02, 0.08, 0.18, 0.35, 0.5, 0.65, 0.82, 0.92, 0.98, 1];
  out.snow.grid(22, 10, (u, v) => {
    const x = (u - 0.5) * 3.4;
    const ex = Math.min(1, (1.7 - Math.abs(x)) / 0.3);
    const ez = Math.min(1, (Math.min(v, 1 - v) * 1.5) / 0.3);
    const e = Math.sqrt(1 - (1 - ex) ** 2) * Math.sqrt(1 - (1 - ez) ** 2);
    return [x, top(x) + 0.38 * e, (0.5 - v) * 1.5];
  }, SNOW, us, vs);
}

export function buildFootBridge(b: { x: number; z: number; yaw: number }, out: Parts, tex: TownTextures): void {
  const { solid: m, snow, glass } = out;
  for (const q of [m, snow, glass, out.fine]) q.at(b.x, 0, b.z, b.yaw);
  const L = RIVER_HALF * 2 + 1.8;
  const n = 14;
  const y = (u: number): number => 0.12 + Math.sin(u * Math.PI) * 0.72;
  const z = (u: number): number => (u - 0.5) * L;
  for (let i = 0; i < n; i++) {
    const a = i / n;
    const c = (i + 1) / n;
    m.quad([-0.95, y(a), z(a)], [-0.95, y(c), z(c)], [0.95, y(c), z(c)], [0.95, y(a), z(a)], { ...WOOD, snow: 1 });
    m.quad([0.95, y(a) - 0.2, z(a)], [0.95, y(c) - 0.2, z(c)], [-0.95, y(c) - 0.2, z(c)], [-0.95, y(a) - 0.2, z(a)], WOOD);
    for (const s of [-1, 1]) {
      const x = s * 0.95;
      const lo = s > 0 ? a : c;
      const hi = s > 0 ? c : a;
      m.quad([x, y(hi) - 0.22, z(hi)], [x, y(lo) - 0.22, z(lo)], [x, y(lo) + 0.02, z(lo)], [x, y(hi) + 0.02, z(hi)], RED);
      m.rod([x, y(a) + 0.88, z(a)], [x, y(c) + 0.88, z(c)], 0.05, 6, RED);
      m.rod([x, y(a) + 0.5, z(a)], [x, y(c) + 0.5, z(c)], 0.03, 5, RED);
      if (i % 2 === 0) m.box(x, y(a) - 0.1, z(a), 0.09, 1.02, 0.09, RED);
    }
  }
  for (const s of [-1, 1]) {
    for (const e of [0, 1]) {
      m.box(s * 0.95, -0.4, z(e), 0.17, 1.72, 0.17, RED);
      snow.mound(s * 0.95, 1.32, z(e), 0.12, 0.15, 0.12, SNOW, 8, 3);
    }
    const us = Array.from({ length: 19 }, (_, i) => i / 18);
    snow.grid(6, 18, (u, v) => {
      const w = (u - 0.5) * 2;
      return [s * 0.95 + w * 0.066, y(v) + 0.915 + 0.09 * Math.sqrt(Math.max(0, 1 - w * w)), z(1 - v)];
    }, SNOW, undefined, us);
  }
  snow.grid(8, 18, (u, v) => {
    const w = (u - 0.5) * 2;
    return [w * 0.88, y(1 - v) + 0.01 + 0.13 * Math.sqrt(Math.max(0, 1 - w ** 4)) * (0.7 + 0.3 * w * w), z(1 - v)];
  }, SNOW);
  const paper = tex.front.sign('雪灯', 'chochin');
  for (const e of [0, 1]) for (const s of [-1, 1]) chochin(out, s * 0.95, 0.62, z(e) + (e ? 0.22 : -0.22), 0.13, 0.36, paper, 1.1);
  for (const q of [m, snow, glass]) q.pop();
}

/** 車が渡る橋：橋桁・欄干・橋脚 */
export function buildRoadBridges(out: Parts): void {
  const { solid: m, snow } = out;
  for (const road of roads) {
    let run: { x: number; z: number; h: number; w: number; tx: number; tz: number }[] = [];
    const flush = (): void => {
      if (run.length > 3) bridge(run);
      run = [];
    };
    for (const p of road.samples) {
      if (p.bridge) run.push(p);
      else flush();
    }
    flush();
  }
  function bridge(run: { x: number; z: number; h: number; w: number; tx: number; tz: number }[]): void {
    const deck: Surface = { color: col(0x9aa3ae), layer: DETAIL.plaster, rough: 0.85, snow: 1 };
    const pt = (p: (typeof run)[number], side: number, dy: number): V3 => [p.x + p.tz * side, p.h + dy, p.z - p.tx * side];
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i]!;
      const b = run[i + 1]!;
      const w = a.w + 0.35;
      m.quad(pt(a, -w, 0), pt(b, -w, 0), pt(b, w, 0), pt(a, w, 0), deck);
      m.quad(pt(a, w, -0.7), pt(b, w, -0.7), pt(b, -w, -0.7), pt(a, -w, -0.7), CONCRETE);
      for (const s of [1, -1]) {
        const [p, q] = s > 0 ? [b, a] : [a, b];
        m.quad(pt(p, s * w, -0.7), pt(q, s * w, -0.7), pt(q, s * w, 0.18), pt(p, s * w, 0.18), RED);
        m.rod(pt(a, s * w, 1.0), pt(b, s * w, 1.0), 0.075, 8, RED);
        m.rod(pt(a, s * w, 0.62), pt(b, s * w, 0.62), 0.04, 6, RED);
        m.rod(pt(a, s * w, 0.34), pt(b, s * w, 0.34), 0.04, 6, RED);
        const c = pt(a, s * w, 0);
        m.box(c[0], c[1], c[2], 0.12, 1.02, 0.12, RED);
      }
    }
    for (const s of [1, -1]) {
      const n = run.length - 1;
      // 欄干の上と、縁に寄った雪
      snow.grid(6, n, (u, v) => {
        const p = run[Math.round((s > 0 ? v : 1 - v) * n)]!;
        const w = (u - 0.5) * 2;
        const c = pt(p, s * (p.w + 0.35) + w * 0.085 * s, 0);
        return [c[0], p.h + 1.05 + 0.12 * Math.sqrt(Math.max(0, 1 - w * w)), c[2]];
      }, SNOW);
      snow.grid(8, n, (u, v) => {
        const p = run[Math.round((s > 0 ? v : 1 - v) * n)]!;
        const c = pt(p, s * (p.w - 0.55 + u * 0.85), 0);
        return [c[0], p.h + 0.01 + 0.27 * Math.sin(Math.min(1, u * 1.15) * 1.6) ** 1.6, c[2]];
      }, SNOW);
      for (const end of [run[0]!, run[n]!]) {
        const c = pt(end, s * (end.w + 0.35), 0);
        m.box(c[0], c[1] - 1.5, c[2], 0.42, 2.85, 0.42, STONE);
        snow.mound(c[0], c[1] + 1.33, c[2], 0.28, 0.26, 0.28, SNOW, 10, 4);
      }
    }
    // 橋台：桁の両端を受ける石積み
    for (const end of [run[1]!, run[run.length - 2]!]) {
      m.at(end.x, end.h - 4.8, end.z, Math.atan2(-end.tz, end.tx));
      m.box(0, 0, 0, 2.6, 4.45, end.w * 2 + 0.6, STONE);
      m.pop();
    }
    const mid = run[Math.floor(run.length / 2)]!;
    m.at(mid.x, WATER_Y - 1, mid.z, Math.atan2(-mid.tz, mid.tx));
    m.box(0, 0, 0, 0.7, mid.h - 0.7 - WATER_Y + 1, mid.w * 1.7, STONE);
    m.pop();
  }
}

/** 温泉街の護岸：石積みの壁と、手すり */
export function buildQuay(out: Parts): void {
  const { solid: m, snow } = out;
  const step = 2;
  const gaps = [-92, -44, 12, 62, 108];
  for (const s of [-1, 1]) {
    const at = (x: number, off: number, y: number): V3 => [x, y, riverZ(x) + s * (RIVER_HALF + off)];
    for (let x = -TOWN_X - 2; x < TOWN_X + 2; x += step) {
      const [a, b] = s < 0 ? [x, x + step] : [x + step, x];
      m.quad(at(a, 0.0, WATER_Y - 1), at(b, 0.0, WATER_Y - 1), at(b, 0.2, 0.12), at(a, 0.2, 0.12), STONE, step, 3.9);
      m.quad(at(a, 0.16, 0.12), at(b, 0.16, 0.12), at(b, 0.16, 0.3), at(a, 0.16, 0.3), CONCRETE);
      m.quad(at(a, 0.16, 0.3), at(b, 0.16, 0.3), at(b, 1.7, 0.3), at(a, 1.7, 0.3), CONCRETE);
      m.quad(at(b, 1.7, -0.5), at(a, 1.7, -0.5), at(a, 1.7, 0.3), at(b, 1.7, 0.3), CONCRETE);
      // 橋のたもとは手すりを開ける
      if (gaps.some((g) => Math.abs(g - x - step / 2) < 1.6)) continue;
      m.rod(at(x, 0.45, 1.05), at(x + step, 0.45, 1.05), 0.04, 6, IRON);
      m.rod(at(x, 0.45, 0.68), at(x + step, 0.45, 0.68), 0.022, 5, IRON);
      const c = at(x, 0.45, 0.28);
      m.at(...c);
      m.lathe([[0.07, 0], [0.05, 0.08], [0.035, 0.2], [0.035, 0.72], [0.06, 0.78], [0.05, 0.85], [0.001, 0.9]], 7, IRON);
      m.pop();
    }
    // 笠石に積もって川へせり出す雪
    const n = Math.round((TOWN_X * 2 + 4) / 1.2);
    snow.grid(12, n, (u, v) => {
      const x = (s < 0 ? 1 - v : v) * (TOWN_X * 2 + 4) - TOWN_X - 2;
      const w = (u - 0.5) * 2;
      const puff = 0.8 + 0.3 * Math.sin(x * 0.9) * Math.sin(x * 0.37 + 1);
      // 川側は丸くせり出し、道側はなだらかに地面へつながる
      const round = Math.sqrt(Math.max(0, 1 - Math.max(0, -w * 2.4 - 1.4) ** 2)) * (1 - 0.75 * Math.max(0, w) ** 2);
      return [x, 0.27 + 0.22 * puff * round - 0.32 * Math.max(0, w - 0.55), riverZ(x) + s * (RIVER_HALF + 0.98 + w * 1.05)];
    }, SNOW);
  }
}

export function buildGuardRails(town: Town, out: Parts): void {
  const { solid: m, snow } = out;
  const face: Surface = { color: col(0xd9dcdf), rough: 0.4, snow: 0.8 };
  for (const rail of town.guardRails) {
    const pts = rail.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      // 波形断面
      const prof: [number, number][] = [[0, 0.62], [0.045, 0.68], [0, 0.76], [0, 0.8], [0.045, 0.88], [0, 0.94]];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const nx = -dz / len;
      const nz = dx / len;
      for (const dir of [1, -1]) {
        for (let k = 0; k < prof.length - 1; k++) {
          const [o0, y0] = prof[k]!;
          const [o1, y1] = prof[k + 1]!;
          const P = (p: typeof a, o: number, y: number): V3 => [p.x + nx * (o + 0.012) * dir, p.y + y, p.z + nz * (o + 0.012) * dir];
          const [p, q] = dir > 0 ? [a, b] : [b, a];
          m.quad(P(p, o0, y0), P(q, o0, y0), P(q, o1, y1), P(p, o1, y1), face);
        }
      }
      if (i % 2 === 0) {
        m.at(a.x - nx * 0.09, a.y - 1.2, a.z - nz * 0.09);
        m.cylinder(0.055, 0.055, 0, 2.1, 7, face);
        m.pop();
      }
    }
    snow.grid(5, pts.length - 1, (u, v) => {
      const i = Math.round((1 - v) * (pts.length - 1));
      const p = pts[i]!;
      const q = pts[Math.min(pts.length - 1, i + 1)]!;
      const o = pts[Math.max(0, i - 1)]!;
      const dx = q.x - o.x;
      const dz = q.z - o.z;
      const len = Math.hypot(dx, dz) || 1;
      const w = (u - 0.5) * 2;
      return [p.x + (dz / len) * w * 0.08, p.y + 0.92 + 0.13 * Math.sqrt(Math.max(0, 1 - w * w)), p.z - (dx / len) * w * 0.08];
    }, SNOW);
  }
}

/** 電線：たるみと、上側に細く積もった雪 */
export function buildWires(town: Town, out: Parts): void {
  const wire: Surface = { color: col(0x14161a), rough: 0.6, snow: 0 };
  const rime: Surface = { color: col(0xc9d3e2), rough: 0.95, snow: 0 };
  const m = out.solid;
  const span = (a: V3, b: V3, sag: number): void => {
    const n = 12;
    const p = (i: number, lift = 0): V3 => {
      const t = i / n;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t) + lift, a[2] + (b[2] - a[2]) * t];
    };
    for (let i = 0; i < n; i++) {
      m.rod(p(i), p(i + 1), 0.013, 3, wire);
      m.rod(p(i, 0.02), p(i + 1, 0.02), 0.017, 3, rime);
    }
  };
  for (const line of town.poleLines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      for (const x of [-0.75, 0.3, 0.75]) {
        const P = (q: typeof a): V3 => [q.x + Math.cos(q.yaw) * x, q.y + 8.15, q.z - Math.sin(q.yaw) * x];
        span(P(a), P(b), 0.55);
      }
      const Q = (q: typeof a): V3 => [q.x + Math.cos(q.yaw) * 0.55, q.y + 7.3, q.z - Math.sin(q.yaw) * 0.55];
      span(Q(a), Q(b), 0.75);
    }
  }
  // リフトの索条と椅子
  const pylons = town.props.filter((p) => p.kind === 'pylon');
  for (let i = 0; i < pylons.length - 1; i++) {
    const a = pylons[i]!;
    const b = pylons[i + 1]!;
    for (const s of [-2, 2]) {
      span([a.x + s, a.y + 8.7, a.z], [b.x + s, b.y + 8.7, b.z], 0.7);
      for (const t of [0.25, 0.75]) {
        const x = a.x + (b.x - a.x) * t + s;
        const y = a.y + (b.y - a.y) * t + 8.7 - 0.53;
        const z = a.z + (b.z - a.z) * t;
        m.rod([x, y, z], [x, y - 1.8, z], 0.03, 5, GALV);
        m.box(x, y - 1.9, z, 1.3, 0.07, 0.45, GALV);
        m.box(x, y - 1.85, z - 0.2, 1.3, 0.55, 0.05, GALV);
        snowSlab(out.snow, x, y - 1.83, z, 1.3, 0.45, 0.14, t);
      }
    }
  }
}

/** 灯具のまわりのにじみ（霧に散った光）の位置 */
export function haloSpots(town: Town): { x: number; y: number; z: number; size: number; color: readonly [number, number, number] }[] {
  const out: ReturnType<typeof haloSpots> = [];
  for (const l of town.lamps) {
    if (l.kind === 'window' || l.kind === 'vending') continue;
    const h = lampHead(l);
    out.push({ ...h, y: h.y - (l.kind === 'gas' ? 0.13 : l.kind === 'toro' ? 0.33 : 0.05), size: { gas: 2.1, street: 3.1, ski: 9, toro: 1.1 }[l.kind], color: l.color });
  }
  return out;
}


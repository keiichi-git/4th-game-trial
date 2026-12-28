import { describe, expect, it } from 'vitest';
import { Tracks } from '../../src/polished/gfx/tracks';

const COUNT = 60;

const wheels = (x: number, z: number): { x: number; y: number; z: number }[] => [
  { x, y: 0, z: z - 0.58 },
  { x, y: 0, z: z + 0.58 },
];

/** 見えている帯のうち、隣り合う点どうしが最も離れている距離 */
function longest(tracks: Tracks): number {
  const { position, aInfo } = tracks.mesh.geometry.attributes as Record<string, { getX(i: number): number; getZ(i: number): number; getW(i: number): number }>;
  let max = 0;
  for (let w = 0; w < 2; w++) {
    for (let i = 0; i < COUNT; i++) {
      const a = (w * COUNT + i) * 2;
      const b = (w * COUNT + ((i + 1) % COUNT)) * 2;
      if (aInfo!.getW(a) === 0 && aInfo!.getW(b) === 0) continue;
      max = Math.max(max, Math.hypot(position!.getX(a) - position!.getX(b), position!.getZ(a) - position!.getZ(b)));
    }
  }
  return max;
}

describe('タイヤ跡', () => {
  it('走り始めから輪を使い切った後まで、走っていない所へ帯が延びない', () => {
    const tracks = new Tracks(COUNT);
    for (let i = 0; i < COUNT * 4; i++) {
      tracks.update(wheels(100 + i * 0.13, 40), 0, 1, 0.85, 0, 1, 0);
      expect(longest(tracks), `i=${i}`).toBeLessThan(1);
    }
  });

  it('車が別の場所へ移っても、間に帯が渡らない', () => {
    const tracks = new Tracks(COUNT);
    let x = 100;
    for (let i = 0; i < COUNT * 3; i++) {
      // 「道に戻す」と、合図のない大きな移動の両方
      if (i % 25 === 24) {
        x += 30;
        if (i % 50 === 24) tracks.cut();
      }
      tracks.update(wheels((x += 0.3), 40), 0, 1, 0.85, 0, 1, 0);
      expect(longest(tracks), `i=${i}`).toBeLessThan(1);
    }
  });
});

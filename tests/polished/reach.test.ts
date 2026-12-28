import { describe, expect, it } from 'vitest';
import { LIGHT_RADIUS, LIGHT_SECONDS, spotDistance } from '../../src/polished/core/quest';
import { CAR } from '../../src/polished/core/vehicle';
import { lanternSpots, nearestRoad, roadAt, roads, stationNear, type LanternSpot, type Road } from '../../src/polished/core/world';

/** 車体の側面が雪壁に触れる、いちばん端の走行位置（道の縁から内側への距離） */
const WALL_GAP = CAR.halfWidth - 0.35;

/** 道の端（side = 1 / -1）を走り抜けるとき、かまくらに最も近づく距離と、反応する道のりの長さ */
function pass(road: Road, spot: LanternSpot, side: 1 | -1): { nearest: number; length: number } {
  const s0 = stationNear(road, spot.x, spot.z);
  const step = 0.25;
  let nearest = Infinity;
  let length = 0;
  for (let ds = -16; ds <= 16; ds += step) {
    const p = roadAt(road, s0 + ds);
    const off = (p.w - WALL_GAP) * side;
    const d = spotDistance(spot, p.x + p.tz * off, p.z - p.tx * off);
    nearest = Math.min(nearest, d);
    if (d <= LIGHT_RADIUS) length += step;
  }
  return { nearest, length };
}

describe('かまくらの反応距離', () => {
  it('かまくらは 12 か所ある', () => {
    expect(lanternSpots).toHaveLength(12);
  });

  it.each(lanternSpots.map((spot, i) => ({ n: i + 1, spot })))('$n 番目は、道の左右どちらの端を走っても灯せる', ({ n, spot }) => {
    const road = n <= 8 ? roads[0]! : roads[1]!;
    expect(nearestRoad(spot.gateX, spot.gateZ)?.road.id).toBe(road.id);
    for (const side of [1, -1] as const) {
      const { nearest, length } = pass(road, spot, side);
      expect(nearest).toBeLessThanOrEqual(LIGHT_RADIUS);
      // ぴったり止まらなくても、時速 15km ほどで通り抜ける間に火が移る
      expect(length / LIGHT_SECONDS).toBeGreaterThan(15 / 3.6);
    }
  });
});

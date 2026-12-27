import { describe, expect, it } from 'vitest';
import { formatTime, LIGHT_RADIUS, newQuest, updateQuest } from '../../src/enhanced/core/quest';

const spots = [
  { x: 0, z: 0 },
  { x: 100, z: 0 },
];

describe('quest', () => {
  it('近づくと灯り、同じ所は二度灯らない', () => {
    const q = newQuest(2);
    expect(updateQuest(q, spots, LIGHT_RADIUS + 0.1, 0, true, 0.1)).toBe(-1);
    expect(updateQuest(q, spots, LIGHT_RADIUS - 0.1, 0, true, 0.1)).toBe(0);
    expect(updateQuest(q, spots, 0, 0, true, 0.1)).toBe(-1);
    expect(q.count).toBe(1);
  });

  it('動き出すまで時間は進まず、全部灯すと終了して時間が止まる', () => {
    const q = newQuest(2);
    updateQuest(q, spots, 50, 0, false, 1);
    expect(q.time).toBe(0);
    updateQuest(q, spots, 0, 0, true, 1);
    expect(updateQuest(q, spots, 100, 0, true, 1)).toBe(1);
    expect(q.finished).toBe(true);
    updateQuest(q, spots, 50, 0, true, 5);
    expect(q.time).toBe(2);
  });

  it('formatTime は 分:秒 で表示する', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(9.9)).toBe('0:09');
    expect(formatTime(75)).toBe('1:15');
    expect(formatTime(600)).toBe('10:00');
  });
});

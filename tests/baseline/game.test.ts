import { describe, expect, it } from 'vitest';
import {
  collectedCount, createGame, respawn, restart, stepGame, type GameState,
} from '../../src/baseline/core/game';
import { createVehicle } from '../../src/baseline/core/vehicle';

const DT = 1 / 60;
const idle = { throttle: 0, steer: 0 };
const gas = { throttle: 1, steer: 0 };

/** 車を i 番目の結晶の位置へ移して 1 フレーム進める */
function visit(game: GameState, i: number) {
  const c = game.town.crystals[i]!;
  game.vehicle = createVehicle(c.x, c.z, 0);
  return stepGame(game, idle, DT);
}

describe('ゲーム進行', () => {
  it('アクセルを踏むまで時間は進まない', () => {
    const game = createGame();
    stepGame(game, idle, DT);
    expect(game.time).toBe(0);
    stepGame(game, gas, DT);
    stepGame(game, idle, DT);
    expect(game.time).toBeCloseTo(DT * 2);
  });

  it('結晶に近づくと 1 回だけ取得する', () => {
    const game = createGame();
    expect(visit(game, 0).pickedUp).toEqual([0]);
    expect(visit(game, 0).pickedUp).toEqual([]);
    expect(collectedCount(game)).toBe(1);
  });

  it('全部集めると finished になり、以降は時間が止まる', () => {
    const game = createGame();
    stepGame(game, gas, DT);
    const results = game.town.crystals.map((_, i) => visit(game, i));
    expect(results.map((r) => r.justFinished)).toEqual(results.map((_, i) => i === results.length - 1));
    expect(game.finished).toBe(true);
    const time = game.time;
    expect(stepGame(game, gas, DT).justFinished).toBe(false);
    expect(game.time).toBe(time);
  });

  it('respawn は車だけを戻し、結晶と時間は残る', () => {
    const game = createGame();
    stepGame(game, gas, DT);
    visit(game, 0);
    const time = game.time;
    respawn(game);
    const { x, z, heading } = game.town.spawn;
    expect(game.vehicle).toEqual(createVehicle(x, z, heading));
    expect(collectedCount(game)).toBe(1);
    expect(game.time).toBe(time);
    expect(game.started).toBe(true);
  });

  it('restart は結晶・時間・状態もすべて初期化する', () => {
    const game = createGame();
    stepGame(game, gas, DT);
    game.town.crystals.forEach((_, i) => visit(game, i));
    restart(game);
    const { x, z, heading } = game.town.spawn;
    expect(game.vehicle).toEqual(createVehicle(x, z, heading));
    expect(collectedCount(game)).toBe(0);
    expect(game.time).toBe(0);
    expect(game.started).toBe(false);
    expect(game.finished).toBe(false);
  });
});

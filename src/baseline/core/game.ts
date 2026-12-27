import { buildColliders, resolveCollisions, type Collider } from './collision';
import { generateTown, isOnRoad, type Town } from './town';
import { createVehicle, stepVehicle, type DriveInput, type VehicleState } from './vehicle';

export const PICKUP_RADIUS = 3;

export interface GameState {
  readonly town: Town;
  readonly colliders: readonly Collider[];
  vehicle: VehicleState;
  /** crystals と同じ並びの取得済みフラグ */
  collected: boolean[];
  /** 最初に動き出してからの秒数 */
  time: number;
  started: boolean;
  finished: boolean;
}

export interface StepEvents { impact: number; pickedUp: number[]; justFinished: boolean }

export function createGame(seed?: number): GameState {
  const town = generateTown(seed);
  const { x, z, heading } = town.spawn;
  return {
    town,
    colliders: buildColliders(town),
    vehicle: createVehicle(x, z, heading),
    collected: town.crystals.map(() => false),
    time: 0,
    started: false,
    finished: false,
  };
}

/** 車だけをスタート地点へ戻す（集めた結晶と時間はそのまま） */
export function respawn(game: GameState): void {
  const { x, z, heading } = game.town.spawn;
  game.vehicle = createVehicle(x, z, heading);
}

/** 最初からやり直す */
export function restart(game: GameState): void {
  respawn(game);
  game.collected.fill(false);
  game.time = 0;
  game.started = false;
  game.finished = false;
}

export const collectedCount = (game: GameState): number => game.collected.filter(Boolean).length;

export function stepGame(game: GameState, input: DriveInput, dt: number): StepEvents {
  if (input.throttle !== 0) game.started = true;
  if (game.started && !game.finished) game.time += dt;

  const onRoad = isOnRoad(game.vehicle.x, game.vehicle.z);
  const moved = stepVehicle(game.vehicle, input, dt, onRoad);
  const { state, impact } = resolveCollisions(moved, game.colliders);
  game.vehicle = state;

  const pickedUp: number[] = [];
  game.town.crystals.forEach((c, i) => {
    if (!game.collected[i] && Math.hypot(c.x - state.x, c.z - state.z) < PICKUP_RADIUS) {
      game.collected[i] = true;
      pickedUp.push(i);
    }
  });
  const justFinished = !game.finished && game.collected.every(Boolean);
  if (justFinished) game.finished = true;
  return { impact, pickedUp, justFinished };
}

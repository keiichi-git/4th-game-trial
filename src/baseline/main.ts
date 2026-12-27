import * as THREE from 'three';
import { ChaseCamera } from './camera';
import { CarView } from './car';
import { collectedCount, createGame, respawn, restart, stepGame } from './core/game';
import { clampDt } from './core/math';
import { isOnRoad } from './core/town';
import { forwardSpeed, lateralSpeed } from './core/vehicle';
import { formatTime, Hud } from './hud';
import { InputManager } from './input';
import { SnowSpray, Snowfall } from './particles';
import { World } from './world';

function createRenderer(): THREE.WebGLRenderer | null {
  try {
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    return new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
}

function start(): void {
  const hud = new Hud();
  hud.setTouch(window.matchMedia('(pointer: coarse)').matches);
  const renderer = createRenderer();
  if (!renderer) {
    hud.message('このブラウザでは 3D 表示（WebGL）を使えません。\n別のブラウザでお試しください。', 0);
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const game = createGame();
  const scene = new THREE.Scene();
  const world = new World(scene, game.town);
  const car = new CarView();
  scene.add(car.root);
  const snowfall = new Snowfall(scene);
  const spray = new SnowSpray(scene);
  const chase = new ChaseCamera(game.colliders);
  chase.snap(game.vehicle);

  const input = new InputManager({
    camera: () => chase.next(),
    reset: () => {
      if (game.finished) {
        restart(game);
        hud.clearMessage();
      } else respawn(game);
      chase.snap(game.vehicle);
    },
    firstTouch: () => hud.setTouch(true),
  });

  const resize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    chase.resize(window.innerWidth / window.innerHeight);
  };
  window.addEventListener('resize', resize);
  resize();

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = clampDt((now - last) / 1000);
    last = now;

    const drive = input.read();
    const events = stepGame(game, drive, dt);
    const v = game.vehicle;
    if (game.time > 5) hud.hideHelp();
    if (events.justFinished) {
      const again = document.body.classList.contains('touch') ? '「戻す」' : 'R キー';
      hud.message(`全部集めました！ タイム ${formatTime(game.time)}\n${again}でもう一度`, 0);
    } else if (events.pickedUp.length > 0) {
      hud.message(`雪の結晶 ${collectedCount(game)} 個目！`, 1.4);
    }

    const speed = Math.abs(forwardSpeed(v));
    const slip = Math.abs(lateralSpeed(v));
    car.update(v, drive.throttle < 0, dt);
    chase.update(v, dt);
    world.update(v.x, v.z, chase.camera.position, game.collected, dt);
    snowfall.update(chase.camera.position, dt);
    const dust = speed < 2 ? 0 : speed * (isOnRoad(v.x, v.z) ? 1.2 : 5) + slip * 14;
    spray.update(v.x, v.z, v.heading, Math.min(dust, 200), dt);
    hud.update(game, dt);
    renderer.render(scene, chase.camera);
  });
}

start();

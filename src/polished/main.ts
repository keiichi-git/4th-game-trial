import * as THREE from 'three';
import { Sound } from './audio';
import { ChaseCamera } from './camera';
import { clamp, damp, smoothstep } from './core/noise';
import { LIGHT_RADIUS, newQuest, spotDistance, updateQuest } from './core/quest';
import { buildTown } from './core/town';
import { CAR, rescue, spawnAt, speedKmh, stepVehicle, type DriveInput, type VehicleState } from './core/vehicle';
import { riverZ, visibleHeight } from './core/world';
import { CarModel } from './gfx/car';
import { beamUniforms, buildBeams, Fireworks, PuffPool, Snowfall } from './gfx/particles';
import { Post } from './gfx/post';
import { LANTERN_SLOTS, MOON_COLOR, MOON_DIR, night, updateCarLamps, updateMirrorLamps } from './gfx/shading';
import { makeEnvironment } from './gfx/sky';
import { Tracks } from './gfx/tracks';
import { warmUp } from './gfx/warmup';
import { buildWorld } from './gfx/world';
import { Hud } from './hud';
import { Input } from './input';
import { load, save } from './storage';

const START = 34;

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
  const hud = new Hud(document.querySelector<HTMLElement>('#hud')!);
  const params = new URLSearchParams(location.search);
  const mobile = matchMedia('(pointer: coarse)').matches || params.has('mobile');

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  } catch {
    hud.fail('3D 表示（WebGL）を開始できませんでした。別のブラウザでお試しください。');
    return;
  }
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;

  // 準備中の画面を 1 度だけ映してから、組み立てを一気に進める。途中で画面へ譲ると、
  // GPU が翻訳を終えるまで待たされるため。進み具合の棒は CSS だけで動く
  await new Promise<void>((r) => {
    requestAnimationFrame(() => setTimeout(r, 0));
    // 裏のタブで開かれたときは requestAnimationFrame が来ないので、待ちすぎない
    setTimeout(r, 100);
  });
  // 画面確認のときだけ、起動の段階ごとの時間を記録する
  let since = performance.now();
  const stage = (name: string): void => {
    if (params.has('debug')) performance.measure(name, { start: since, end: performance.now() });
    since = performance.now();
  };
  const post = new Post(renderer, mobile ? 2 : 4, mobile ? 5 : 6);
  const env = makeEnvironment(renderer);
  const snowfall = new Snowfall(mobile ? 3200 : 7000);
  const puffs = new PuffPool(mobile ? 170 : 320);
  const tracks = new Tracks(mobile ? 800 : 1400);
  const fireworks = new Fireworks();
  const beams = buildBeams();
  warmUp(renderer, post.scene, !mobile, env, [snowfall.mesh, puffs.mesh, tracks.mesh, fireworks.group, beams]);
  stage('warm');
  const town = buildTown();
  stage('town');
  const world = buildWorld(
    town,
    { terrainSegments: mobile ? 32 : 44, nearTrees: mobile ? 22 : 48, fineDistance: mobile ? 34 : 70, anisotropy: Math.min(mobile ? 2 : 8, renderer.capabilities.getMaxAnisotropy()) },
    stage,
  );
  const { scene } = world;
  stage('world');

  // 月明かり
  const moon = new THREE.DirectionalLight(MOON_COLOR, 0.95);
  moon.castShadow = true;
  const span = mobile ? 34 : 46;
  moon.shadow.mapSize.setScalar(mobile ? 1024 : 2048);
  Object.assign(moon.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 260 });
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.05;
  scene.add(moon, moon.target);
  const moonRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), MOON_DIR).normalize();
  const moonUp = new THREE.Vector3().crossVectors(MOON_DIR, moonRight);

  const car = new CarModel(world.textures, world.solid, world.snow, env, world.front, !mobile);
  stage('car');
  car.body.add(beams);
  scene.add(car.root);
  scene.add(snowfall.mesh, puffs.mesh, tracks.mesh, fireworks.group);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.12, 4200);
  const chase = new ChaseCamera(camera);
  const saved = load();
  const sound = new Sound(saved.muted ?? false);
  const input = new Input(document.querySelector<HTMLElement>('#hud')!);

  let vehicle: VehicleState = spawnAt(START);
  let quest = newQuest(town.lanterns.length);
  /** 灯りがすべてともってからの秒数（演出中でなければ -1） */
  let show = -1;
  let hints = 0;
  let passing = -1;
  const glow = town.lanterns.map(() => 0);
  let time = 0;
  let fade = 1;
  let started = false;
  let exposure = 1;
  let emit = 0;
  let exhaust = 0;
  hud.setQuest(quest);
  hud.setMuted(sound.muted);
  fireworks.onBurst = (s) => sound.firework(s);
  input.onGesture = () => sound.start();
  input.onAction = (a) => {
    if (a === 'camera') {
      hud.toast({ chase: '後ろから', low: '低い位置から', hood: '運転席から' }[chase.next()], 1200);
    } else if (a === 'reset') {
      vehicle = rescue(vehicle);
      tracks.cut();
      chase.snap();
    } else if (a === 'sound') {
      hud.setMuted(sound.toggle());
      save({ muted: sound.muted });
    } else if (a === 'again' && quest.finished) {
      quest = newQuest(town.lanterns.length);
      vehicle = spawnAt(START);
      tracks.cut();
      hud.setQuest(quest);
      endShow();
    } else if (a === 'continue' && quest.finished) endShow();
  };
  document.addEventListener('visibilitychange', () => sound.suspend(document.hidden));

  // 画面の大きさと、重い端末での解像度の自動調整
  let scale = 1;
  const resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cap = Math.min(window.devicePixelRatio || 1, 2);
    // 4K など画素が多すぎる画面では 1 画面 330 万画素程度に抑える
    const ratio = Math.min(cap, Math.sqrt((mobile ? 1.5e6 : 3.3e6) / (w * h))) * scale;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    post.setSize(Math.max(2, Math.floor(w * ratio)), Math.max(2, Math.floor(h * ratio)));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const wheel = [new THREE.Vector3(), new THREE.Vector3()];
  const tmp = new THREE.Vector3();

  function endShow(): void {
    show = -1;
    fade = 1;
    chase.snap();
    hud.closeFinale();
  }

  /** 町を見下ろす高台から、灯りと花火をひとつの画に収める */
  function direct(dt: number): void {
    const was = show;
    show += dt;
    if (was < 1.5 && show >= 1.5) {
      fade = 1;
      fireworks.launch(-6, 78, -150, 34);
    }
    if (show < 1.5) return;
    const t = show - 1.5;
    const wide = clamp(1.5 / camera.aspect, 1, 1.9);
    const ease = 1 - Math.exp(-t * 0.16);
    camera.position.set(22 - 30 * ease, 31 + 7 * ease, 108 + 4 * ease);
    camera.up.set(0, 1, 0);
    camera.lookAt(-6, 28, -60);
    camera.fov = 44 * wide;
    camera.updateProjectionMatrix();
  }

  function step(dt: number, wanted: DriveInput): void {
    // 演出の間は車を静かに止めておく
    const drive = show >= 0 ? { steer: 0, throttle: 0, brake: vehicle.vf > 0.6 ? 0.8 : 0 } : wanted;
    time += dt;
    night.uTime.value = time;
    fade = Math.max(0, fade - dt * 0.9);
    stepVehicle(vehicle, drive, dt);
    const v = vehicle;
    const speed = Math.hypot(v.vf, v.vl);
    if (!started && (drive.throttle || drive.brake || drive.steer)) {
      started = true;
      hud.started();
    }
    if (v.impact > 1.6) {
      chase.kick(clamp(v.impact * 0.06, 0, 0.45));
      sound.thud(v.impact);
      splash(v.impact);
    }

    const lit = updateQuest(quest, town.lanterns, v.x, v.z, speed > 0.5, dt);
    if (lit >= 0) {
      hud.setQuest(quest);
      sound.chime(quest.count);
      sound.progress = quest.count / quest.lit.length;
      if (quest.finished) {
        hud.finale(quest.time, load().best);
        if (quest.time < (load().best ?? Infinity)) save({ best: quest.time });
        show = 0;
        input.release();
      } else hud.toast(quest.count === 1 ? '灯りがひとつ、ともりました' : `灯り ${quest.count} / ${quest.lit.length}`, 1800);
    }
    updateLanterns(dt);
    let charge = 0;
    quest.charge.forEach((c, i) => {
      const inside = spotDistance(town.lanterns[i]!, v.x, v.z) <= LIGHT_RADIUS;
      if (!quest.lit[i] && inside) charge = Math.max(charge, c);
      // 灯る前に通り過ぎたときだけ、こつを伝える
      if (passing === i && !inside) {
        if (!quest.lit[i] && hints < 3) {
          hints++;
          hud.toast('もう少しゆっくり近づくと、灯りが移ります', 2200);
        }
        passing = -1;
      } else if (inside && c > 0.15) passing = i;
    });
    hud.setCharge(charge);

    car.update(v, { brake: drive.brake > 0 && v.vf > -0.2, reverse: v.vf < -0.3 && drive.brake > 0, steer: v.steer, night: 1 }, dt);
    car.root.updateMatrixWorld(true);
    emitFromCar(dt, drive, speed);
    puffs.update(dt);
    fireworks.update(dt, renderer.domElement.height);
    chase.update(v, camera.aspect, dt);
    if (show >= 0) direct(dt);
    camera.updateMatrixWorld();
    snowfall.update(camera, renderer.domElement.height, dt);
    world.forest.update(camera.position.x, camera.position.z);
    world.updateDetail(camera.position.x, camera.position.z);
    updateCarLamps(town.lamps, v.x, v.y, v.z);
    camera.getWorldDirection(tmp);
    updateMirrorLamps(town.lamps, camera.position.x + tmp.x * 26, camera.position.z + tmp.z * 26);
    placeMoon(v);

    beamUniforms.uBeamPos.value.copy(car.headlight.getWorldPosition(tmp));
    car.headlight.target.getWorldPosition(beamUniforms.uBeamDir.value).sub(tmp).normalize();

    // 目の慣れ：明るい通りでは少し絞り、山道では少し開く
    const here = night.uCarLamps.value.reduce((a, l) => a + l.w, 0);
    exposure += ((here > 0.25 ? 0.86 : 1.25) - exposure) * damp(0.8, dt);

    hud.setSpeed(speedKmh(v));
    hud.setSurface(v.surface);
    hud.drawMap(v.x, v.z, v.yaw, town.lanterns, quest.lit, time);
    sound.update({ speed, throttle: drive.throttle, slip: v.slip, plow: v.plow, powder: v.powder, ice: v.ice, river: smoothstep(26, 6, Math.abs(v.z - riverZ(v.x))) }, dt);
  }

  function updateLanterns(dt: number): void {
    const near = town.lanterns
      .map((l, i) => ({ l, i, d: Math.hypot(l.x - vehicle.x, l.z - vehicle.z) }))
      .sort((a, b) => a.d - b.d);
    for (const { i } of near) {
      const goal = quest.lit[i] ? 1 : quest.charge[i]! * 0.4;
      if (glow[i] === goal) continue;
      glow[i] = Math.abs(goal - glow[i]!) < 0.004 ? goal : glow[i]! + (goal - glow[i]!) * damp(2.4, dt);
      world.setLantern(i, glow[i]!);
    }
    for (let k = 0; k < LANTERN_SLOTS; k++) {
      const slot = night.uLanterns.value[k]!;
      const n = near[k];
      if (!n) continue;
      const flick = 0.95 + 0.05 * Math.sin(time * 9 + n.i) * Math.sin(time * 5.3);
      // 入口の少し前から道を照らす
      slot.set(n.l.x + Math.sin(n.l.yaw) * 2.2, n.l.y + 1.5, n.l.z + Math.cos(n.l.yaw) * 2.2, glow[n.i]! * 2.7 * flick * smoothstep(95, 70, n.d));
    }
  }

  function placeMoon(v: VehicleState): void {
    // 影の地図の升目に位置をそろえ、走行中に影の縁が泳がないようにする
    const texel = (span * 2) / moon.shadow.mapSize.x;
    const ahead = span * 0.45;
    tmp.set(v.x + Math.cos(v.yaw) * ahead, v.y, v.z - Math.sin(v.yaw) * ahead);
    const a = Math.round(tmp.dot(moonRight) / texel) * texel;
    const b = Math.round(tmp.dot(moonUp) / texel) * texel;
    const c = tmp.dot(MOON_DIR);
    moon.target.position.copy(moonRight).multiplyScalar(a).addScaledVector(moonUp, b).addScaledVector(MOON_DIR, c);
    moon.position.copy(moon.target.position).addScaledVector(MOON_DIR, 130);
  }

  /** 雪壁に当たった瞬間、割れた雪の塊が飛び散る */
  function splash(force: number): void {
    const v = vehicle;
    const c = Math.cos(v.yaw);
    const s = Math.sin(v.yaw);
    const n = Math.round(clamp(force * 6, 12, mobile ? 22 : 40));
    for (let i = 0; i < n; i++) {
      const side = (Math.random() - 0.5) * 1.3;
      const heavy = Math.random() < 0.45;
      puffs.spawn(v.x + c * 1.35 + s * side, v.y + 0.15 + Math.random() * 0.45, v.z - s * 1.35 + c * side,
        c * force * 0.35 + (Math.random() - 0.5) * 4.5, 1.2 + Math.random() * (1.4 + force * 0.4), -s * force * 0.35 + (Math.random() - 0.5) * 4.5,
        heavy
          ? { life: 0.75 + Math.random() * 0.4, size: 0.06 + Math.random() * 0.09, grow: 0.05, alpha: 0.95, gravity: 9, drag: 0.35 }
          : { life: 0.9 + Math.random() * 0.9, size: 0.3, grow: 1.5, alpha: 0.42, gravity: 1.2, drag: 2.4 });
    }
  }

  function emitFromCar(dt: number, drive: DriveInput, speed: number): void {
    const v = vehicle;
    const c = Math.cos(v.yaw);
    const s = Math.sin(v.yaw);
    wheel.forEach((w, i) => {
      const side = i ? CAR.track : -CAR.track;
      w.set(v.x - c * CAR.rear + s * side, 0, v.z + s * CAR.rear + c * side);
      w.y = v.y - Math.sin(v.pitch) * CAR.rear - Math.sin(v.roll) * side;
    });
    // 跡は見えている雪面に貼る。車の揺れに合わせると、雪の下に隠れる所ができる
    const prints = wheel.map((w) => ({ x: w.x, y: visibleHeight(w.x, w.z) + 0.02, z: w.z }));
    tracks.update(prints, s, c, 0.85, v.slip, v.powder, v.ice);
    const wx = c * v.vf - s * v.vl;
    const wz = -s * v.vf - c * v.vl;
    // 走行風で舞う粉雪、滑ったときの雪煙、路肩に突っ込んだときのしぶき
    // 新雪では豪快に、氷の上ではほとんど舞わない
    const roll = smoothstep(1.5, 9, speed);
    const amount = 1 - 0.8 * v.ice;
    emit += dt * ((smoothstep(5, 18, speed) * 16 + v.slip * 80) * amount + v.plow * smoothstep(1, 8, speed) * 70 + v.powder * roll * (30 + v.slip * 48)) * (mobile ? 0.7 : 1);
    while (emit > 1) {
      emit--;
      const w = wheel[Math.random() < 0.5 ? 0 : 1]!;
      const burst = Math.max(v.slip * amount, v.plow, v.powder * roll * (0.55 + 0.45 * v.slip));
      const deep = v.powder * roll;
      const throwX = -c * deep * drive.throttle * 1.6;
      const throwZ = s * deep * drive.throttle * 1.6;
      if (deep > 0.3 && Math.random() < 0.3) {
        // タイヤが跳ね上げる、重みのある雪のかけら
        puffs.spawn(w.x, w.y + 0.1, w.z, wx * 0.45 + throwX * 1.6 + (Math.random() - 0.5) * 3, 1.4 + Math.random() * 2.2, wz * 0.45 + throwZ * 1.6 + (Math.random() - 0.5) * 3,
          { life: 0.55 + Math.random() * 0.35, size: 0.04 + Math.random() * 0.07, grow: 0.04, alpha: 0.9, gravity: 9, drag: 0.4 });
      }
      puffs.spawn(w.x + (Math.random() - 0.5) * 0.25, w.y + 0.08, w.z + (Math.random() - 0.5) * 0.25,
        wx * 0.35 + throwX + (Math.random() - 0.5) * (1 + burst * 2.4), 0.5 + Math.random() * (0.7 + burst * 2 + deep * 0.9), wz * 0.35 + throwZ + (Math.random() - 0.5) * (1 + burst * 2.4),
        { life: 0.7 + Math.random() * 0.8, size: 0.14, grow: 0.65 + burst * 1.15 + deep * 0.7, alpha: 0.10 + burst * (0.36 - deep * 0.07), gravity: 1.1, drag: 1.9, red: 0.01 });
    }
    // 冷えた空気で白くなる排気
    exhaust += dt * (7 + drive.throttle * 7);
    while (exhaust > 1) {
      exhaust--;
      const x = v.x - c * 1.53 + s * 0.3;
      const z = v.z + s * 1.53 + c * 0.3;
      puffs.spawn(x, v.y + 0.23, z, wx * 0.5 - c * 0.9, 0.22, wz * 0.5 + s * 0.9,
        { life: 1.3 + Math.random() * 0.7, size: 0.05, grow: 0.42, alpha: 0.17 * (1 - smoothstep(6, 18, speed) * 0.6), gravity: -0.35, drag: 1.6, red: drive.brake ? 0.22 : 0.05 });
    }
  }

  let frame = 0;
  renderer.shadowMap.autoUpdate = !mobile;
  const draw = (): void => {
    // スマホでは影の地図を 1 コマおきに描き直して、処理をほぼ半分にする
    if (mobile && frame++ % 2 === 0) renderer.shadowMap.needsUpdate = true;
    renderer.info.reset();
    post.render(scene, camera, time, exposure, fade);
  };

  stage('rest');
  step(1 / 60, input.update(1 / 60));
  renderer.setRenderTarget(post.scene);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  stage('compile');
  draw();
  stage('draw');
  hud.ready();

  if (params.has('debug')) {
    // 画面確認用：時間を自分で進めて 1 枚ずつ描く
    Object.assign(window, {
      __drive: {
        step, draw, camera, forest: world.forest, chase, get quest() { return quest; }, get show() { return show; }, town, renderer, night, THREE, car, scene, fireworks, moon, post,
        get v() { return vehicle; },
        set v(next: VehicleState) { vehicle = next; tracks.cut(); chase.snap(); },
        spawnAt,
        setFade(f: number) { fade = f; },
        free(draws: () => void) { draws(); post.render(scene, camera, time, exposure, 0); },
      },
    });
    return;
  }

  let last = performance.now();
  let slow = 0;
  let quick = 0;
  let settle = 0;
  renderer.setAnimationLoop((now) => {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(Math.max(raw, 0), 0.05);
    step(dt, input.update(dt));
    draw();
    // 1 秒以上続けて重いときだけ解像度を下げ、十分軽ければ戻す
    settle += raw;
    if (settle < 2 || raw > 0.4) return;
    slow = raw > 1 / 42 ? slow + raw : Math.max(0, slow - raw * 0.5);
    quick = raw < 1 / 56 ? quick + raw : 0;
    if (slow > 1.2 && scale > 0.5) {
      scale = Math.max(0.5, scale * 0.85);
      slow = 0;
      settle = 0.8;
      resize();
    } else if (quick > 20 && scale < 1) {
      scale = Math.min(1, scale * 1.1);
      quick = 0;
      resize();
    }
  });
}

void boot();

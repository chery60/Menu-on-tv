import * as THREE from 'three';
import { lightsAt, LIGHTS_OFF, LIGHTS_ON, SETTLED_MS } from '@/features/cafe/lights';
import type { Restaurant } from '@/features/screen/types';
import { loadCafe } from './assets';
import { createCamera } from './camera';
import { createDust, glassMaterial, lightCone, steamMaterial, tvMaterial, tvPlane } from './effects';
import { createFilm } from './film';
import { CHAI, KEY_LIGHT, LAMPS, type CafeView } from './layout';
import { createBeans, createCaseEdges, createFan, createTiles } from './props';
import { createReflection } from './reflection';
import { createSpark, SPARK_MS } from './spark';
import { roomSurface, tileSurface } from './surfaces';
import { createTv } from './tv';
import type { TvFonts } from './tv-canvas';
import { createUniforms } from './uniforms';

export interface CafeOptions {
  readonly restaurant: Restaurant;
  readonly fonts: TvFonts;
  readonly reducedMotion: boolean;
  /** A phone or tablet: lighter maps and a smaller TV canvas. */
  readonly coarse: boolean;
}

export interface Cafe {
  setView(view: CafeView): void;
  setPower(on: boolean): void;
  /** Shows an edited menu; the change flies in from `from`, a point on the page. */
  change(restaurant: Restaurant, dishId: string, from: { readonly x: number; readonly y: number }): void;
  dispose(): void;
}

/** Slower than this on average and the picture is drawn with fewer pixels. */
const SLOW_FRAME_MS = 26;
const SAMPLE_FRAMES = 45;
const PULSE_MS = 700;
const BULB_CANDELA = 3.6;
const KEY_CANDELA = 7;
/** Drawn in the main picture only, never in the counter's reflection. */
const AIR = 1;

function disposeTree(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return;
    object.geometry.dispose();
    const material = object.material as THREE.Material;
    if (material instanceof THREE.ShaderMaterial) for (const { value } of Object.values(material.uniforms)) if (value instanceof THREE.Texture) value.dispose();
    material.dispose();
  });
}

/** Adds a mesh that never moves. */
function place(scene: THREE.Scene, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.applyMatrix4(geometry.userData.matrix as THREE.Matrix4);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mesh;
}

/**
 * The demo café, drawn into `container` with its light baked in. Rejects when the browser cannot make a WebGL
 * context or a file does not load, so the caller can keep its picture. Runs only while on screen and visible.
 */
export async function createCafe(container: HTMLElement, options: CafeOptions, signal: AbortSignal): Promise<Cafe> {
  const still = options.reducedMotion;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  let ratio = Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(ratio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setClearColor('#050505');
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Shadows are drawn once a frame, not again for the reflection.
  renderer.shadowMap.autoUpdate = false;
  const small = options.coarse || renderer.capabilities.maxTextureSize < 4096;
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const abandon = (): void => {
    renderer.dispose();
    renderer.forceContextLoss();
  };
  const assets = await loadCafe(small, anisotropy).catch((error: unknown) => {
    abandon();
    throw error;
  });
  if (signal.aborted) {
    for (const asset of Object.values(assets)) asset.dispose();
    abandon();
    throw new DOMException('The page moved on', 'AbortError');
  }

  const canvas = renderer.domElement;
  canvas.className = 'mtv-cafe-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);

  const scene = new THREE.Scene();
  const shared = createUniforms();
  const sky = new THREE.PMREMGenerator(renderer);
  const surroundings = sky.fromEquirectangular(assets.env);
  sky.dispose();
  scene.environment = surroundings.texture;

  const reflection = createReflection(small ? 0.35 : 0.5);
  const film = createFilm(renderer, { samples: small ? 2 : 4, motionBlur: !still });
  const room = place(scene, assets.room, roomSurface(assets, reflection, shared));
  room.castShadow = !small;
  room.receiveShadow = true;
  const tiles = createTiles(tileSurface(assets, shared));
  const fan = createFan(still ? 1 : small ? 6 : 12);
  scene.add(tiles, createBeans(), createCaseEdges(), fan.root);
  const tv = createTv(options.restaurant, options.fonts, small ? 1 : 1.5, anisotropy, still);
  const screen = tvMaterial(tv.texture, shared);
  scene.add(tvPlane(screen.material));

  const bulbs = LAMPS.map((lamp) => {
    const bulb = new THREE.PointLight('#ffb066', 0, 6, 2);
    bulb.position.set(lamp.x, lamp.y, lamp.z);
    scene.add(bulb);
    return bulb;
  });
  const key = new THREE.SpotLight('#ffc48a', 0, 9, 0.82, 0.75, 2);
  key.position.set(...KEY_LIGHT.from);
  key.target.position.set(...KEY_LIGHT.to);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(small ? 1024 : 2048);
  key.shadow.camera.near = 0.2;
  key.shadow.camera.far = 6;
  key.shadow.normalBias = 0.012;
  key.shadow.bias = -0.0006;
  key.shadow.radius = 5;
  scene.add(key, key.target);

  const air = new THREE.Group();
  CHAI.forEach((cup, i) => {
    const steam = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.34), steamMaterial(i + 1, shared));
    steam.position.set(cup.x, cup.y + 0.17, cup.z);
    air.add(steam);
  });
  const glass = place(scene, assets.glass, glassMaterial(assets.env, shared));
  glass.renderOrder = 3;
  LAMPS.forEach((_, i) => air.add(lightCone(i, small ? 8 : 18, shared)));
  air.add(createDust(small ? 60 : 140, ratio, shared));
  const spark = createSpark(ratio);
  air.add(spark.points);
  air.renderOrder = 4;
  air.traverse((object) => object.layers.set(AIR));
  scene.add(air);
  const eye = createCamera(canvas, still);
  eye.camera.layers.enable(AIR);

  let on = still;
  let switchedAt = still ? -SETTLED_MS : Number.NaN;
  let pulseAt = Number.NEGATIVE_INFINITY;
  let last = performance.now();
  let slow = { frames: 0, ms: 0 };

  /** Sets every light for this moment. True while the lights are changing. */
  function light(now: number): boolean {
    const since = now - switchedAt;
    const lights = Number.isNaN(since) ? LIGHTS_OFF : since >= SETTLED_MS ? (on ? LIGHTS_ON : LIGHTS_OFF) : lightsAt(on, since);
    const pulse = Math.max(0, 1 - (now - pulseAt) / PULSE_MS);
    shared.uTv.value = lights.tv * (now >= pulseAt ? 1 + 0.35 * pulse * pulse : 1);
    shared.uLamps.value.set(...lights.lamps);
    shared.uMoon.value = lights.moon;
    screen.open.value = lights.open;
    lights.lamps.forEach((lamp, i) => {
      bulbs[i].intensity = lamp * BULB_CANDELA;
    });
    const lamps = (lights.lamps[0] + lights.lamps[1] + lights.lamps[2]) / 3;
    key.intensity = lamps * KEY_CANDELA;
    scene.environmentIntensity = 1.15 * lamps + 0.22 * Math.min(1, lights.tv) + 0.06 * lights.moon;
    return since < SETTLED_MS + 100 || pulse > 0;
  }

  /** Drops the pixel ratio a step when the device can't keep up. */
  function watchSpeed(ms: number): void {
    if (ms > 250) return;
    slow = { frames: slow.frames + 1, ms: slow.ms + ms };
    if (slow.frames < SAMPLE_FRAMES) return;
    if (slow.ms / slow.frames > SLOW_FRAME_MS && ratio > 1) {
      ratio = Math.max(1, ratio - 0.5);
      renderer.setPixelRatio(ratio);
      resize();
    } else if (slow.ms / slow.frames > SLOW_FRAME_MS) film.setBloom(false);
    slow = { frames: 0, ms: 0 };
  }

  function draw(now: number): void {
    fan.turn(shared.uTime.value);
    renderer.shadowMap.needsUpdate = true;
    eye.camera.updateMatrixWorld();
    reflection.render(renderer, scene, eye.camera);
    film.render(scene, eye.camera, now / 1000);
  }

  let dirty = true;
  function frame(): void {
    const now = performance.now();
    const ms = now - last;
    last = now;
    const changing = [light(now), tv.update(now, on ? now - switchedAt : Number.POSITIVE_INFINITY), eye.step(now, Math.min(0.1, ms / 1000)), spark.step(now)].some(Boolean);
    if (still && !changing && !dirty) return;
    dirty = false;
    if (!still) {
      shared.uTime.value = now / 1000;
      watchSpeed(ms);
    }
    draw(now);
  }

  function resize(): void {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const pixels = renderer.getDrawingBufferSize(new THREE.Vector2());
    reflection.resize(pixels.x, pixels.y);
    film.resize(pixels.x, pixels.y);
    eye.resize(width, height);
    dirty = true;
  }

  function setPower(next: boolean): void {
    if (next === on && !Number.isNaN(switchedAt)) return;
    const first = Number.isNaN(switchedAt);
    on = next;
    switchedAt = still ? performance.now() - SETTLED_MS : performance.now();
    if (first) eye.arrive(performance.now());
    dirty = true;
  }

  let onScreen = false;
  let running = false;
  const sync = (): void => {
    const should = onScreen && !document.hidden;
    if (should === running) return;
    running = should;
    last = performance.now();
    renderer.setAnimationLoop(should ? frame : null);
  };
  const io = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    sync();
  });
  io.observe(container);
  document.addEventListener('visibilitychange', sync);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  // Uploads the maps and compiles the shaders before anything is shown, so the lights come on without a hitch.
  light(performance.now());
  tv.update(performance.now(), Number.POSITIVE_INFINITY);
  eye.step(performance.now(), 0);
  draw(performance.now());

  return {
    setView: (view) => eye.setView(view, performance.now()),
    setPower,
    change(restaurant, dishId, from) {
      const now = performance.now();
      if (!on) setPower(true);
      if (still) {
        tv.change(restaurant, dishId, now);
        return;
      }
      const box = canvas.getBoundingClientRect();
      const start = new THREE.Vector2(((from.x - box.left) / box.width) * 2 - 1, 1 - ((from.y - box.top) / box.height) * 2).clampScalar(-1.05, 1.05);
      spark.send(eye.camera, start, now);
      pulseAt = now + SPARK_MS;
      tv.change(restaurant, dishId, pulseAt);
    },
    dispose() {
      renderer.setAnimationLoop(null);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', sync);
      eye.dispose();
      disposeTree(scene);
      for (const asset of Object.values(assets)) asset.dispose();
      surroundings.dispose();
      reflection.dispose();
      film.dispose();
      key.shadow.map?.dispose();
      abandon();
      canvas.remove();
    },
  };
}

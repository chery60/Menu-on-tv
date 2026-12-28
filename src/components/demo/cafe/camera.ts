import * as THREE from 'three';
import { LOOK, shotFor, TV_SCREEN, type CafeView, type Shot } from './layout';

const GLIDE_S = 1.5;
/** How much closer the view starts, as a share of its angle. */
const OPENING_FOV = 0.86;
/** Share of the remaining distance covered each second while following the pointer. */
const FOLLOW = 5;
const HOVER_SIDE = 0.055;
const HOVER_UP = 0.022;
const DRAG_RADIANS = 0.9;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const ease = (k: number): number => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const mixShot = (a: Shot, b: Shot, k: number): Shot => ({ distance: mix(a.distance, b.distance, k), fov: mix(a.fov, b.fov, k), targetY: mix(a.targetY, b.targetY, k), shift: mix(a.shift, b.shift, k) });

export interface CafeCamera {
  readonly camera: THREE.PerspectiveCamera;
  resize(width: number, height: number): void;
  setView(view: CafeView, now: number): void;
  /** Pulls back slowly, as the lights come on. */
  arrive(now: number): void;
  /** Moves the camera; true while it is still moving. */
  step(now: number, dt: number): boolean;
  dispose(): void;
}

/**
 * The visitor's eye: rests in front of the counter, leans with the mouse, turns with a sideways drag and glides to
 * the TV and back. It never zooms or traps the page's scroll, and stays where the baked set has no edges.
 */
export function createCamera(canvas: HTMLCanvasElement, still: boolean): CafeCamera {
  const camera = new THREE.PerspectiveCamera(35, 1, 0.2, 30);
  let size = { width: 1, height: 1 };
  let view: CafeView = 'room';
  let shot = shotFor(view, 1, false);
  let glide: { from: Shot; start: number; seconds: number } | null = null;
  let turn = { side: 0, up: 0 };
  let hover = { side: 0, up: 0 };
  let shown = { side: 0, up: 0 };
  let drag: { id: number; x: number; y: number; from: { side: number; up: number } } | null = null;
  let dirty = true;
  /** Until the lights come on the camera waits a little closer, where its slow pull back begins. */
  let waiting = !still;

  const beside = (): boolean => canvas.closest('[data-beside]') !== null && matchMedia('(min-width: 1000px)').matches;
  const target = (): Shot => shotFor(view, size.width / size.height, beside());
  const opening = (): Shot => ({ ...target(), fov: target().fov * OPENING_FOV });

  function apply(): void {
    const reach = view === 'tv' ? 0.6 : 1;
    const side = clamp(shown.side, -LOOK.side, LOOK.side) * reach;
    const up = clamp(shown.up, -LOOK.down, LOOK.up) * reach;
    camera.position.set(Math.sin(side) * Math.cos(up) * shot.distance, shot.targetY + Math.sin(up) * shot.distance, TV_SCREEN.z + Math.cos(side) * Math.cos(up) * shot.distance);
    camera.lookAt(0, shot.targetY, TV_SCREEN.z);
    camera.fov = shot.fov;
    camera.aspect = size.width / size.height;
    camera.setViewOffset(size.width, size.height, -shot.shift * size.width, 0, size.width, size.height);
  }

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: turn };
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent): void => {
    if (drag?.id === event.pointerId) {
      const span = Math.max(320, size.width);
      const side = clamp(drag.from.side - ((event.clientX - drag.x) / span) * DRAG_RADIANS, -LOOK.side, LOOK.side);
      const up = event.pointerType === 'touch' ? drag.from.up : clamp(drag.from.up + ((event.clientY - drag.y) / span) * DRAG_RADIANS * 0.5, -LOOK.down, LOOK.up);
      turn = { side, up };
    } else if (event.pointerType === 'mouse' && !still) {
      const box = canvas.getBoundingClientRect();
      hover = { side: ((event.clientX - box.left) / box.width - 0.5) * 2 * HOVER_SIDE, up: ((event.clientY - box.top) / box.height - 0.5) * 2 * HOVER_UP };
    }
  };
  const onUp = (event: PointerEvent): void => {
    if (drag?.id === event.pointerId) drag = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  return {
    camera,
    resize(width, height) {
      size = { width, height };
      if (!glide) shot = waiting ? opening() : target();
      dirty = true;
    },
    setView(next, now) {
      view = next;
      waiting = false;
      turn = { side: 0, up: 0 };
      if (still) shot = target();
      else glide = { from: shot, start: now, seconds: GLIDE_S };
      dirty = true;
    },
    arrive(now) {
      if (still) return;
      waiting = false;
      shot = opening();
      glide = { from: shot, start: now, seconds: 3.4 };
    },
    step(now, dt) {
      if (glide) {
        const k = Math.min(1, (now - glide.start) / 1000 / glide.seconds);
        shot = mixShot(glide.from, target(), ease(k));
        if (k >= 1) glide = null;
        dirty = true;
      }
      const goal = { side: turn.side + hover.side, up: turn.up + hover.up };
      const k = still ? 1 : 1 - Math.exp(-FOLLOW * dt);
      const next = { side: mix(shown.side, goal.side, k), up: mix(shown.up, goal.up, k) };
      if (Math.abs(next.side - shown.side) + Math.abs(next.up - shown.up) > 1e-5) dirty = true;
      shown = next;
      if (!dirty) return false;
      apply();
      dirty = false;
      return true;
    },
    dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    },
  };
}

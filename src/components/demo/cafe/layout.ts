/*
 * Where things are in the baked café, in metres. The model is baked for these positions
 * (docs/demo-cafe.md), so moving one here means baking the room again.
 */
export const TV_SCREEN = { x: 0, y: 2.12, z: -1.5194, width: 1.72, height: 0.9675 } as const;
export const LAMPS = [
  { x: -1.25, y: 2.6, z: -0.05 },
  { x: 0, y: 2.6, z: -0.05 },
  { x: 1.25, y: 2.6, z: -0.05 },
] as const;
/** The glasses of chai on the counter, at the tea's surface. */
export const CHAI = [
  { x: 0.24, y: 1.08, z: 0.02 },
  { x: -0.27, y: 1.08, z: -0.05 },
  { x: 0.33, y: 1.08, z: -0.1 },
] as const;

/** The polished top of the counter, which mirrors the room. */
export const COUNTER = { y: 1, back: -0.53, front: 0.21 } as const;
/** The tiled band behind the counter. Its baked light covers `mapWidth` by `height`; tiles start at `from`, where the counter hides the rest. */
export const TILES = { z: -1.59, from: 0.735, height: 1.36, mapWidth: 9, halfWidth: 3.7 } as const;
export const COFFEE_JAR = { x: -0.93, y: 1.012, z: -0.3, radius: 0.047, height: 0.14 } as const;
export const FAN = { x: 0.62, y: 2.86, z: -0.75, blade: 0.5, ceiling: 3.4 } as const;
/** The glass case over the bakes, open at the back. */
export const CASE = { left: 0.47, right: 1.09, front: 0.022, back: -0.34, floor: 1.002, lid: 1.262 } as const;
/** The spotlight on the ceiling whose shadows move with the fan. */
export const KEY_LIGHT = { from: [0.9, 3.36, 0.55], to: [0.15, 1.2, -1.1] } as const;

export type CafeView = 'room' | 'tv';

export interface Shot {
  /** Straight-on distance from the target, metres. */
  readonly distance: number;
  /** Vertical field of view, degrees. */
  readonly fov: number;
  readonly targetY: number;
  /** How far the picture slides right, as a share of the width, to leave the left for words. */
  readonly shift: number;
}

/** How far a visitor can look around before the edge of the set would show, radians. */
export const LOOK = { side: 0.24, up: 0.12, down: 0.06 } as const;

const DEGREES = 180 / Math.PI;
const fovFor = (halfHeight: number, distance: number): number => 2 * Math.atan(halfHeight / distance) * DEGREES;

/** The camera for a view on a stage of this shape. `beside` is true when the words and controls sit over the stage's left. */
export function shotFor(view: CafeView, aspect: number, beside: boolean): Shot {
  const shift = beside ? 0.16 : 0;
  if (view === 'tv') {
    const distance = 2.6;
    const share = beside ? 0.62 : 0.94;
    const halfHeight = Math.max(TV_SCREEN.height / 2 / 0.82, TV_SCREEN.width / 2 / share / aspect);
    return { distance, fov: fovFor(halfHeight, distance), targetY: TV_SCREEN.y - 0.03, shift };
  }
  if (beside) return { distance: 4.5, fov: 37.5, targetY: 1.8, shift };
  const distance = 4.9;
  // On a narrow stage the TV fills most of the width, whatever the height.
  return { distance, fov: Math.max(30, Math.min(48, fovFor(1.16 / aspect, distance))), targetY: aspect < 1 ? 1.8 : 1.86, shift };
}

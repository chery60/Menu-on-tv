/** How bright each light in the café is, 0 to 1 (the TV overshoots a little as it wakes). */
export interface Lights {
  readonly tv: number;
  /** How far the picture has opened from a line to the full screen. */
  readonly open: number;
  /** The three lamps over the counter, left to right. */
  readonly lamps: readonly [number, number, number];
  readonly moon: number;
}

const MOON_LIT = 0.17;
const LAMP_STARTS_MS = [700, 1060, 1420] as const;
/** The TV shows the wordmark until now, then the menu. */
export const MENU_AT_MS = 1150;
/** After this both sequences have settled. */
export const SETTLED_MS = 2400;

export const LIGHTS_ON: Lights = { tv: 1, open: 1, lamps: [1, 1, 1], moon: MOON_LIT };
export const LIGHTS_OFF: Lights = { tv: 0, open: 0, lamps: [0, 0, 0], moon: 1 };

const ramp = (ms: number, from: number, to: number): number => Math.min(1, Math.max(0, (ms - from) / (to - from)));
const smooth = (k: number): number => k * k * (3 - 2 * k);

/** A lamp catching: a blink, a dip, then steady. */
function lampAt(ms: number): number {
  if (ms <= 0) return 0;
  if (ms < 60) return 0.85;
  if (ms < 130) return 0.12;
  if (ms < 180) return 0.7;
  if (ms < 230) return 0.3;
  return 0.75 + 0.25 * smooth(ramp(ms, 230, 520));
}

/** The café's lights `ms` after the TV was turned on or off: the TV wakes first, its light fills the room, then the lamps catch one by one. */
export function lightsAt(on: boolean, ms: number): Lights {
  if (ms >= SETTLED_MS) return on ? LIGHTS_ON : LIGHTS_OFF;
  if (on) {
    const wake = smooth(ramp(ms, 90, 420));
    const settle = smooth(ramp(ms, 420, 1100));
    return {
      tv: wake * (1.35 - 0.35 * settle),
      open: smooth(ramp(ms, 60, 330)),
      lamps: [lampAt(ms - LAMP_STARTS_MS[0]), lampAt(ms - LAMP_STARTS_MS[1]), lampAt(ms - LAMP_STARTS_MS[2])],
      moon: 1 - (1 - MOON_LIT) * smooth(ramp(ms, 200, 1600)),
    };
  }
  const lamp = (delay: number): number => 1 - smooth(ramp(ms, delay, delay + 220));
  return { tv: 1 - smooth(ramp(ms, 420, 640)), open: 1 - smooth(ramp(ms, 400, 620)), lamps: [lamp(0), lamp(110), lamp(220)], moon: MOON_LIT + (1 - MOON_LIT) * smooth(ramp(ms, 300, 1900)) };
}

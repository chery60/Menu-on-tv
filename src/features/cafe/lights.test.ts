import { describe, expect, it } from 'vitest';
import { LIGHTS_OFF, LIGHTS_ON, lightsAt, SETTLED_MS } from './lights';

describe('lightsAt', () => {
  it('starts dark and ends fully lit when the TV is turned on', () => {
    expect(lightsAt(true, 0)).toEqual(LIGHTS_OFF);
    expect(lightsAt(true, SETTLED_MS)).toEqual(LIGHTS_ON);
  });

  it('lights the TV before any lamp, then the lamps from left to right', () => {
    const early = lightsAt(true, 500);
    expect(early.tv).toBeGreaterThan(1);
    expect(early.lamps).toEqual([0, 0, 0]);

    const middle = lightsAt(true, 1300);
    expect(middle.lamps[0]).toBeGreaterThan(0.7);
    expect(middle.lamps[2]).toBe(0);
  });

  it('starts lit and ends in moonlight when the TV is turned off', () => {
    expect(lightsAt(false, 0)).toEqual(LIGHTS_ON);
    expect(lightsAt(false, SETTLED_MS)).toEqual(LIGHTS_OFF);
  });

  it('has settled by SETTLED_MS, with no jump at the end', () => {
    for (const on of [true, false]) {
      const last = lightsAt(on, SETTLED_MS - 1);
      const end = lightsAt(on, SETTLED_MS);
      expect(last.tv).toBeCloseTo(end.tv, 3);
      expect(last.moon).toBeCloseTo(end.moon, 3);
      last.lamps.forEach((lamp, i) => expect(lamp).toBeCloseTo(end.lamps[i], 3));
    }
  });
});

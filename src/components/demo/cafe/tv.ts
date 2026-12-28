import * as THREE from 'three';
import { MENU_AT_MS } from '@/features/cafe/lights';
import { cafeRestaurant, pageOf } from '@/features/cafe/menu';
import { tvFrame } from '@/features/cafe/tv-frame';
import type { Restaurant } from '@/features/screen/types';
import { ASSETS } from './assets';
import { drawBoot, drawTv, TV_SIZE, type TvFonts } from './tv-canvas';

const COMBO_PHOTO = `${ASSETS}/combo.webp`;
const WIPE_MS = 620;
/** The changed dish stays on screen this long before the menu moves on. */
const HOLD_MS = 9000;

export interface CafeTv {
  readonly texture: THREE.CanvasTexture;
  /** Puts an edited menu on, running the wipe over the dish that changed from `at`. */
  change(next: Restaurant, dishId: string, at: number): void;
  /** Redraws when the picture has changed; `sinceOn` is how long the TV has been on. */
  update(now: number, sinceOn: number): boolean;
}

interface Change {
  readonly id: string;
  readonly before: Restaurant;
  readonly at: number;
  readonly page: number;
}

/** The TV in the café, playing the loop a real Split screen plays. */
export function createTv(first: Restaurant, fonts: TvFonts, scale: number, anisotropy: number, still: boolean): CafeTv {
  const canvas = document.createElement('canvas');
  canvas.width = TV_SIZE.width * scale;
  canvas.height = TV_SIZE.height * scale;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;

  // Until the photo arrives, or if it never does, the combo shows its emoji as a dish with no photo does.
  const photo = new Image();
  photo.onload = () => {
    revision += 1;
  };
  photo.src = COMBO_PHOTO;

  let restaurant = cafeRestaurant(first);
  let revision = 0;
  let change: Change | null = null;
  let shown = '';

  function paint(key: string, draw: () => void): boolean {
    if (key === shown) return false;
    shown = key;
    draw();
    texture.needsUpdate = true;
    return true;
  }

  return {
    texture,
    change(next, dishId, at) {
      change = { id: dishId, before: restaurant, at, page: pageOf(next, dishId) };
      restaurant = cafeRestaurant(next);
      revision += 1;
    },
    update(now, sinceOn) {
      if (sinceOn < MENU_AT_MS && !still) return paint('boot', () => drawBoot(canvas, fonts));
      if (change && now > change.at + HOLD_MS) change = null;
      const waiting = change !== null && now < change.at;
      const k = change && !still ? (now - change.at) / WIPE_MS : 1;
      const wiping = change !== null && k > 0 && k < 1;
      const menu = change && (waiting || (wiping && k < 0.5)) ? change.before : restaurant;
      const frame = tvFrame(menu, Date.now(), waiting ? undefined : change?.page);
      const wipe = change && wiping ? { id: change.id, k } : undefined;
      return paint(`${frame.key}:${revision}:${waiting}:${wipe ? k.toFixed(2) : ''}`, () => drawTv(canvas, frame, menu, fonts, { wipe, photo: photo.naturalWidth > 0 ? photo : undefined }));
    },
  };
}

import * as THREE from 'three';
import { COUNTER } from './layout';

export interface Reflection {
  /** The reflected picture. Empty while it is being drawn: a surface can't read the picture it is being drawn into. */
  readonly picture: { value: THREE.Texture | null };
  /** Takes a world position to its place in the reflected picture. */
  readonly matrix: THREE.Matrix4;
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const FLIP = new THREE.Matrix4().makeScale(1, -1, 1).setPosition(0, 2 * COUNTER.y, 0);

/**
 * A planar reflection in the counter: the scene drawn again from under it, upside down, and clipped at its surface.
 * The picture has mipmaps, so the counter can read a softer one where it is rougher.
 */
export function createReflection(scale: number): Reflection {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const eye = new THREE.PerspectiveCamera();
  eye.matrixAutoUpdate = false;
  const matrix = new THREE.Matrix4();
  const picture: { value: THREE.Texture | null } = { value: target.texture };
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const corner = new THREE.Vector4();

  return {
    picture,
    matrix,
    resize(width, height) {
      target.setSize(Math.max(4, Math.round(width * scale)), Math.max(4, Math.round(height * scale)));
    },
    render(renderer, scene, camera) {
      // Mirroring the world and the picture's own Y keeps the winding of every triangle, so culling still works.
      eye.matrixWorld.copy(FLIP).multiply(camera.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1));
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
      const projection = eye.projectionMatrix.copy(camera.projectionMatrix);
      // The lens shift is horizontal only, so turning the picture over leaves the projection as it is.
      matrix.copy(BIAS).multiply(projection).multiply(eye.matrixWorldInverse);
      // An oblique near plane (Lengyel) cuts off everything under the counter's surface.
      plane.set(new THREE.Vector3(0, 1, 0), -COUNTER.y - 0.002).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const e = projection.elements;
      corner.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
      clip.multiplyScalar(2 / clip.dot(corner));
      [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];
      eye.projectionMatrixInverse.copy(projection).invert();
      eye.matrixWorldAutoUpdate = false;
      picture.value = null;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, eye);
      renderer.setRenderTarget(null);
      picture.value = target.texture;
    },
    dispose: () => target.dispose(),
  };
}

import * as THREE from 'three';

/** Values every material reads, so one light change reaches the whole room. */
export interface CafeUniforms {
  readonly uTv: { value: number };
  readonly uLamps: { value: THREE.Vector3 };
  readonly uMoon: { value: number };
  readonly uTime: { value: number };
}

export const createUniforms = (): CafeUniforms => ({ uTv: { value: 0 }, uLamps: { value: new THREE.Vector3() }, uMoon: { value: 1 }, uTime: { value: 0 } });

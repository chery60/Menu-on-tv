import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** Where the café's files live. A new bake gets a new folder, because browsers keep these for good. */
export const ASSETS = '/demo/cafe-1';

export interface CafeAssets {
  readonly room: THREE.BufferGeometry;
  readonly glass: THREE.BufferGeometry;
  /** Baked soft light: the lamps', the TV's and the moon's. */
  readonly warm: THREE.Texture;
  readonly tv: THREE.Texture;
  readonly moon: THREE.Texture;
  /** The same three, falling on the tiled wall. */
  readonly wallWarm: THREE.Texture;
  readonly wallTv: THREE.Texture;
  readonly wallMoon: THREE.Texture;
  /** What the surfaces are made of: colour, direction, and roughness with metal. */
  readonly base: THREE.Texture;
  readonly normal: THREE.Texture;
  readonly orm: THREE.Texture;
  /** The lit room all around, for reflections. */
  readonly env: THREE.Texture;
}

async function loadGeometry(loader: GLTFLoader, name: string): Promise<THREE.BufferGeometry> {
  const gltf = await loader.loadAsync(`${ASSETS}/${name}.glb`);
  let found: THREE.BufferGeometry | undefined;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh && !found) {
      found = object.geometry as THREE.BufferGeometry;
      // Quantised positions are scaled back by the node; the mesh keeps that transform.
      found.userData = { matrix: object.matrixWorld.clone() };
    }
  });
  if (!found) throw new Error(`No mesh in ${name}.glb`);
  return found;
}

async function loadMap(name: string, anisotropy: number, colorSpace: THREE.ColorSpace = THREE.NoColorSpace): Promise<THREE.Texture> {
  const texture = await new THREE.TextureLoader().loadAsync(`${ASSETS}/${name}`);
  texture.flipY = false;
  texture.colorSpace = colorSpace;
  texture.anisotropy = anisotropy;
  return texture;
}

/** Fetches the baked room together; `small` picks the lighter maps for phones. */
export async function loadCafe(small: boolean, anisotropy: number): Promise<CafeAssets> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const size = small ? 1024 : 2048;
  // The light maps hold light, cube-root coded, so they load as plain numbers; only `base` and `env` are colours.
  const [room, glass, warm, tv, moon, wallWarm, wallTv, wallMoon, base, normal, orm, env] = await Promise.all([
    loadGeometry(loader, 'room'),
    loadGeometry(loader, 'glass'),
    loadMap(`warm-${size * 2}.avif`, anisotropy),
    loadMap(`tv-${size}.avif`, anisotropy),
    loadMap(`moon-${size}.avif`, anisotropy),
    loadMap('wall-warm.webp', 1),
    loadMap('wall-tv.webp', 1),
    loadMap('wall-moon.webp', 1),
    loadMap(`base-${size}.avif`, anisotropy, THREE.SRGBColorSpace),
    loadMap(`normal-${size}.avif`, anisotropy),
    loadMap(`orm-${size}.avif`, anisotropy),
    loadMap('env.webp', 1, THREE.SRGBColorSpace),
  ]);
  env.flipY = true;
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.wrapS = THREE.RepeatWrapping;
  env.generateMipmaps = false;
  env.minFilter = THREE.LinearFilter;
  return { room, glass, warm, tv, moon, wallWarm, wallTv, wallMoon, base, normal, orm, env };
}

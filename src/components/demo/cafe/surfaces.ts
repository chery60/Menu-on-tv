import * as THREE from 'three';
import type { CafeAssets } from './assets';
import { COUNTER, LAMPS, TILES } from './layout';
import type { Reflection } from './reflection';
import type { CafeUniforms } from './uniforms';

/** The brightest value each baked map holds; the maps store the cube root of light / range, which keeps the dark walls smooth (docs/demo-cafe.md). */
const RANGE = { warm: 3, tv: 2, moon: 0.5, wall: 4 } as const;

const PARS = /* glsl */ `
  uniform float uTv, uMoon;
  uniform vec3 uLamps;
  varying vec3 vWorldAt;
  vec3 unpack(sampler2D map, vec2 at, float range) { vec3 c = texture2D(map, at).rgb; return c * c * c * range; }
  /** Each lamp's share of the lamplight here, so they can come on one by one. */
  float lampShare() {
    vec3 d = (vec3(vWorldAt.x) - vec3(${LAMPS.map((lamp) => lamp.x.toFixed(2)).join(', ')})) / 0.85;
    vec3 near = exp(-d * d) + 0.02;
    return dot(near, uLamps) / (near.x + near.y + near.z);
  }`;

interface Patch {
  readonly uniforms: Record<string, THREE.IUniform>;
  readonly pars: string;
  /** Sets `baked`, the diffuse light Blender worked out, and `open`, how much of the room the surface can see. */
  readonly baked: string;
  /** May replace `radiance`, the light arriving along the mirror direction. */
  readonly mirror?: string;
  readonly key: string;
}

/**
 * Lets a standard PBR material take its soft light from a bake. The lamps then only add highlights (their diffuse
 * light is in the bake already), and the key light adds both, because its shadows move and it is not baked.
 */
function withBakedLight(material: THREE.MeshStandardMaterial, shared: CafeUniforms, patch: Patch): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, patch.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorldAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\nvWorldAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWorldAt = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif');
    const lamps = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', 'reflectedLight.directDiffuse = vec3(0.0);\n#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS}\n${patch.pars}`)
      .replace('#include <lights_fragment_begin>', `${patch.baked}\n${lamps}\nreflectedLight.directSpecular *= open;`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\niblIrradiance = vec3(0.0);\nradiance *= open;\n${patch.mirror ?? ''}`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse += baked;');
  };
  material.customProgramCacheKey = () => patch.key;
  return material;
}

/** The whole modelled room as one PBR surface: baked soft light, live highlights, and a mirror in the polished counter. */
export function roomSurface(assets: CafeAssets, reflection: Reflection, shared: CafeUniforms): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: assets.base, normalMap: assets.normal, normalMapType: THREE.ObjectSpaceNormalMap, roughnessMap: assets.orm, metalnessMap: assets.orm, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  return withBakedLight(material, shared, {
    key: 'cafe-room',
    uniforms: { tWarm: { value: assets.warm }, tTv: { value: assets.tv }, tMoon: { value: assets.moon }, tMirror: reflection.picture, uMirror: { value: reflection.matrix } },
    pars: 'uniform sampler2D tWarm, tTv, tMoon, tMirror;\nuniform mat4 uMirror;',
    baked: /* glsl */ `
      vec3 baked = unpack(tWarm, vMapUv, ${RANGE.warm.toFixed(1)}) * lampShare() + unpack(tTv, vMapUv, ${RANGE.tv.toFixed(1)}) * uTv + unpack(tMoon, vMapUv, ${RANGE.moon.toFixed(1)}) * uMoon;
      // The strips of light behind the TV graze the painted wall, so their own amber shows as well as the wall's green.
      vec2 strip = vec2(max(0.0, abs(vWorldAt.x) - 0.78), min(abs(vWorldAt.y - 2.62), abs(vWorldAt.y - 1.62)));
      baked += vec3(0.27, 0.085, 0.010) * uTv * exp(-length(strip) * 10.0) * step(vWorldAt.z, -1.57);
      bool counter = abs(vWorldAt.y - ${COUNTER.y.toFixed(3)}) < 0.004 && vWorldAt.z > ${COUNTER.back.toFixed(2)} && vWorldAt.z < ${COUNTER.front.toFixed(2)};
      // Polished: darker under its lacquer, and smooth enough to mirror what stands on it.
      if (counter) { baked *= 0.5; material.roughness = 0.1 + 0.25 * roughnessFactor; }
      float seen = dot(baked, vec3(0.3, 0.6, 0.1)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)), 0.03);
      float open = mix(clamp(seen * 1.6 + 0.12, 0.0, 1.0), 1.0, metalnessFactor);`,
    mirror: /* glsl */ `
      if (counter) {
        vec4 at = uMirror * vec4(vWorldAt, 1.0);
        vec3 up = inverseTransformDirection(normal, viewMatrix);
        vec2 uvMirror = at.xy / at.w + up.xz * 0.05;
        float blur = roughnessFactor * 3.0;
        vec3 mirror = vec3(0.0);
        for (int i = -2; i <= 2; i++) mirror += textureLod(tMirror, uvMirror + vec2(0.0, float(i) * 0.006 * blur), blur).rgb;
        // Five samples, and twice the strength of bare stone: the lacquer over it.
        radiance = mirror * 0.4;
      }`,
  });
}

/** Glazed tiles: each one is its own piece, and all of them share the wall's baked light. */
export function tileSurface(assets: CafeAssets, shared: CafeUniforms): THREE.MeshStandardMaterial {
  return withBakedLight(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.16, metalness: 0 }), shared, {
    key: 'cafe-tiles',
    uniforms: { tWarm: { value: assets.wallWarm }, tTv: { value: assets.wallTv }, tMoon: { value: assets.wallMoon } },
    pars: 'uniform sampler2D tWarm, tTv, tMoon;',
    baked: /* glsl */ `
      vec2 wall = vec2(vWorldAt.x / ${TILES.mapWidth.toFixed(1)} + 0.5, 1.0 - vWorldAt.y / ${TILES.height.toFixed(2)});
      vec3 falling = unpack(tWarm, wall, ${RANGE.wall.toFixed(1)}) * lampShare() + unpack(tTv, wall, ${RANGE.wall.toFixed(1)}) * uTv + unpack(tMoon, wall, ${RANGE.wall.toFixed(1)}) * uMoon;
      vec3 baked = falling * diffuseColor.rgb;
      float open = clamp(dot(falling, vec3(0.33)) * 3.0 + 0.15, 0.0, 1.0);`,
  });
}

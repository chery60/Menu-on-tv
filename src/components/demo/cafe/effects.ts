import * as THREE from 'three';
import { LAMPS, TV_SCREEN } from './layout';
import type { CafeUniforms } from './uniforms';

/** Clear glass: almost nothing face on, the room's reflection at its edges. */
export function glassMaterial(env: THREE.Texture, shared: CafeUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, tEnv: { value: env } },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorld;
      void main() {
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tEnv;
      uniform float uTv, uMoon;
      uniform vec3 uLamps;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      void main() {
        vec3 eye = normalize(vWorld - cameraPosition);
        vec3 n = normalize(vNormalW);
        if (dot(n, eye) > 0.0) n = -n;
        float edge = 0.04 + 0.96 * pow(1.0 - abs(dot(n, eye)), 4.0);
        vec3 r = reflect(eye, n);
        vec2 at = vec2(atan(r.x, -r.z) / 6.2831853 + 0.5, asin(clamp(r.y, -1.0, 1.0)) / 3.14159265 + 0.5);
        vec3 room = texture2D(tEnv, at).rgb;
        room = min(room, vec3(0.2));
        float level = 0.25 * uTv + 0.25 * (uLamps.x + uLamps.y + uLamps.z) + 0.05 * uMoon;
        gl_FragColor = vec4(room * level * edge, edge * 0.22);
      }`,
  });
}

/** Bright enough that white menus read as light, not paper, and below where the bloom starts. */
const TV_BRIGHTNESS = 1.12;

/** The TV's picture: opens from a bright line as it wakes, and is a dark, faintly shining panel when it is off. */
export function tvMaterial(picture: THREE.Texture, shared: CafeUniforms): { readonly material: THREE.ShaderMaterial; readonly open: { value: number } } {
  const open = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, tPicture: { value: picture }, uOpen: open },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tPicture;
      uniform float uTv, uOpen, uMoon;
      varying vec2 vUv;
      void main() {
        vec3 picture = texture2D(tPicture, vUv).rgb;
        float from = abs(vUv.y - 0.5) * 2.0;
        float shown = step(from, uOpen * 1.02) * step(0.001, uOpen);
        vec3 lit = mix(vec3(1.0), picture, smoothstep(0.75, 1.0, uOpen));
        float sheen = 0.010 + 0.022 * smoothstep(0.55, 0.0, abs(vUv.x * 0.8 + vUv.y * 0.5 - 0.95));
        vec3 off = vec3(0.35, 0.55, 1.0) * sheen * uMoon;
        gl_FragColor = vec4(mix(off, lit * min(max(uTv, 1.0 - uOpen), 1.4) * ${TV_BRIGHTNESS.toFixed(2)}, shown), 1.0);
      }`,
  });
  return { material, open };
}

/** Steam off a glass of chai: noise climbing a card that turns to the camera. */
export function steamMaterial(seed: number, shared: CafeUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed, uTv, uMoon;
      uniform vec3 uLamps;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        float t = uTime * 0.32 + uSeed * 7.0;
        float sway = (noise(vec2(vUv.y * 2.2 - t, uSeed)) - 0.5) * vUv.y * 0.9;
        float x = (vUv.x - 0.5 + sway) / (0.16 + vUv.y * 0.26);
        float body = exp(-x * x * 2.2);
        float wisps = smoothstep(0.32, 0.85, noise(vec2(x * 1.3 + uSeed, vUv.y * 3.4 - t * 2.2)) * 0.6 + noise(vec2(x * 3.1, vUv.y * 7.0 - t * 3.6)) * 0.4);
        float fade = smoothstep(0.0, 0.12, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.6);
        float level = 0.06 * uMoon + 0.10 * uTv + 0.07 * (uLamps.x + uLamps.y + uLamps.z);
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.78) * body * wisps * fade * level, 1.0);
      }`,
  });
}

/** Where the TV's plane sits, ready to add to the scene. */
export function tvPlane(material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(TV_SCREEN.width, TV_SCREEN.height), material);
  mesh.position.set(TV_SCREEN.x, TV_SCREEN.y, TV_SCREEN.z);
  return mesh;
}

const CONE = { height: 1.62, radius: 1.02 } as const;

/**
 * Light you can see in the air under a lamp. Each pixel walks through the cone in steps and adds up the light
 * scattered on the way: dense at the lamp, thinning with distance, with slow drifts of dust in it.
 */
export function lightCone(lamp: number, steps: number, shared: CafeUniforms): THREE.Mesh {
  const geometry = new THREE.ConeGeometry(CONE.radius, CONE.height, 40, 1, true).translate(0, -CONE.height / 2, 0);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uLamp: { value: lamp } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vAt;
      varying vec3 vEye;
      void main() {
        vAt = position;
        vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLamps;
      uniform float uTime;
      uniform int uLamp;
      varying vec3 vAt;
      varying vec3 vEye;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 dir = normalize(vAt - vEye);
        float stride = ${((CONE.radius * 2) / 1).toFixed(2)} / float(${steps});
        float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float light = 0.0;
        for (int i = 0; i < ${steps}; i++) {
          vec3 p = vAt + dir * stride * (float(i) + start);
          float down = -p.y;
          if (down < 0.0 || down > ${CONE.height.toFixed(2)}) continue;
          float across = length(p.xz) / (${(CONE.radius / CONE.height).toFixed(3)} * down + 0.02);
          float beam = smoothstep(1.0, 0.25, across) / (0.12 + down * down * 1.5);
          light += beam * (0.55 + 0.9 * noise(p * 4.5 + vec3(uTime * 0.05, uTime * 0.09, 0.0))) * smoothstep(${CONE.height.toFixed(2)}, ${(CONE.height * 0.55).toFixed(2)}, down);
        }
        float on = uLamp == 0 ? uLamps.x : uLamp == 1 ? uLamps.y : uLamps.z;
        gl_FragColor = vec4(vec3(1.0, 0.6, 0.28) * light * stride * on * 0.055, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(LAMPS[lamp].x, LAMPS[lamp].y - 0.06, LAMPS[lamp].z);
  return mesh;
}

/** Dust drifting through the lamplight. */
export function createDust(count: number, pixelRatio: number, shared: CafeUniforms): THREE.Points {
  const seeds = Float32Array.from({ length: count * 3 }, (_, i) => (Math.sin(i * 127.1 + 3.7) * 43758.5453) % 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds.map(Math.abs), 3));
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uSize: { value: 5 * pixelRatio } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uSize;
      uniform vec3 uLamps;
      varying float vLight;
      void main() {
        vec3 at = fract(position + vec3(uTime * 0.006, uTime * 0.004 * (0.5 + position.x), 0.0));
        vec3 world = vec3((at.x - 0.5) * 4.6 + sin(uTime * 0.3 + position.z * 40.0) * 0.04, 1.05 + at.y * 1.5, -1.2 + at.z * 2.2);
        vec3 d = (vec3(world.x) - vec3(${LAMPS.map((lamp) => lamp.x.toFixed(2)).join(', ')})) / 0.6;
        vec4 view = viewMatrix * vec4(world, 1.0);
        vLight = dot(exp(-d * d), uLamps) * smoothstep(0.0, 0.15, at.y) * smoothstep(1.0, 0.8, at.y) * (0.4 + 0.6 * sin(uTime * 0.8 + position.x * 60.0));
        gl_Position = projectionMatrix * view;
        gl_PointSize = uSize * (0.5 + position.y) / max(0.7, -view.z);
      }`,
    fragmentShader: /* glsl */ `
      varying float vLight;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vec3(1.0, 0.75, 0.45) * smoothstep(1.0, 0.0, r) * max(0.0, vLight) * 0.4, 1.0);
      }`,
  });
  const dust = new THREE.Points(geometry, material);
  dust.frustumCulled = false;
  return dust;
}

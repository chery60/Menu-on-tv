import * as THREE from 'three';
import { TV_SCREEN } from './layout';

const COUNT = 110;
const SPACING = 0.0026;
export const SPARK_MS = 640;

export interface Spark {
  readonly points: THREE.Points;
  /** Sends the change from the controls (a corner of the picture) to the TV. */
  send(camera: THREE.PerspectiveCamera, from: THREE.Vector2, now: number): void;
  step(now: number): boolean;
}

/** The change itself, made visible: a chilli spark that flies from the owner's phone to the TV. */
export function createSpark(pixelRatio: number): Spark {
  const geometry = new THREE.BufferGeometry();
  const at = new Float32Array(COUNT * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('age', new THREE.BufferAttribute(Float32Array.from({ length: COUNT }, (_, i) => i / COUNT), 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uSize: { value: 44 * pixelRatio } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float age;
      uniform float uSize;
      varying float vAge;
      void main() {
        vAge = age;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = uSize * (1.0 - age * 0.86) / max(0.8, -view.z);
      }`,
    fragmentShader: /* glsl */ `
      varying float vAge;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float core = smoothstep(0.35, 0.0, r) * (1.0 - vAge);
        float halo = pow(max(0.0, 1.0 - r), 2.4) * (1.0 - vAge) * 0.8;
        gl_FragColor = vec4(vec3(1.0, 0.12, 0.012) * halo * 0.42 + vec3(1.0, 0.5, 0.2) * core * 0.9, 1.0);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.visible = false;
  let flight: { curve: THREE.QuadraticBezierCurve3; start: number } | null = null;
  const spot = new THREE.Vector3();

  return {
    points,
    send(camera, from, now) {
      const start = new THREE.Vector3(from.x, from.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(1.3).add(camera.position);
      const end = new THREE.Vector3(TV_SCREEN.x - TV_SCREEN.width * 0.2, TV_SCREEN.y + 0.1, TV_SCREEN.z + 0.02);
      const bend = start.clone().lerp(end, 0.45).add(new THREE.Vector3(0.15, 0.55, 0));
      flight = { curve: new THREE.QuadraticBezierCurve3(start, bend, end), start: now };
      points.visible = true;
    },
    step(now) {
      if (!flight) return false;
      const head = (now - flight.start) / SPARK_MS;
      if (head > 1 + COUNT * SPACING) {
        flight = null;
        points.visible = false;
        return true;
      }
      for (let i = 0; i < COUNT; i += 1) {
        const k = Math.min(1, Math.max(0, head - i * SPACING));
        flight.curve.getPoint(k * k * (3 - 2 * k), spot);
        spot.toArray(at, i * 3);
      }
      geometry.attributes.position.needsUpdate = true;
      return true;
    },
  };
}

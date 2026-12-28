import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** Bulbs are brighter than this; the TV's white is not, so its text stays crisp. */
const BLOOM = { threshold: 1.35, strength: 0.32, radius: 0.72 } as const;
const EXPOSURE = 1.3;
const BLUR_TAPS = 10;
/** Longest smear, as a share of the picture. */
const BLUR_LIMIT = 0.028;

export interface FilmOptions {
  readonly samples: number;
  readonly motionBlur: boolean;
}

export interface Film {
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, time: number): void;
  resize(width: number, height: number): void;
  /** For slow devices: keeps the grade, drops the bloom. */
  setBloom(on: boolean): void;
  dispose(): void;
}

/**
 * The camera's film: the scene is drawn in high dynamic range, bright lights bloom, the picture smears along the
 * camera's own movement (read from depth), and one last pass maps it to the screen and grades it.
 */
export function createFilm(renderer: THREE.WebGLRenderer, options: FilmOptions): Film {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: options.samples, depthTexture: new THREE.DepthTexture(4, 4) });
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
  let blooming = true;
  const before = new THREE.Matrix4();
  const now = new THREE.Matrix4();
  let fresh = true;
  const grade = new THREE.ShaderMaterial({
    uniforms: { tScene: { value: target.texture }, tDepth: { value: target.depthTexture }, uBefore: { value: before }, uUndo: { value: new THREE.Matrix4() }, uBlur: { value: 0 }, uTime: { value: 0 } },
    depthTest: false,
    depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tScene, tDepth;
      uniform mat4 uBefore, uUndo;
      uniform float uBlur, uTime;
      varying vec2 vUv;
      float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      vec3 smear() {
        vec4 here = vec4(vec3(vUv, texture2D(tDepth, vUv).r) * 2.0 - 1.0, 1.0);
        vec4 world = uUndo * here;
        vec4 was = uBefore * (world / world.w);
        vec2 move = (here.xy - was.xy / was.w) * 0.5 * uBlur;
        move *= min(1.0, ${BLUR_LIMIT} / max(length(move), 1e-5));
        float start = grain(gl_FragCoord.xy) - 0.5;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < ${BLUR_TAPS}; i++) sum += texture2D(tScene, vUv - move * ((float(i) + start) / float(${BLUR_TAPS}) - 0.5)).rgb;
        return sum / float(${BLUR_TAPS});
      }
      void main() {
        vec3 colour = uBlur > 0.0 ? smear() : texture2D(tScene, vUv).rgb;
        vec2 out2 = vUv - 0.5;
        colour *= 1.0 - 0.34 * smoothstep(0.32, 0.86, length(out2 * vec2(1.05, 0.9)));
        gl_FragColor = vec4(colour * ${EXPOSURE.toFixed(2)}, 1.0);
        #include <tonemapping_fragment>
        // The grade: shadows lean to bottle green, highlights to amber, a gentle S-curve, a touch less colour.
        vec3 c = gl_FragColor.rgb;
        float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c += vec3(-0.0010, 0.0014, 0.0012) * (1.0 - smoothstep(0.0, 0.25, luma));
        c *= mix(vec3(1.0), vec3(1.025, 1.0, 0.965), smoothstep(0.15, 0.6, luma) * (1.0 - smoothstep(0.7, 0.9, luma)));
        c = max(vec3(0.0), mix(vec3(luma), c, 0.88));
        gl_FragColor.rgb = c;
        #include <colorspace_fragment>
        vec3 s = gl_FragColor.rgb;
        s = mix(s, s * s * (3.0 - 2.0 * s), 0.1);
        s += (grain(gl_FragCoord.xy + fract(uTime * 7.0) * 61.0) - 0.5) * 0.014 * (1.0 - s);
        gl_FragColor = vec4(s, 1.0);
      }`,
  });
  const quad = new FullScreenQuad(grade);

  return {
    render(scene, camera, time) {
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      if (blooming) bloom.render(renderer, target, target, 0, false);
      now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const moving = options.motionBlur && !fresh && !now.equals(before);
      grade.uniforms.uUndo.value.copy(now).invert();
      grade.uniforms.uBlur.value = moving ? 0.8 : 0;
      grade.uniforms.uTime.value = time;
      renderer.setRenderTarget(null);
      quad.render(renderer);
      before.copy(now);
      fresh = false;
    },
    resize(width, height) {
      target.setSize(width, height);
      bloom.setSize(Math.round(width / 2), Math.round(height / 2));
      fresh = true;
    },
    setBloom(on) {
      blooming = on;
    },
    dispose() {
      target.depthTexture?.dispose();
      target.dispose();
      bloom.dispose();
      grade.dispose();
      quad.dispose();
    },
  };
}

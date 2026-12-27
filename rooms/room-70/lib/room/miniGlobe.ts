import * as THREE from "three";
import { seededRandom } from "./fxShared";
import type { SuiteLight } from "./materials";
import { clearMaterial } from "./suiteEffects";

/** Glass and snow for the souvenir on the desk. Shaking it has consequences. */
export class MiniGlobe {
  /** 0..1, how much snow is in the air. */
  stir = 0;
  private readonly snow: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly glass: THREE.Mesh;
  private swing = 0;
  private readonly home: THREE.Vector3;

  constructor(private readonly node: THREE.Group, light: SuiteLight, envMaxLod: number) {
    this.home = node.position.clone();
    const bounds = new THREE.Box3().setFromObject(node);
    const base = bounds.min.y - node.position.y;
    const middle = bounds.getCenter(new THREE.Vector3()).sub(node.position);
    const radius = 0.054;
    const centre = new THREE.Vector3(middle.x, base + 0.046 + radius * 0.72, middle.z);
    const cap = Math.PI - Math.acos(0.72);
    this.glass = new THREE.Mesh(new THREE.SphereGeometry(radius, 40, 28, 0, Math.PI * 2, 0, cap), clearMaterial(light, new THREE.Vector3(0.9, 0.96, 1), 0.03));
    (this.glass.material as THREE.ShaderMaterial).defines = { SUITE_MAX_LOD: envMaxLod.toFixed(1) };
    this.glass.position.copy(centre);
    this.glass.renderOrder = 23;

    const random = seededRandom(9), count = 90;
    const place = new Float32Array(count * 3), seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = random() * 6.283, r = Math.sqrt(random()) * radius * 0.8;
      place.set([Math.cos(a) * r, 0, Math.sin(a) * r], i * 3);
      seed.set([random(), random(), random()], i * 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(place, 3));
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
    this.snow = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uStir: { value: 0 }, uTime: light.uTime, uLamps: light.uLamps, uR: { value: radius }, uPixels: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uStir, uTime, uR, uPixels;
        varying float vA;
        void main() {
          float up = smoothstep(aSeed.x * 0.7, aSeed.x * 0.7 + 0.3, uStir);
          float a = uTime * (0.7 + 2.2 * uStir) * (0.6 + aSeed.y) + aSeed.z * 6.28;
          float r = length(position.xz);
          float h = mix(-0.62, 0.78 * sin(uTime * (0.5 + aSeed.y) + aSeed.z * 9.0) * uStir + 0.1, up);
          float reach = sqrt(max(0.0, 0.9 - h * h)) * uR * 0.95;
          vec3 p = vec3(cos(a) * r, h * uR, sin(a) * r);
          p.xz *= min(1.0, reach / max(length(p.xz), 1e-4));
          if (up < 0.01) p.xz = position.xz * 0.95;
          vA = mix(0.0, 0.95, up);
          vec4 v = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * v;
          gl_PointSize = max(1.5, 0.0024 * uPixels / -v.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLamps;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(vec3(0.85, 0.82, 0.78) * (0.12 + 0.75 * uLamps), smoothstep(0.5, 0.3, d) * vA);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.snow.position.copy(centre);
    this.snow.renderOrder = 22;
    this.snow.onBeforeRender = (renderer, _s, camera) => {
      const h = renderer.getRenderTarget()?.height ?? renderer.domElement.height;
      this.snow.material.uniforms.uPixels.value = 0.5 * h * camera.projectionMatrix.elements[5];
    };
    node.add(this.glass, this.snow);
  }

  shake() {
    this.stir = 1;
    this.swing = 1;
  }

  update(dt: number, time: number) {
    this.stir = Math.max(0, this.stir - dt / 9);
    this.swing = Math.max(0, this.swing - dt / 1.1);
    const s = Math.sin(Math.min(1, this.swing) * Math.PI);
    this.node.position.y = this.home.y + 0.09 * s;
    this.node.rotation.z = s * 0.35 * Math.sin(time * 26);
    this.node.rotation.x = s * 0.2 * Math.cos(time * 21);
    this.snow.material.uniforms.uStir.value = this.stir;
    this.snow.visible = this.stir > 0.004;
  }

  dispose() {
    for (const o of [this.snow, this.glass]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
}

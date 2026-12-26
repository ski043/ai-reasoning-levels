import * as THREE from "three";

/** Paper lanterns that climb out of the clouds after midnight. */
export function createLanterns(count = 260) {
  const body = new THREE.CylinderGeometry(0.62, 0.42, 1.25, 10, 1, true);
  const mesh = new THREE.InstancedMesh(
    body,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uAge: { value: -1 }, uLeave: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime, uAge, uLeave;
        varying float vH, vGlow;
        void main() {
          vH = position.y / 1.25 + 0.5;
          float wait = aSeed.x * 9.0;
          float t = max(uAge - wait, 0.0);
          vec3 at = vec3(instanceMatrix[3]);
          at.y += t * (4.2 + aSeed.y * 2.6) - t * t * 0.035;
          at.x += sin(uTime * 0.35 + aSeed.z * 40.0) * 3.0;
          at.z += cos(uTime * 0.27 + aSeed.w * 40.0) * 3.0 - uLeave * uLeave * 420.0;
          float tilt = sin(uTime * 0.8 + aSeed.z * 20.0) * 0.12;
          vec3 p = position;
          p.xy = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xy;
          vGlow = (0.8 + 0.2 * sin(uTime * 9.0 + aSeed.w * 80.0)) * smoothstep(0.0, 2.0, t) * (1.0 - uLeave);
          gl_Position = projectionMatrix * viewMatrix * vec4(p * (0.9 + aSeed.y * 0.5) * smoothstep(0.0, 0.25, vGlow) + at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying float vH, vGlow;
        void main() {
          vec3 c = mix(vec3(2.6, 1.25, 0.36), vec3(0.75, 0.16, 0.035), smoothstep(0.0, 0.95, vH));
          gl_FragColor = vec4(c * vGlow, 1.0);
        }`,
    }),
    count,
  );
  const seed = new Float32Array(count * 4);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const near = i < 26;
    const r = near ? 13 + Math.random() * 18 : 34 + Math.random() ** 1.4 * 240;
    const a = (Math.random() - 0.5) * 2.7;
    m.makeTranslation(Math.sin(a) * r, near ? -36 - Math.random() * 12 : -62 - Math.random() * 12, -Math.cos(a) * r - 7);
    mesh.setMatrixAt(i, m);
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  body.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
  mesh.frustumCulled = false;
  mesh.visible = false;
  const { uTime, uAge, uLeave } = mesh.material.uniforms;
  return {
    mesh,
    update(time: number, age: number, leave: number) {
      mesh.visible = age > 0;
      uTime.value = time;
      uAge.value = age;
      uLeave.value = leave;
    },
  };
}

/** Confetti that hangs in the air for as long as gravity is away. */
export function createConfetti(count = 700) {
  const plane = new THREE.PlaneGeometry(0.028, 0.045);
  const mesh = new THREE.InstancedMesh(
    plane,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uAge: { value: -1 }, uWeight: { value: 1 }, uSize: { value: 1 }, uSky: { value: new THREE.Color() }, uLamps: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        attribute vec3 aColor;
        uniform float uTime, uAge, uWeight, uSize;
        varying vec3 vColor;
        varying float vFacing;
        void main() {
          vec3 at = vec3(instanceMatrix[3]);
          float hover = 0.25 + aSeed.x * 3.0;
          float s = uTime * 0.5 + aSeed.y * 60.0;
          float drop = 1.0 - exp(-uAge * (0.35 + aSeed.z * 0.5));
          at.y = mix(at.y, hover + sin(s) * 0.18, drop);
          at.y = mix(at.y, 0.022 + aSeed.w * 0.01, smoothstep(aSeed.z * 0.4, 0.6 + aSeed.z * 0.4, uWeight) * step(4.5, uAge));
          float fly = 1.0 - smoothstep(0.05, 0.3, at.y - 0.03) ;
          at.xz += vec2(sin(s * 0.9), cos(s * 0.7)) * 0.25 * (1.0 - fly);
          float a = s * (1.0 + aSeed.z * 2.0) * (1.0 - fly), b = mix(s * 1.3 + aSeed.w * 6.0, 1.5708, fly);
          vec3 p = position * uSize * smoothstep(0.0, 0.3, uAge);
          p = vec3(p.x, p.y * cos(b) , p.y * sin(b));
          p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
          vFacing = 0.45 + 0.55 * abs(cos(b) * 0.6 + sin(a) * 0.4);
          vColor = aColor;
          gl_Position = projectionMatrix * viewMatrix * vec4(p + at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSky;
        uniform float uLamps;
        varying vec3 vColor;
        varying float vFacing;
        void main() { gl_FragColor = vec4(vColor * vFacing * (vec3(1.0, 0.62, 0.32) * (0.08 + uLamps * 0.8) + uSky * 0.55), 1.0); }`,
    }),
    count,
  );
  const seed = new Float32Array(count * 4);
  const color = new Float32Array(count * 3);
  const m = new THREE.Matrix4();
  const colors = ["#f2b544", "#f6e7c4", "#d9502f", "#2f9a97", "#f2b544"].map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i++) {
    const x = (Math.random() - 0.5) * 7.4;
    m.makeTranslation(x, 2.3 + 2.4 * Math.sqrt(1 - (x / 4.2) ** 2), (Math.random() - 0.5) * 5.6 + 0.2);
    mesh.setMatrixAt(i, m);
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    colors[i % colors.length].toArray(color, i * 3);
  }
  plane.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
  plane.setAttribute("aColor", new THREE.InstancedBufferAttribute(color, 3));
  mesh.frustumCulled = false;
  mesh.visible = false;
  const u = mesh.material.uniforms;
  return {
    mesh,
    update(time: number, age: number, weight: number, size: number, sky: THREE.Color, lamps: number) {
      mesh.visible = age > 0;
      u.uTime.value = time;
      u.uAge.value = age;
      u.uWeight.value = weight;
      u.uSize.value = size;
      u.uSky.value.copy(sky);
      u.uLamps.value = lamps;
    },
  };
}

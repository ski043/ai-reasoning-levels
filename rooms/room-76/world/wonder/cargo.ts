// What the Year Whale carries out at midnight: the old year, as a great gold pocket watch
// hung from its chest, and a few antique lanterns trailing on fine chains.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LIGHT_GLSL, clamp, type LightUniforms } from './shared';

type Alpha = { uAlpha: { value: number } };

/** Polished brass lit by moon, city and fireworks. */
export function createBrassMaterial(
  light: LightUniforms,
  alpha: Alpha,
  map?: THREE.Texture,
  glow = 0.0,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...light, uAlpha: alpha.uAlpha, uMap: { value: map ?? null }, uGlow: { value: glow } },
    defines: map ? { USE_DIAL: '' } : {},
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vN = normalize(mat3(m) * normal);
        vec4 wp = m * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAlpha;
      uniform float uGlow;
      uniform sampler2D uMap;
      varying vec3 vN;
      varying vec3 vWorld;
      varying vec2 vUv;
      ${LIGHT_GLSL}
      void main() {
        vec3 N = normalize(vN);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(cameraPosition - vWorld);
        vec3 H = normalize(uMoonDir + V);
        vec3 R = reflect(-V, N);
        vec3 gold = vec3(0.72, 0.46, 0.13);
        #ifdef USE_DIAL
          vec3 tex = texture2D(uMap, vUv).rgb;
          vec3 col = tex * (uGlow + nightLight(N) * 0.5);
          col += uMoonCol * pow(max(dot(N, H), 0.0), 120.0) * 0.5;
        #else
          vec3 env = mix(vec3(0.3, 0.13, 0.05), vec3(0.09, 0.14, 0.3), smoothstep(-0.5, 0.35, R.y));
          env += vec3(1.3, 0.85, 0.35) * exp(-pow((R.y - 0.08) / 0.12, 2.0)) * 0.55;
          vec3 col = gold * (env * 1.5 + nightLight(N) * 0.55);
          col += gold * uMoonCol * pow(max(dot(N, H), 0.0), 40.0) * 2.4;
          col += vec3(1.2, 0.8, 0.35) * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0) * 0.5;
          col += gold * uGlow;
        #endif
        gl_FragColor = vec4(col, uAlpha);
      }
    `,
  });
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function drawDial(g: CanvasRenderingContext2D, s: number, year: number) {
  const c = s / 2;
  g.translate(c, c);
  const bg = g.createRadialGradient(0, 0, 0, 0, 0, c);
  bg.addColorStop(0, '#fff6df');
  bg.addColorStop(0.7, '#f4e2b8');
  bg.addColorStop(1, '#d8bd84');
  g.fillStyle = bg;
  g.beginPath();
  g.arc(0, 0, c, 0, Math.PI * 2);
  g.fill();
  // Sunburst behind the numerals.
  g.fillStyle = 'rgba(160,112,40,0.16)';
  for (let i = 0; i < 48; i++) {
    g.save();
    g.rotate((i / 48) * Math.PI * 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(-s * 0.012, -c * 0.6);
    g.lineTo(s * 0.012, -c * 0.6);
    g.fill();
    g.restore();
  }
  g.strokeStyle = '#4a3410';
  for (const [r, w] of [
    [0.95, 0.012],
    [0.87, 0.004],
    [0.62, 0.005],
    [0.6, 0.002],
  ]) {
    g.lineWidth = w * s;
    g.beginPath();
    g.arc(0, 0, c * r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 60; i++) {
    g.save();
    g.rotate((i / 60) * Math.PI * 2);
    g.fillStyle = '#2a1c06';
    const big = i % 5 === 0;
    g.fillRect(-s * (big ? 0.006 : 0.002), -c * 0.95, s * (big ? 0.012 : 0.004), c * (big ? 0.075 : 0.05));
    g.restore();
  }
  g.fillStyle = '#20150a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${Math.round(s * 0.085)}px "Didot", "Bodoni 72", "Playfair Display", Georgia, serif`;
  const roman = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  roman.forEach((n, i) => {
    const a = (i / 12) * Math.PI * 2;
    g.save();
    g.translate(Math.sin(a) * c * 0.74, -Math.cos(a) * c * 0.74);
    g.rotate(i > 3 && i < 9 ? a + Math.PI : a);
    g.fillText(n, 0, 0);
    g.restore();
  });
  g.font = `italic ${Math.round(s * 0.052)}px "Didot", "Bodoni 72", Georgia, serif`;
  g.fillStyle = '#6b4a14';
  g.fillText('Anno', 0, -c * 0.33);
  g.font = `${Math.round(s * 0.085)}px "Didot", "Bodoni 72", Georgia, serif`;
  g.fillText(String(year), 0, c * 0.34);
  // Small diamonds.
  for (const a of [Math.PI / 2, -Math.PI / 2]) {
    const x = Math.sin(a) * c * 0.4;
    g.beginPath();
    g.moveTo(x, -s * 0.025);
    g.lineTo(x + s * 0.012, 0);
    g.lineTo(x, s * 0.025);
    g.lineTo(x - s * 0.012, 0);
    g.fill();
  }
}

export interface Cargo {
  group: THREE.Group;
  /** Call once when a flight starts so the pendulums hang at rest. */
  reset(): void;
  update(
    dt: number,
    t: number,
    watchAnchors: THREE.Vector3[],
    lanternAnchors: THREE.Vector3[],
    whaleQuat: THREE.Quaternion,
    scale: number,
    storySeconds: number,
  ): void;
  dispose(): void;
}

/** A damped pendulum hanging from a moving anchor. */
class Pendulum {
  readonly offset = new THREE.Vector3();
  readonly bob = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private readonly lastV = new THREE.Vector3();
  private readonly acc = new THREE.Vector3();
  private frames = 0;
  reset() {
    this.frames = 0;
    this.vel.set(0, 0, 0);
    this.offset.set(0, -1, 0);
  }
  step(anchor: THREE.Vector3, length: number, dt: number) {
    const h = Math.max(dt, 1e-3);
    if (this.frames === 0) {
      this.last.copy(anchor);
      this.lastV.set(0, 0, 0);
    }
    this.acc.copy(anchor).sub(this.last).divideScalar(h);
    const vx = this.acc.x;
    const vy = this.acc.y;
    const vz = this.acc.z;
    this.acc.sub(this.lastV).divideScalar(h);
    if (this.frames < 3 || this.acc.lengthSq() > 900) this.acc.set(0, 0, 0);
    this.lastV.set(vx, vy, vz);
    this.last.copy(anchor);
    this.frames++;
    this.vel.y -= 9 * h;
    this.vel.addScaledVector(this.acc, -0.55 * h);
    // Air drag against the direction of travel makes them trail a little.
    this.vel.x -= vx * 0.11 * h;
    this.vel.y -= vy * 0.04 * h;
    this.vel.z -= vz * 0.11 * h;
    this.vel.multiplyScalar(Math.pow(0.16, h));
    this.offset.addScaledVector(this.vel, h);
    const before = this.offset.length() || 1;
    const radial = this.vel.dot(this.offset) / before;
    this.offset.multiplyScalar(1 / before);
    this.vel.addScaledVector(this.offset, -radial);
    this.bob.copy(this.offset).multiplyScalar(length).add(anchor);
  }
}

export function createCargo(light: LightUniforms, alpha: Alpha): Cargo {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  const brass = keep(createBrassMaterial(light, alpha));
  // The year she carries out: the one before the new year, by the same rule the engine uses.
  const now = new Date();
  const oldYear = now.getUTCFullYear() - (now.getUTCMonth() >= 6 ? 0 : 1);
  const dialTex = keep(canvasTexture(1024, (g, s) => drawDial(g, s, oldYear)));
  const dial = keep(createBrassMaterial(light, alpha, dialTex, 0.72));

  // ---- pocket watch, radius 1.55, dials toward +Z and -Z, crown toward +Y --------
  // Two faces, so that the old year can be read from either side.
  const watch = new THREE.Group();
  {
    const profile = [
      [1.3, -0.15],
      [1.4, -0.22],
      [1.52, -0.15],
      [1.57, 0],
      [1.52, 0.15],
      [1.4, 0.22],
      [1.3, 0.15],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const parts: THREE.BufferGeometry[] = [new THREE.LatheGeometry(profile, 72).rotateX(Math.PI / 2)];
    parts.push(new THREE.TorusGeometry(1.36, 0.085, 10, 80).translate(0, 0, 0.2));
    parts.push(new THREE.TorusGeometry(1.36, 0.085, 10, 80).translate(0, 0, -0.2));
    parts.push(new THREE.TorusGeometry(1.55, 0.05, 8, 80));
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const z of [-0.14, 0.14]) {
        parts.push(new THREE.SphereGeometry(0.042, 8, 6).translate(Math.cos(a) * 1.52, Math.sin(a) * 1.52, z));
      }
    }
    parts.push(new THREE.CylinderGeometry(0.19, 0.24, 0.26, 24).translate(0, 1.68, 0));
    parts.push(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 18).translate(0, 1.95, 0));
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      parts.push(new THREE.BoxGeometry(0.045, 0.3, 0.045).translate(Math.cos(a) * 0.31, 1.95, Math.sin(a) * 0.31));
    }
    parts.push(new THREE.TorusGeometry(0.42, 0.07, 10, 40).translate(0, 2.38, 0));
    const merged = keep(mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!);
    parts.forEach((p) => p.dispose());
    watch.add(new THREE.Mesh(merged, brass));
  }
  // Hands stay ink dark: gold ones would vanish on the dial at a distance.
  const handMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uAlpha: alpha.uAlpha },
      vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uAlpha; void main() { gl_FragColor = vec4(0.012, 0.01, 0.03, uAlpha); }`,
    }),
  );
  const handShape = (length: number, width: number, tail: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.5, -tail);
    shape.lineTo(width * 0.5, -tail);
    shape.lineTo(width * 0.34, length * 0.62);
    shape.lineTo(width * 1.15, length * 0.72);
    shape.lineTo(0, length);
    shape.lineTo(-width * 1.15, length * 0.72);
    shape.lineTo(-width * 0.34, length * 0.62);
    shape.closePath();
    return keep(new THREE.ShapeGeometry(shape));
  };
  const hourGeo = handShape(0.72, 0.13, 0.2);
  const minuteGeo = handShape(1.1, 0.085, 0.24);
  const secondGeo = handShape(1.15, 0.022, 0.34);
  const faceGeo = keep(new THREE.CircleGeometry(1.33, 72));
  const bossGeo = keep(new THREE.SphereGeometry(0.09, 16, 10));
  const hands: { hour: THREE.Mesh; minute: THREE.Mesh; second: THREE.Mesh }[] = [];
  for (const turn of [0, Math.PI]) {
    const face = new THREE.Group();
    face.rotation.y = turn;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, z: number) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.z = z;
      face.add(mesh);
      return mesh;
    };
    add(faceGeo, dial, 0.17);
    hands.push({ hour: add(hourGeo, handMat, 0.2), minute: add(minuteGeo, handMat, 0.215), second: add(secondGeo, handMat, 0.23) });
    add(bossGeo, brass, 0.23);
    watch.add(face);
  }
  group.add(watch);

  // ---- chain links ---------------------------------------------------------
  const LINKS_WATCH = 17;
  const LINKS_LANTERN = 11;
  const linkGeo = keep(new THREE.TorusGeometry(0.12, 0.03, 6, 12));
  linkGeo.scale(0.75, 1.3, 0.75);
  const links = new THREE.InstancedMesh(linkGeo, brass, LINKS_WATCH * 2 + LINKS_LANTERN * 4);
  links.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  links.frustumCulled = false;
  group.add(links);

  // ---- lanterns --------------------------------------------------------
  const cageParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    cageParts.push(new THREE.CylinderGeometry(0.024, 0.024, 0.78, 5).translate(Math.cos(a) * 0.32, -0.62, Math.sin(a) * 0.32));
  }
  cageParts.push(new THREE.TorusGeometry(0.33, 0.038, 6, 6).rotateX(Math.PI / 2).translate(0, -0.23, 0));
  cageParts.push(new THREE.TorusGeometry(0.33, 0.038, 6, 6).rotateX(Math.PI / 2).translate(0, -1.01, 0));
  cageParts.push(new THREE.ConeGeometry(0.46, 0.28, 6).translate(0, -0.1, 0));
  cageParts.push(new THREE.ConeGeometry(0.3, 0.26, 6).rotateX(Math.PI).translate(0, -1.16, 0));
  cageParts.push(new THREE.SphereGeometry(0.07, 8, 6).translate(0, -1.34, 0));
  cageParts.push(new THREE.TorusGeometry(0.1, 0.025, 5, 12).translate(0, 0.1, 0));
  const cageGeo = keep(mergeGeometries(cageParts.map((p) => (p.index ? p.toNonIndexed() : p)))!);
  cageParts.forEach((p) => p.dispose());
  const cages = new THREE.InstancedMesh(cageGeo, brass, 4);
  const flameMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uAlpha: alpha.uAlpha, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying float vF;
        void main() {
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vF = 0.85 + 0.15 * sin(uTime * 9.0 + float(gl_InstanceID) * 2.4) * sin(uTime * 13.0 + float(gl_InstanceID));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying float vF;
        void main() { gl_FragColor = vec4(vec3(5.2, 2.5, 0.7) * vF, uAlpha); }
      `,
    }),
  );
  const flameGeo = keep(new THREE.SphereGeometry(0.17, 10, 8));
  flameGeo.scale(1, 1.6, 1).translate(0, -0.62, 0);
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, 4);
  for (const m of [cages, flames]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    group.add(m);
  }

  // A soft warm halo, so that they read as lights from below too.
  const haloMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uAlpha: alpha.uAlpha },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = position.xy;
          mat4 m = modelMatrix * instanceMatrix;
          vec4 mv = viewMatrix * vec4(m[3].xyz, 1.0);
          mv.xy += position.xy * length(m[0].xyz);
          // Drawn a little toward the viewer, so the cage does not cut the glow in half.
          mv.xyz *= 1.0 - 0.5 / max(length(mv.xyz), 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float g = (exp(-r * r * 7.0) * 0.8 + exp(-r * r * 2.0) * 0.16) * smoothstep(1.0, 0.55, r);
          gl_FragColor = vec4(vec3(1.5, 0.68, 0.17) * g * uAlpha, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const haloGeo = keep(new THREE.PlaneGeometry(2, 2));
  const halos = new THREE.InstancedMesh(haloGeo, haloMat, 4);
  halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  halos.frustumCulled = false;
  halos.renderOrder = 14;
  group.add(halos);

  const watchSwing = new Pendulum();
  const lanternSwing = [new Pendulum(), new Pendulum(), new Pendulum(), new Pendulum()];
  const lanternLength = [2.3, 2.3, 1.7, 1.7];

  const mid = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const m = new THREE.Matrix4();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  let linkIndex = 0;
  const chain = (from: THREE.Vector3, to: THREE.Vector3, count: number, scale: number) => {
    dir.copy(to).sub(from);
    const len = dir.length();
    dir.divideScalar(len || 1);
    q.setFromUnitVectors(up, dir);
    sc.setScalar(scale * clamp(len / count / (0.25 * scale), 0.8, 1.3));
    for (let i = 0; i < count; i++) {
      pos.copy(from).addScaledVector(dir, (len * (i + 0.5)) / count);
      q2.setFromAxisAngle(up, (i % 2) * (Math.PI / 2) + 0.4);
      q2.premultiply(q);
      m.compose(pos, q2, sc);
      links.setMatrixAt(linkIndex++, m);
    }
  };

  return {
    group,
    reset() {
      watchSwing.reset();
      lanternSwing.forEach((p) => p.reset());
    },
    update(dt, t, watchAnchors, lanternAnchors, whaleQuat, scale, storySeconds) {
      flameMat.uniforms.uTime.value = t;
      linkIndex = 0;

      mid.copy(watchAnchors[0]).add(watchAnchors[1]).multiplyScalar(0.5);
      watchSwing.step(mid, 2.9 * scale, dt);
      // The dial looks forward and down, so it can be read from the room below.
      y.copy(watchSwing.offset).negate();
      z.set(0, -0.5, 0.87).applyQuaternion(whaleQuat);
      z.addScaledVector(y, -z.dot(y)).normalize();
      x.crossVectors(y, z);
      m.makeBasis(x, y, z);
      watch.quaternion.setFromRotationMatrix(m);
      // The bow sits at the end of the chains; the case hangs below it.
      watch.position.copy(watchSwing.bob).addScaledVector(y, -2.62 * scale);
      watch.scale.setScalar(scale);
      a.copy(watchSwing.bob).addScaledVector(y, 0.2 * scale);
      chain(watchAnchors[0], a, LINKS_WATCH, scale);
      chain(watchAnchors[1], a, LINKS_WATCH, scale);

      // Clock time: midnight is storySeconds = 0.
      const day = ((storySeconds % 43200) + 43200) % 43200;
      for (let i = 0; i < hands.length; i++) {
        hands[i].second.rotation.z = -((Math.floor(day) % 60) / 60) * Math.PI * 2;
        hands[i].minute.rotation.z = -((day % 3600) / 3600) * Math.PI * 2;
        hands[i].hour.rotation.z = -(day / 43200) * Math.PI * 2;
      }

      for (let i = 0; i < 4; i++) {
        const swing = lanternSwing[i];
        swing.step(lanternAnchors[i], lanternLength[i] * scale, dt);
        chain(lanternAnchors[i], swing.bob, LINKS_LANTERN, scale * 0.75);
        b.copy(swing.offset).negate();
        q.setFromUnitVectors(up, b);
        sc.setScalar(scale);
        m.compose(swing.bob, q, sc);
        cages.setMatrixAt(i, m);
        flames.setMatrixAt(i, m);
        pos.copy(swing.bob).addScaledVector(b, -0.62 * scale);
        sc.setScalar(1.25 * scale);
        m.compose(pos, q, sc);
        halos.setMatrixAt(i, m);
      }
      halos.instanceMatrix.needsUpdate = true;
      links.instanceMatrix.needsUpdate = true;
      cages.instanceMatrix.needsUpdate = true;
      flames.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      links.dispose();
      cages.dispose();
      flames.dispose();
      halos.dispose();
    },
  };
}

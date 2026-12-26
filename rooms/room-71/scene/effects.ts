import * as THREE from "three";

/* ---------- fireworks: a fixed pool of bursts animated on the GPU ---------- */

const PARTICLES = 320;
const POOL = 18;

export class Fireworks {
  group = new THREE.Group();
  private bursts: { points: THREE.Points; mat: THREE.ShaderMaterial; rocket: THREE.Mesh; t: number; dur: number; rise: number; from: THREE.Vector3; to: THREE.Vector3; boomed: boolean }[] = [];
  private next = 0;
  flash = 0;
  flashColor = new THREE.Color();

  constructor(private onBoom: (distance: number) => void) {
    const dir = new Float32Array(PARTICLES * 3);
    const rand = new Float32Array(PARTICLES);
    for (let i = 0; i < PARTICLES; i++) {
      const u = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const speed = 0.65 + Math.random() * 0.35;
      dir.set([r * Math.cos(a) * speed, u * speed, r * Math.sin(a) * speed], i * 3);
      rand[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(dir, 3));
    geo.setAttribute("aRand", new THREE.BufferAttribute(rand, 1));
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uAge: { value: 99 }, uRadius: { value: 12 }, uColor: { value: new THREE.Color() } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `uniform float uAge; uniform float uRadius; attribute float aRand; varying float vA;
          void main(){
            float k = 1.0 - exp(-uAge*2.6);
            vec3 p = position*uRadius*k; p.y -= uAge*uAge*1.1;
            vec4 mv = modelViewMatrix*vec4(p,1.0);
            vA = clamp(1.0 - uAge/(1.6+aRand*1.2), 0.0, 1.0);
            if (uAge > 1.0) vA *= 0.6 + 0.4*step(0.5, fract(aRand*37.0 + uAge*9.0));
            gl_PointSize = clamp(260.0 / -mv.z, 1.5, 7.0);
            gl_Position = projectionMatrix*mv; }`,
        fragmentShader: `uniform vec3 uColor; varying float vA;
          void main(){ float d = length(gl_PointCoord-0.5); if(d>0.5) discard;
            gl_FragColor = vec4(uColor*1.7 + vec3(0.5)*smoothstep(0.25,0.0,d), vA*(1.0-d*1.6)); }`,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.visible = false;
      const rocket = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
      rocket.visible = false;
      this.group.add(points, rocket);
      this.bursts.push({ points, mat, rocket, t: 99, dur: 99, rise: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), boomed: true });
    }
  }

  launch(x: number, y: number, z: number, radius = 11, rise = 1.3) {
    const b = this.bursts[this.next++ % POOL];
    b.t = 0;
    b.rise = rise;
    b.dur = rise + 2.8;
    b.boomed = false;
    b.to.set(x, y, z);
    b.from.set(x + (Math.random() - 0.5) * 6, y - 28, z);
    b.mat.uniforms.uRadius.value = radius;
    (b.mat.uniforms.uColor.value as THREE.Color).setHSL(Math.random(), 0.95, 0.56);
  }

  random(big = false) {
    // mostly over the avenue and to the east, where both windows can see them
    const east = Math.random() < 0.3;
    const x = east ? 60 + Math.random() * 60 : (Math.random() - 0.5) * 100;
    const z = east ? (Math.random() - 0.6) * 80 : -55 - Math.random() * 65;
    this.launch(x, 4 + Math.random() * 34, z, (big ? 15 : 9) + Math.random() * 7, 0.9 + Math.random() * 0.8);
  }

  update(dt: number) {
    this.flash = Math.max(0, this.flash - dt * 1.8);
    for (const b of this.bursts) {
      if (b.t > b.dur) continue;
      b.t += dt;
      const rising = b.t < b.rise;
      b.rocket.visible = rising;
      if (rising) b.rocket.position.lerpVectors(b.from, b.to, 1 - Math.pow(1 - b.t / b.rise, 2));
      else if (!b.boomed) {
        b.boomed = true;
        b.points.position.copy(b.to);
        this.flash = 1;
        this.flashColor.copy(b.mat.uniforms.uColor.value);
        this.onBoom(b.to.length());
      }
      b.points.visible = !rising && b.t <= b.dur;
      b.mat.uniforms.uAge.value = b.t - b.rise;
    }
  }
}

/* ---------- confetti that rains inside the room ---------- */

const PIECES = 500;

export class Confetti {
  mesh: THREE.InstancedMesh;
  private p = new Float32Array(PIECES * 3);
  private spin = new Float32Array(PIECES * 2);
  private life = 0;
  private dummy = new THREE.Object3D();

  constructor() {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.05, 0.085),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      PIECES,
    );
    const colors = [0xe9b44c, 0xf5e6c8, 0xc0392b, 0x2aa198, 0xd9d9e8];
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  burst() {
    for (let i = 0; i < PIECES; i++) {
      this.p.set([(Math.random() - 0.5) * 9.4, 3.7 + Math.random() * 3, (Math.random() - 0.5) * 7.4], i * 3);
      this.spin.set([Math.random() * 6, 1 + Math.random() * 5], i * 2);
    }
    this.life = 18;
    this.mesh.visible = true;
  }

  update(dt: number) {
    if (this.life <= 0) return;
    this.life -= dt;
    if (this.life <= 0) this.mesh.visible = false;
    for (let i = 0; i < PIECES; i++) {
      const y = this.p[i * 3 + 1];
      if (y > 0.04) {
        this.p[i * 3 + 1] = y - dt * (0.45 + (i % 7) * 0.04);
        this.spin[i * 2] += dt * this.spin[i * 2 + 1];
        this.p[i * 3] += Math.sin(this.spin[i * 2]) * dt * 0.25;
      }
      this.dummy.position.set(this.p[i * 3], Math.max(0.04, this.p[i * 3 + 1]), this.p[i * 3 + 2]);
      if (y > 0.04) this.dummy.rotation.set(this.spin[i * 2], this.spin[i * 2] * 0.7, 0);
      else this.dummy.rotation.set(-Math.PI / 2, 0, this.spin[i * 2]);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

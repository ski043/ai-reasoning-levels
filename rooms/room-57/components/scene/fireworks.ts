import * as THREE from "three";

type BurstPattern = "willow" | "chrysanthemum" | "ring" | "palm";

interface SparkParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  r: number;
  g: number;
  b: number;
  drag: number;
  gravity: number;
  twinkle: boolean;
}

interface RocketShell {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  targetY: number;
  colorA: THREE.Color;
  colorB: THREE.Color;
  pattern: BurstPattern;
  scale: number;
  trailTimer: number;
}

interface ConfettiPiece {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  vRotX: number;
  vRotY: number;
  age: number;
  life: number;
  phase: number;
}

const PALETTES: Array<[number, number]> = [
  [0xffd678, 0xfff5d4], // Champagne Gold
  [0xff596e, 0xffd27d], // Ruby & Gold
  [0x6ec3ff, 0xe8f6ff], // Midnight Sapphire & Silver
  [0xffa652, 0xffdf9e], // Warm Amber Willow
  [0xd98cff, 0xffe4a8], // Amethyst & Champagne
  [0x66f0c8, 0xfff4c8], // Emerald & Ivory
];

function createGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.22, "rgba(255,248,225,0.92)");
  grad.addColorStop(0.52, "rgba(255,220,160,0.34)");
  grad.addColorStop(1, "rgba(255,200,120,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class CelebrationEffectsSystem {
  private readonly maxSparks = 2200;
  private sparks: SparkParticle[] = [];
  private sparkCursor = 0;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.PointsMaterial;
  private sparkPoints: THREE.Points;
  private spriteTex: THREE.CanvasTexture;

  private rockets: RocketShell[] = [];

  // Room confetti instanced mesh
  private readonly maxConfetti = 260;
  private confetti: ConfettiPiece[] = [];
  private confettiMesh: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  // Dynamic flash light illuminating the balcony & room during fireworks
  public readonly flashLight: THREE.PointLight;
  public flashColor = new THREE.Color(0xffd678);
  public flashStrength = 0;

  private onLaunchSound?: (intensity: number) => void;
  private onBurstSound?: (intensity: number) => void;

  // Ambient distant NYE fireworks timer
  private ambientTimer = 3.5;

  constructor(
    scene: THREE.Scene,
    callbacks: {
      onLaunchSound?: (intensity: number) => void;
      onBurstSound?: (intensity: number) => void;
    }
  ) {
    this.onLaunchSound = callbacks.onLaunchSound;
    this.onBurstSound = callbacks.onBurstSound;

    // Initialize spark pool
    this.sparkPositions = new Float32Array(this.maxSparks * 3);
    this.sparkColors = new Float32Array(this.maxSparks * 3);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        r: 1,
        g: 1,
        b: 1,
        drag: 0.96,
        gravity: 3.4,
        twinkle: false,
      });
      this.sparkPositions[i * 3 + 1] = -999;
    }

    this.spriteTex = createGlowSpriteTexture();
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(this.sparkPositions, 3)
    );
    this.sparkGeo.setAttribute(
      "color",
      new THREE.BufferAttribute(this.sparkColors, 3)
    );
    this.sparkGeo.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(0, 12, -28),
      120
    );

    this.sparkMat = new THREE.PointsMaterial({
      size: 0.72,
      map: this.spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    this.sparkPoints = new THREE.Points(this.sparkGeo, this.sparkMat);
    this.sparkPoints.frustumCulled = false;
    scene.add(this.sparkPoints);

    // Dynamic firework flash light right outside the balcony
    this.flashLight = new THREE.PointLight(0xffd678, 0, 40, 1.4);
    this.flashLight.position.set(0, 5.2, -10.5);
    scene.add(this.flashLight);

    // Indoor gold & ivory confetti instanced mesh
    const confGeo = new THREE.PlaneGeometry(0.055, 0.032);
    const confMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.65,
      side: THREE.DoubleSide,
    });
    this.confettiMesh = new THREE.InstancedMesh(
      confGeo,
      confMat,
      this.maxConfetti
    );
    this.confettiMesh.frustumCulled = false;

    const confPalette = [
      new THREE.Color(0xf2ca74),
      new THREE.Color(0xfff4da),
      new THREE.Color(0xd99b43),
      new THREE.Color(0xc9384a),
      new THREE.Color(0xe8d5a8),
    ];

    for (let i = 0; i < this.maxConfetti; i++) {
      this.confetti.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rotX: 0,
        rotY: 0,
        rotZ: 0,
        vRotX: 0,
        vRotY: 0,
        age: 0,
        life: 6,
        phase: Math.random() * Math.PI * 2,
      });
      this.confettiMesh.setColorAt(
        i,
        confPalette[i % confPalette.length]
      );
      this.dummy.position.set(0, -50, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
    scene.add(this.confettiMesh);
  }

  private spawnSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    color: THREE.Color,
    drag: number,
    gravity: number,
    twinkle: boolean
  ): void {
    const p = this.sparks[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.r = color.r;
    p.g = color.g;
    p.b = color.b;
    p.drag = drag;
    p.gravity = gravity;
    p.twinkle = twinkle;
  }

  public launchShell(options?: {
    x?: number;
    z?: number;
    targetY?: number;
    scale?: number;
    pattern?: BurstPattern;
    paletteIndex?: number;
    soundIntensity?: number;
  }): void {
    const patterns: BurstPattern[] = [
      "willow",
      "chrysanthemum",
      "ring",
      "palm",
    ];
    const pattern =
      options?.pattern ?? patterns[Math.floor(Math.random() * patterns.length)];
    const [hexA, hexB] =
      PALETTES[
        options?.paletteIndex !== undefined
          ? options.paletteIndex % PALETTES.length
          : Math.floor(Math.random() * PALETTES.length)
      ];

    const x = options?.x ?? (Math.random() - 0.5) * 34;
    const z = options?.z ?? -22 - Math.random() * 24;
    const targetY = options?.targetY ?? 10 + Math.random() * 12;
    const scale = options?.scale ?? 1.0;

    this.rockets.push({
      x,
      y: -6,
      z,
      vx: (Math.random() - 0.5) * 2.2,
      vy: 20 + Math.random() * 7,
      vz: (Math.random() - 0.5) * 1.6,
      targetY,
      colorA: new THREE.Color(hexA),
      colorB: new THREE.Color(hexB),
      pattern,
      scale,
      trailTimer: 0,
    });

    this.onLaunchSound?.(options?.soundIntensity ?? scale);
  }

  private detonateRocket(r: RocketShell): void {
    const count =
      r.pattern === "willow"
        ? 115
        : r.pattern === "chrysanthemum"
        ? 135
        : r.pattern === "ring"
        ? 90
        : 100;

    const speedBase = (7.5 + Math.random() * 3.5) * r.scale;
    const tiltX = (Math.random() - 0.5) * 0.9;
    const tiltZ = (Math.random() - 0.5) * 0.9;

    for (let i = 0; i < count; i++) {
      let dx = 0;
      let dy = 0;
      let dz = 0;
      let spd = speedBase;

      if (r.pattern === "ring") {
        const angle = (i / count) * Math.PI * 2;
        const ringX = Math.cos(angle);
        const ringY = Math.sin(angle);
        // Apply random ring tilt
        dx = ringX * Math.cos(tiltZ) - ringY * Math.sin(tiltZ);
        const ry = ringX * Math.sin(tiltZ) + ringY * Math.cos(tiltZ);
        dy = ry * Math.cos(tiltX);
        dz = ry * Math.sin(tiltX);
        spd = speedBase * (0.95 + Math.random() * 0.14);
      } else {
        // Fibonacci-jittered sphere distribution
        const u = Math.random() * 2 - 1;
        const theta = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(1 - u * u);
        dx = rad * Math.cos(theta);
        dy = u;
        dz = rad * Math.sin(theta);

        if (r.pattern === "chrysanthemum") {
          const inner = i % 3 === 0;
          spd = speedBase * (inner ? 0.52 : 1.0) * (0.86 + Math.random() * 0.24);
        } else if (r.pattern === "palm") {
          spd = speedBase * (0.75 + Math.random() * 0.55);
        } else {
          spd = speedBase * (0.55 + Math.random() * 0.65);
        }
      }

      const useSecondary =
        r.pattern === "chrysanthemum" ? i % 3 === 0 : Math.random() > 0.68;
      const col = useSecondary ? r.colorB : r.colorA;
      const life =
        r.pattern === "willow"
          ? 2.2 + Math.random() * 1.1
          : 1.55 + Math.random() * 0.85;
      const drag = r.pattern === "willow" ? 0.945 : 0.962;
      const gravity = r.pattern === "willow" ? 4.4 : 2.8;

      this.spawnSpark(
        r.x,
        r.y,
        r.z,
        dx * spd,
        dy * spd,
        dz * spd,
        life,
        col,
        drag,
        gravity,
        r.pattern === "palm" || Math.random() > 0.65
      );
    }

    // Trigger bright atmospheric flash
    this.flashColor.copy(r.colorA);
    this.flashStrength = Math.min(1.6, Math.max(this.flashStrength, 1.15 * r.scale));
    this.flashLight.position.set(
      THREE.MathUtils.clamp(r.x * 0.35, -7, 7),
      THREE.MathUtils.clamp(r.y * 0.45, 3, 9),
      -9.5
    );

    this.onBurstSound?.(Math.min(1.2, r.scale));
  }

  /** Burst golden confetti inside the suite from around the chandelier */
  public triggerRoomConfetti(): void {
    for (let i = 0; i < this.maxConfetti; i++) {
      const c = this.confetti[i];
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.25 + Math.random() * 2.2;
      c.active = true;
      c.x = Math.cos(angle) * radius * 0.7;
      c.y = 2.65 + Math.random() * 0.7;
      c.z = -0.3 + Math.sin(angle) * radius * 0.7;
      c.vx = Math.cos(angle) * (0.6 + Math.random() * 1.6);
      c.vy = 0.3 + Math.random() * 1.0;
      c.vz = Math.sin(angle) * (0.6 + Math.random() * 1.6);
      c.rotX = Math.random() * Math.PI;
      c.rotY = Math.random() * Math.PI;
      c.rotZ = Math.random() * Math.PI;
      c.vRotX = (Math.random() - 0.5) * 6;
      c.vRotY = (Math.random() - 0.5) * 6;
      c.age = 0;
      c.life = 5.5 + Math.random() * 3.0;
      c.phase = Math.random() * Math.PI * 2;
    }
  }

  /** Effervescent golden champagne spray from the bottle nozzle */
  public triggerChampagneSpray(origin: THREE.Vector3): void {
    const gold = new THREE.Color(0xffe79e);
    const ivory = new THREE.Color(0xfff9e8);
    for (let i = 0; i < 65; i++) {
      const spread = 0.45;
      this.spawnSpark(
        origin.x,
        origin.y,
        origin.z,
        (Math.random() - 0.5) * spread * 2.4,
        1.4 + Math.random() * 1.7,
        (Math.random() - 0.5) * spread * 2.4,
        0.7 + Math.random() * 0.65,
        i % 2 === 0 ? gold : ivory,
        0.95,
        4.6,
        true
      );
    }
  }

  public update(dt: number, elapsed: number, midnightActive: boolean): void {
    // Gentle distant ambient skyline fireworks every few seconds
    if (!midnightActive) {
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = 4.2 + Math.random() * 4.5;
        this.launchShell({
          x: (Math.random() - 0.5) * 55,
          z: -42 - Math.random() * 24,
          targetY: 13 + Math.random() * 10,
          scale: 0.62,
          soundIntensity: 0.28,
        });
      }
    }

    // Update rising rockets
    const trailCol = new THREE.Color(0xffdfa0);
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;
      r.vy -= 5.2 * dt;
      r.trailTimer += dt;

      if (r.trailTimer >= 0.022) {
        r.trailTimer = 0;
        this.spawnSpark(
          r.x,
          r.y,
          r.z,
          (Math.random() - 0.5) * 0.6,
          -1.8,
          (Math.random() - 0.5) * 0.6,
          0.35,
          trailCol,
          0.92,
          2.0,
          false
        );
      }

      if (r.y >= r.targetY || r.vy <= 1.2) {
        this.detonateRocket(r);
        this.rockets.splice(i, 1);
      }
    }

    // Update spark particles
    for (let i = 0; i < this.maxSparks; i++) {
      const p = this.sparks[i];
      const idx = i * 3;
      if (!p.active) continue;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.sparkPositions[idx + 1] = -999;
        this.sparkColors[idx] = 0;
        this.sparkColors[idx + 1] = 0;
        this.sparkColors[idx + 2] = 0;
        continue;
      }

      const damping = Math.pow(p.drag, dt * 60);
      p.vx *= damping;
      p.vy = p.vy * damping - p.gravity * dt;
      p.vz *= damping;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = p.age / p.life;
      let fade = (1 - t) * (1 - t * 0.4);
      if (p.twinkle && t > 0.45) {
        fade *= 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 28 + i));
      }

      this.sparkPositions[idx] = p.x;
      this.sparkPositions[idx + 1] = p.y;
      this.sparkPositions[idx + 2] = p.z;

      this.sparkColors[idx] = p.r * fade;
      this.sparkColors[idx + 1] = p.g * fade;
      this.sparkColors[idx + 2] = p.b * fade;
    }

    (
      this.sparkGeo.attributes.position as THREE.BufferAttribute
    ).needsUpdate = true;
    (this.sparkGeo.attributes.color as THREE.BufferAttribute).needsUpdate =
      true;

    // Decay flash light
    this.flashStrength = Math.max(0, this.flashStrength - dt * 1.9);
    this.flashLight.color.copy(this.flashColor);
    this.flashLight.intensity = this.flashStrength * 26;

    // Update indoor confetti
    let confettiDirty = false;
    for (let i = 0; i < this.maxConfetti; i++) {
      const c = this.confetti[i];
      if (!c.active) continue;
      confettiDirty = true;

      c.age += dt;
      if (c.age >= c.life) {
        c.active = false;
        this.dummy.position.set(0, -50, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.confettiMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      if (c.y > 0.02) {
        c.vx *= Math.pow(0.95, dt * 60);
        c.vz *= Math.pow(0.95, dt * 60);
        c.vy = Math.max(-0.55, c.vy - 1.5 * dt);

        c.x += (c.vx + Math.sin(elapsed * 3.2 + c.phase) * 0.25) * dt;
        c.y += c.vy * dt;
        c.z += (c.vz + Math.cos(elapsed * 2.7 + c.phase) * 0.25) * dt;
        c.rotX += c.vRotX * dt;
        c.rotY += c.vRotY * dt;
      } else {
        c.y = 0.02;
        c.rotX = Math.PI / 2;
      }

      const fadeScale =
        c.age > c.life - 1.2 ? Math.max(0.001, (c.life - c.age) / 1.2) : 1;

      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(c.rotX, c.rotY, c.rotZ);
      this.dummy.scale.setScalar(fadeScale);
      this.dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (confettiDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.spriteTex.dispose();
    this.confettiMesh.geometry.dispose();
    (this.confettiMesh.material as THREE.Material).dispose();
  }
}

/** Indoor celebrations: confetti, the champagne cork and music in the air. */
import * as THREE from "three";
import { canvas } from "./textures";

export function createConfetti() {
  const count = 900;
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.022, 0.036), material, count);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const colours = [0xf2c14e, 0xe85d75, 0x5ec8e5, 0xf4f1de, 0xb388eb, 0xd4a24a];
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) mesh.setColorAt(i, tint.set(colours[i % colours.length]).multiplyScalar(0.55));
  const bits = Array.from({ length: count }, () => ({
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    r: new THREE.Euler(),
    s: new THREE.Vector3(),
    delay: 0,
    rest: false,
  }));
  const dummy = new THREE.Object3D();
  let age = 99;

  return {
    mesh,
    burst() {
      age = 0;
      mesh.visible = true;
      material.opacity = 1;
      for (const b of bits) {
        const indoor = Math.random() < 0.9;
        b.p.set((Math.random() - 0.5) * (indoor ? 7.4 : 8), 3.68, indoor ? (Math.random() - 0.5) * 6.4 : -4 - Math.random() * 1.8);
        b.v.set((Math.random() - 0.5) * 0.8, -Math.random() * 0.3, (Math.random() - 0.5) * 0.8);
        b.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        b.s.set(2 + Math.random() * 6, 2 + Math.random() * 6, 2 + Math.random() * 5);
        b.delay = Math.random() * 3.5;
        b.rest = false;
      }
    },
    update(dt: number) {
      if (!mesh.visible) return;
      age += dt;
      if (age > 55) {
        material.opacity = Math.max(0, 1 - (age - 55) / 6);
        if (material.opacity === 0) mesh.visible = false;
      }
      bits.forEach((b, i) => {
        const falling = age > b.delay;
        if (falling && !b.rest) {
          b.v.y = Math.max(b.v.y - dt * 1.4, -0.42 - Math.sin(age * b.s.x + i) * 0.16);
          b.p.x += (b.v.x * Math.exp(-age * 0.4) + Math.sin(age * b.s.y + i) * 0.18) * dt;
          b.p.z += (b.v.z * Math.exp(-age * 0.4) + Math.cos(age * b.s.z + i) * 0.18) * dt;
          b.p.y += b.v.y * dt;
          b.r.x += b.s.x * dt;
          b.r.y += b.s.y * dt * 0.6;
          if (b.p.y <= 0.02) {
            b.p.y = 0.014 + (i % 7) * 0.0012;
            b.rest = true;
            b.r.set(-Math.PI / 2, 0, b.r.z);
          }
        }
        dummy.position.copy(b.p);
        dummy.rotation.copy(b.r);
        dummy.scale.setScalar(falling ? 1 : 0);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** The cork of the champagne bottle, which can be popped again and again. */
export function createCork(cork: THREE.Object3D | undefined) {
  const home = cork?.position.clone() ?? new THREE.Vector3();
  const velocity = new THREE.Vector3();
  let age = -1;
  return {
    get popped() {
      return age >= 0;
    },
    home,
    pop() {
      if (!cork || age >= 0) return false;
      age = 0;
      velocity.set(0.55 + Math.random() * 0.4, 3.4, 0.7 + Math.random() * 0.5);
      return true;
    },
    update(dt: number) {
      if (!cork || age < 0) return;
      age += dt;
      velocity.y -= dt * 9.8;
      cork.position.addScaledVector(velocity, dt);
      cork.rotation.x += dt * 14;
      cork.rotation.z += dt * 9;
      if (cork.position.y < 0.03) {
        cork.position.y = 0.03;
        velocity.y *= -0.35;
        velocity.x *= 0.55;
        velocity.z *= 0.55;
        if (Math.abs(velocity.y) < 0.2) velocity.set(0, 0, 0);
      }
      // a fresh bottle, eventually
      if (age > 25) {
        age = -1;
        cork.position.copy(home);
        cork.rotation.set(0, 0, 0);
      }
    },
  };
}

/** Little golden notes that drift out of the gramophone horn. */
export function createNotes(origin: THREE.Vector3) {
  const group = new THREE.Group();
  const maps = ["♪", "♫", "♩"].map((glyph) => {
    const [el, ctx] = canvas(64, 64);
    ctx.fillStyle = "#ffdc8a";
    ctx.font = "52px serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, 32, 34);
    const t = new THREE.CanvasTexture(el);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
  const notes = Array.from({ length: 12 }, (_, i) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: maps[i % 3], transparent: true, depthWrite: false, opacity: 0 }));
    sprite.scale.setScalar(0.11);
    sprite.visible = false;
    group.add(sprite);
    return { sprite, age: 9, phase: i };
  });
  let next = 0;
  let cursor = 0;
  return {
    group,
    update(dt: number, playing: boolean) {
      next -= dt;
      if (playing && next <= 0) {
        next = 0.55;
        const n = notes[cursor++ % notes.length];
        n.age = 0;
      }
      for (const n of notes) {
        n.age += dt;
        n.sprite.visible = n.age < 3.6;
        if (!n.sprite.visible) continue;
        n.sprite.position.set(
          origin.x + n.age * 0.22 + Math.sin(n.age * 2 + n.phase) * 0.1,
          origin.y + n.age * 0.3,
          origin.z - n.age * 0.1 + Math.cos(n.age * 1.7 + n.phase) * 0.14,
        );
        n.sprite.material.opacity = Math.sin((n.age / 3.6) * Math.PI) * 0.9;
      }
    },
  };
}

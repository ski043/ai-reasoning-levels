/** Everything electric in the room, dimmed together by the wall switch. */
import * as THREE from "three";
import { glow } from "./textures";

interface Lamp {
  light?: THREE.PointLight | THREE.SpotLight;
  intensity: number;
  emissive: { material: THREE.MeshStandardMaterial; intensity: number }[];
  sprites: { material: THREE.SpriteMaterial; opacity: number }[];
}

export class Lamps {
  private items: Lamp[] = [];
  private glowMap = glow();
  on = true;
  /** Current brightness, 0 to 1, including the filament flicker. */
  level = 1;
  private since = 10;

  register(lamp: Partial<Lamp>) {
    this.items.push({ intensity: lamp.light?.intensity ?? 0, emissive: [], sprites: [], ...lamp });
  }

  /** A warm halo around a bulb that fades with its lamp. */
  halo(parent: THREE.Object3D, position: [number, number, number], size: number, color = 0xffb45a, opacity = 0.55) {
    const material = new THREE.SpriteMaterial({
      map: this.glowMap,
      color,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(material);
    sprite.position.set(...position);
    sprite.scale.setScalar(size);
    parent.add(sprite);
    return { material, opacity };
  }

  toggle() {
    this.on = !this.on;
    this.since = 0;
    return this.on;
  }

  update(dt: number) {
    this.since += dt;
    let level: number;
    if (this.on) {
      // old filaments stutter as they catch
      const s = this.since;
      level = s > 0.42 ? 1 : s < 0.05 ? 0.55 : s < 0.11 ? 0.1 : s < 0.2 ? 0.8 : s < 0.25 ? 0.35 : Math.min(1, s * 2.6);
    } else {
      level = Math.max(0, 1 - this.since * 9);
    }
    this.apply(level);
  }

  /** Also used to light the room for a moment, whatever the switch says. */
  apply(level: number) {
    this.level = level;
    for (const lamp of this.items) {
      if (lamp.light) lamp.light.intensity = lamp.intensity * level;
      for (const e of lamp.emissive) e.material.emissiveIntensity = 0.04 + e.intensity * level;
      for (const s of lamp.sprites) s.material.opacity = s.opacity * level;
    }
  }
}

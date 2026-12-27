/**
 * Finding what the mouse points at, the little golden sparkles that say
 * "you can touch this", and the ring that marks where the guest is walking to.
 */
import * as THREE from "three";
import type { Interactable } from "./context";
import { canvas, toTexture } from "./textures";

/** A four-pointed glint. */
function sparkleMap() {
  const [c, g] = canvas(64, 64);
  const halo = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  halo.addColorStop(0, "rgba(255,240,200,1)");
  halo.addColorStop(0.18, "rgba(255,200,100,0.5)");
  halo.addColorStop(1, "rgba(255,170,60,0)");
  g.fillStyle = halo;
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = "rgba(255,246,220,0.95)";
  g.beginPath();
  g.moveTo(32, 2);
  g.quadraticCurveTo(34, 30, 62, 32);
  g.quadraticCurveTo(34, 34, 32, 62);
  g.quadraticCurveTo(30, 34, 2, 32);
  g.quadraticCurveTo(30, 30, 32, 2);
  g.fill();
  return toTexture(c, { repeat: false });
}

export class Interaction {
  private ray = new THREE.Raycaster();
  private sparks: { sprite: THREE.Sprite; item: Interactable; phase: number }[] = [];
  private marker: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private markerAge = 10;

  constructor(
    scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private items: Interactable[],
  ) {
    const map = sparkleMap();
    for (const item of items) {
      if (!item.spark) continue;
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
      );
      sprite.position.copy(item.spark);
      sprite.renderOrder = 8;
      scene.add(sprite);
      this.sparks.push({ sprite, item, phase: this.sparks.length * 1.9 });
    }
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.15, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd48a, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.marker.visible = false;
    this.marker.renderOrder = 3;
    scene.add(this.marker);
  }

  /** The nearest usable thing under a point in normalised device coordinates. */
  pick(x: number, y: number, usable: (item: Interactable) => boolean): Interactable | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    let best: Interactable | null = null;
    let bestDistance = 14;
    for (const item of this.items) {
      if (!usable(item)) continue;
      item.hit.updateWorldMatrix(true, false);
      const hit = this.ray.intersectObject(item.hit, false)[0];
      if (hit && hit.distance < bestDistance) {
        best = item;
        bestDistance = hit.distance;
      }
    }
    return best;
  }

  /** Where a click meets the floor, if it does. */
  floorPoint(x: number, y: number): THREE.Vector3 | null {
    this.ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    const { origin, direction } = this.ray.ray;
    if (direction.y > -0.04) return null;
    const t = -origin.y / direction.y;
    return t < 14 ? origin.clone().addScaledVector(direction, t) : null;
  }

  mark(point: THREE.Vector3) {
    this.marker.position.set(point.x, 0.025, point.z);
    this.markerAge = 0;
  }

  update(dt: number, rt: number, usable: (item: Interactable) => boolean, hovered: Interactable | null, show: boolean) {
    for (const { sprite, item, phase } of this.sparks) {
      const d = sprite.position.distanceTo(this.camera.position);
      // quiet from afar, gone when already being looked at or nearly touched
      const near = THREE.MathUtils.smoothstep(d, 1.1, 2.3) * (1 - THREE.MathUtils.smoothstep(d, 5.5, 8));
      const twinkle = Math.pow(0.5 + 0.5 * Math.sin(rt * 1.7 + phase), 3);
      sprite.material.opacity = show && usable(item) && hovered !== item ? near * (0.25 + 0.7 * twinkle) : 0;
      sprite.material.rotation = rt * 0.5 + phase;
      sprite.scale.setScalar(0.035 + 0.035 * twinkle);
      sprite.position.y = item.spark!.y + Math.sin(rt * 1.3 + phase) * 0.02;
    }
    this.markerAge += dt;
    this.marker.visible = this.markerAge < 1.4;
    this.marker.material.opacity = Math.max(0, 1 - this.markerAge / 1.4) * 0.85;
    this.marker.scale.setScalar(1 + Math.sin(Math.min(1, this.markerAge * 3) * Math.PI) * 0.5);
  }
}

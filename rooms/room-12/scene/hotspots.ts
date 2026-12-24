// Invisible boxes over the things a guest can touch, each with a small marker.
import * as THREE from "three";

export type HotspotId =
  | "switch" | "button" | "ledger" | "card" | "rules" | "postcard" | "sketches" | "chart"
  | "gramophone" | "musicbox" | "bed" | "seat" | "gauge" | "door" | "telescope" | "bonsai" | "cup";

type Spot = { id: HotspotId; label: string; at: [number, number, number]; size: [number, number, number]; marker?: [number, number, number] };

const SPOTS: Spot[] = [
  { id: "switch", label: "Light switch", at: [0.02, 1.4, 3.34], size: [0.34, 0.5, 0.2], marker: [0.02, 1.64, 3.3] },
  { id: "button", label: "The red button", at: [1.92, 1.09, -2.32], size: [0.4, 0.34, 0.4], marker: [1.92, 1.34, -2.32] },
  { id: "ledger", label: "Guest ledger: book a stay", at: [3.08, 0.87, -0.45], size: [0.44, 0.16, 0.66], marker: [3.02, 1.02, -0.45] },
  { id: "card", label: "Reservation card", at: [-2.42, 0.82, -0.6], size: [0.14, 0.28, 0.4], marker: [-2.42, 1.02, -0.6] },
  { id: "rules", label: "House rules", at: [1.05, 1.68, 3.34], size: [0.66, 0.84, 0.12], marker: [1.05, 2.18, 3.3] },
  { id: "postcard", label: "A postcard", at: [-3.14, 0.66, 0.83], size: [0.3, 0.08, 0.22], marker: [-3.1, 0.74, 0.86] },
  { id: "sketches", label: "Studies of her", at: [-3.55, 1.9, 1.45], size: [0.12, 0.74, 1.66], marker: [-3.5, 2.38, 1.45] },
  { id: "chart", label: "Sea chart", at: [-3.08, 1.95, -2.68], size: [0.55, 0.72, 0.55], marker: [-3.04, 1.5, -2.64] },
  { id: "gramophone", label: "Gramophone", at: [2.68, 0.98, 2.56], size: [0.55, 0.8, 0.55], marker: [2.5, 1.66, 2.45] },
  { id: "musicbox", label: "Music box", at: [3.34, 1.2, 1.06], size: [0.3, 0.24, 0.36], marker: [3.18, 1.36, 1.06] },
  { id: "bed", label: "Lie down", at: [-2.15, 0.62, -0.6], size: [1.5, 0.36, 1.5], marker: [-1.75, 0.92, -0.6] },
  { id: "seat", label: "Sit by the window", at: [-0.3, 0.45, -2.9], size: [2.6, 0.3, 0.56], marker: [-0.6, 0.66, -2.75] },
  { id: "gauge", label: "Depth gauge", at: [1.9, 1.85, 3.34], size: [0.44, 0.44, 0.14], marker: [1.9, 2.18, 3.3] },
  { id: "door", label: "Hallway door", at: [-1.05, 1.15, 3.34], size: [0.96, 2.2, 0.14], marker: [-0.65, 1.18, 3.24] },
  { id: "telescope", label: "Look through the telescope", at: [-1.95, 1.05, -2.3], size: [0.55, 0.4, 0.55], marker: [-1.95, 1.36, -2.3] },
  { id: "bonsai", label: "The only tree for 4,012 metres", at: [-3.0, 0.98, -2.1], size: [0.46, 0.56, 0.46], marker: [-3.0, 1.34, -2.1] },
  { id: "cup", label: "A cup of tea", at: [2.99, 0.85, 0.14], size: [0.18, 0.12, 0.18], marker: [2.99, 0.98, 0.14] },
];

function markerTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  g.addColorStop(0, "rgba(255,240,200,1)");
  g.addColorStop(0.16, "rgba(255,226,160,.95)");
  g.addColorStop(0.3, "rgba(255,200,110,.18)");
  g.addColorStop(1, "rgba(255,190,90,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = "rgba(255,224,165,.9)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(32, 32, 17, 0, 7);
  ctx.stroke();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createHotspots() {
  const group = new THREE.Group();
  const texture = markerTexture();
  const spots = SPOTS.map((spot, i) => {
    const box = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...spot.at), new THREE.Vector3(...spot.size));
    const marker = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }),
    );
    marker.position.set(...(spot.marker ?? spot.at));
    marker.scale.setScalar(0.075);
    group.add(marker);
    return { ...spot, box, marker, phase: i * 1.7 };
  });
  const hit = new THREE.Vector3();
  return {
    group,
    pick(ray: THREE.Ray, reach = 9) {
      let best: (typeof spots)[number] | null = null;
      let distance = reach;
      // a click on the golden ring counts, even where it floats outside the box
      let ring: (typeof spots)[number] | null = null;
      for (const spot of spots) {
        const toRing = spot.marker.position.distanceTo(ray.origin);
        if (toRing < reach && ray.distanceToPoint(spot.marker.position) < Math.max(0.045, toRing * 0.022)) ring = spot;
        if (!ray.intersectBox(spot.box, hit)) continue;
        const d = hit.distanceTo(ray.origin);
        if (d < distance) {
          distance = d;
          best = spot;
        }
      }
      return ring ?? best;
    },
    update(time: number, camera: THREE.Vector3, hovered: HotspotId | null, hidden: boolean) {
      for (const spot of spots) {
        const d = camera.distanceTo(spot.marker.position);
        const near = THREE.MathUtils.smoothstep(d, 0.5, 1) * (1 - THREE.MathUtils.smoothstep(d, 4.2, 6.5));
        const lively = spot.id === "button" || spot.id === "ledger" || spot.id === "switch" ? 1 : 0.6;
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.2 + spot.phase);
        const target = hidden ? 0 : hovered === spot.id ? 1 : (0.22 + pulse * 0.4) * lively * (0.35 + near * 0.65);
        spot.marker.material.opacity += (target - spot.marker.material.opacity) * 0.2;
        spot.marker.scale.setScalar((hovered === spot.id ? 0.1 : 0.06) * Math.min(1.6, Math.max(0.7, d * 0.4)));
      }
    },
  };
}

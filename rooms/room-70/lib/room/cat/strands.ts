import * as THREE from "three";
import type { Quality } from "../layout";

/** Repeatable random numbers. */
export function randomizer(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hairs across one tile of the strand texture. */
export const STRANDS = 64;

/**
 * Cross-sections of 64 x 64 hairs, tileable.
 * R: 1 at the middle of the nearest hair, 0 far from it. G: a random number per hair.
 * The same picture read at a larger scale gives the locks: B, A point from a pixel to the middle of its cell.
 */
export function strandTexture(quality: Quality): THREE.DataTexture {
  const size = quality === "low" ? 256 : 512;
  const random = randomizer(70);
  const n = STRANDS;
  const hairs = Array.from({ length: n * n }, (_, i) => ({
    x: (i % n) + 0.5 + (random() - 0.5) * 0.8,
    y: Math.floor(i / n) + 0.5 + (random() - 0.5) * 0.8,
    id: random(),
  }));
  const data = new Uint8Array(size * size * 4);
  const scale = n / size;
  for (let j = 0, k = 0; j < size; j++)
    for (let i = 0; i < size; i++, k += 4) {
      const x = (i + 0.5) * scale, y = (j + 0.5) * scale;
      const cx = Math.floor(x), cy = Math.floor(y);
      let best = 9, dx = 0, dy = 0, id = 0;
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          const h = hairs[((cy + v + n) % n) * n + ((cx + u + n) % n)];
          // Neighbours across the border of the tile are a whole tile away.
          const px = h.x + Math.floor((cx + u) / n) * n - x, py = h.y + Math.floor((cy + v) / n) * n - y;
          const d = px * px + py * py;
          if (d < best) (best = d), (dx = px), (dy = py), (id = h.id);
        }
      data[k] = 255 * Math.max(0, 1 - Math.sqrt(best));
      data[k + 1] = 255 * id;
      data[k + 2] = 127.5 + 100 * dx;
      data[k + 3] = 127.5 + 100 * dy;
    }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = quality === "high" ? 4 : 1;
  texture.needsUpdate = true;
  return texture;
}

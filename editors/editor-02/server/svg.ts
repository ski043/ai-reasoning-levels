// Draws an SVG to a PNG in a process of its own. Usage: svg.ts in out
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
const [, , from, to] = process.argv;
const img = await loadImage(readFileSync(from));
const w = img.width || 512, h = img.height || 512, k = Math.min(8, Math.max(1, 2048 / Math.max(w, h)));
const c = createCanvas(Math.round(w * k), Math.round(h * k));
c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
writeFileSync(to, c.toBuffer('image/png'));
console.log(JSON.stringify({ w: Math.round(w), h: Math.round(h) }));

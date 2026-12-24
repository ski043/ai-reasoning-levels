// Shows where Chrome and Node differ: node scripts/run-ts.mjs test/render/parity.ts <picture.png> [scene part ...] [--width=640] [--cpu] [--worst=24]
import { writeFileSync } from 'node:fs';
import { openChrome } from './chrome';
import { canvasOf, compare, drawInNode, sheet } from './node';
import { SCENES } from './scenes';

const [file, ...rest] = process.argv.slice(2), option = (k: string, d: number) => Number(rest.find((r) => r.startsWith(`--${k}=`))?.split('=')[1] ?? d);
const parts = rest.filter((r) => !r.startsWith('--')), width = option('width', 640), height = Math.round((width * 9) / 16), worst = option('worst', 24), cpu = rest.includes('--cpu');
const chrome = await openChrome(), found: { name: string; mean: number; strong: number; a: Uint8Array; b: Uint8Array }[] = [];
for (const scene of SCENES.filter((s) => !parts.length || parts.some((p) => s.name.startsWith(p)))) {
  const a = new Uint8Array(drawInNode(scene, width, height).getContext('2d').getImageData(0, 0, width, height).data), b = await chrome.draw(scene.name, width, height, cpu);
  found.push({ name: scene.name, ...compare(a, b), a, b });
}
await chrome.close();
found.sort((x, y) => y.mean + y.strong * 100 - (x.mean + x.strong * 100));
for (const f of found.slice(0, 60)) console.log(f.name.padEnd(44), f.mean.toFixed(3).padStart(8), (f.strong * 100).toFixed(3).padStart(8) + ' %');
const difference = (a: Uint8Array, b: Uint8Array) => a.map((v, i) => (i % 4 === 3 ? 255 : Math.min(255, Math.abs(v - b[i]) * 4)));
writeFileSync(file, sheet(found.slice(0, worst).flatMap((f) => [
  { name: `${f.name} in Node`, image: canvasOf(f.a, width, height) }, { name: 'in Chrome', image: canvasOf(f.b, width, height) }, { name: `difference x 4, mean ${f.mean.toFixed(2)}`, image: canvasOf(difference(f.a, f.b), width, height) },
]), 3, width, height));

// Run in a process of its own: `node server/fonts/check.ts <font file>`. The text engine is
// native code, and a file made to break it must not take the server with it. Everything the
// file draws is drawn once here, before any export does. Prints {"cap": number}.
import { readFileSync } from 'node:fs';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { readSfnt } from './sfnt.ts';

const data = readFileSync(process.argv[2]);
const info = readSfnt(data);
const family = 'RS check';
if (!GlobalFonts.register(data, family)) process.exit(3);

const canvas = createCanvas(2400, 900);
const ctx = canvas.getContext('2d');
ctx.textBaseline = 'alphabetic';
ctx.lineJoin = 'round';
ctx.lineWidth = 6;
const draw = (text: string, px: number) => {
  ctx.font = `400 ${px}px "${family}"`;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.measureText(text);
  ctx.strokeText(text, 20, px);
  ctx.fillText(text, 20, px);
};
const chars = info.codepoints.map((c) => String.fromCodePoint(c));
for (let i = 0; i < chars.length; i += 32) draw(chars.slice(i, i + 32).join(''), 64);
// the sizes large titles are set in
for (let i = 0; i < Math.min(chars.length, 96); i += 4) draw(chars.slice(i, i + 4).join(''), 600);
canvas.data();

/** how high the capital H of this face stands above the baseline, from its pixels */
function capOfH(): number | null {
  const px = 640, baseline = 880;
  ctx.font = `400 ${px}px "${family}"`;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillText('H', 40, baseline);
  const pixels = ctx.getImageData(0, 0, 900, baseline).data;
  for (let y = 0; y < baseline; y++) {
    for (let x = 0; x < 900; x++) if (pixels[(y * 900 + x) * 4 + 3] > 127) return (baseline - y) / px;
  }
  return null;
}

// the H itself, where the font has one: the number the file states is often wrong
const measured = info.codepoints.includes(72) ? capOfH() : null;
const cap = measured !== null && measured > 0.3 && measured < 1.3 ? measured : info.capHeight ?? 0.7;
console.log(JSON.stringify({ cap }));

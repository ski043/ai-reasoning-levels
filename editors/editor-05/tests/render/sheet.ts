// Puts rendered scenes on labelled sheets to look at them.
// Usage: node tests/render/sheet.ts <folder with .rgba files> <output prefix> [filter]
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import CanvasKitInit from 'canvaskit-wasm';

const [dir, prefix, filter] = process.argv.slice(2);
const wasm = path.dirname(createRequire(import.meta.url).resolve('canvaskit-wasm/bin/canvaskit.js'));
const ck = await CanvasKitInit({ locateFile: (f: string) => path.join(wasm, f) });
const meta = JSON.parse(await readFile(path.join(dir, 'names.json'), 'utf8')) as { names: string[]; width: number; height: number };
const names = meta.names.filter((n) => !filter || new RegExp(filter).test(n));
const typeface = ck.Typeface.MakeFreeTypeFaceFromData((await readFile('assets/fonts/Inter.ttf').catch(() => readFile('assets/fonts/Inter-Regular.ttf'))).buffer as ArrayBuffer)!;
const font = new ck.Font(typeface, 15);
const [cols, rows, w, h] = [6, 7, 320, 180];
for (let s = 0; s * cols * rows < names.length; s++) {
  const part = names.slice(s * cols * rows, (s + 1) * cols * rows);
  const lines = Math.ceil(part.length / cols);
  const surface = ck.MakeSurface(cols * (w + 6), lines * (h + 24))!;
  const canvas = surface.getCanvas();
  canvas.clear(ck.Color(30, 30, 34));
  const paint = new ck.Paint();
  paint.setColor(ck.WHITE);
  for (const [i, name] of part.entries()) {
    const pixels = new Uint8Array(await readFile(path.join(dir, `${name.replaceAll(' ', '_')}.rgba`)));
    const image = ck.MakeImage({ width: meta.width, height: meta.height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB }, pixels, meta.width * 4)!;
    const x = (i % cols) * (w + 6);
    const y = Math.floor(i / cols) * (h + 24);
    canvas.drawImageRectOptions(image, ck.LTRBRect(0, 0, meta.width, meta.height), ck.LTRBRect(x, y, x + w, y + h), ck.FilterMode.Linear, ck.MipmapMode.None, null);
    canvas.drawText(name, x + 4, y + h + 17, paint, font);
    image.delete();
  }
  await writeFile(`${prefix}${s + 1}.png`, surface.makeImageSnapshot().encodeToBytes()!);
  console.log(`${prefix}${s + 1}.png`, part.length);
}

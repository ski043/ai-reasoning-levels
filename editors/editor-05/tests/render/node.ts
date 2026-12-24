import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import CanvasKitInit from 'canvaskit-wasm';
import { create, globals } from 'webgpu';
import type { Tex } from '../../shared/gpu/types.ts';
import { WebGpuGpu } from '../../shared/gpu/webgpu.ts';
import { TextEngine } from '../../shared/text/engine.ts';
import { compareCloseUps, drawScenes } from './draw.ts';
import { SIZE } from './scenes.ts';

const out = process.argv[2];
await mkdir(out, { recursive: true });
Object.assign(globalThis, globals);
const keep = globalThis as unknown as { gpuRoot: GPU; adapter: GPUAdapter; device: GPUDevice };
keep.gpuRoot = create([]);
keep.adapter = (await keep.gpuRoot.requestAdapter())!;
keep.device = await keep.adapter.requestDevice();
let failures = 0;
keep.device.addEventListener('uncapturederror', (e) => { failures++; if (failures < 12) console.error('GPU:', (e as GPUUncapturedErrorEvent).error.message.slice(0, 900)); });

const wasm = path.dirname(createRequire(import.meta.url).resolve('canvaskit-wasm/bin/canvaskit.js'));
const ck = await CanvasKitInit({ locateFile: (f: string) => path.join(wasm, f) });
const text = new TextEngine(ck, (file) => readFile(path.join('assets/fonts', file)));
const gpu = new WebGpuGpu(keep.device);
const names: string[] = [];
const started = performance.now();
const read = async (tex: Tex): Promise<Uint8Array> => {
  const back = await gpu.read(tex);
  const row = tex.width * 4;
  const pixels = new Uint8Array(row * tex.height);
  for (let y = 0; y < tex.height; y++) pixels.set(back.bytes.subarray(y * back.bytesPerRow, y * back.bytesPerRow + row), y * row);
  back.release();
  return pixels;
};
await drawScenes(gpu, text, read, async (name, pixels) => {
  await writeFile(path.join(out, `${name.replaceAll(' ', '_')}.rgba`), pixels);
  names.push(name);
});
await writeFile(path.join(out, 'names.json'), JSON.stringify({ names, ...SIZE }));
console.log(`node: ${names.length} scenes in ${Math.round(performance.now() - started)} ms, ${failures} GPU errors`);
const { all, bad } = await compareCloseUps(gpu, text, read);
console.log(`node: ${all - bad.length} of ${all} scenes look the same from close up`);
for (const line of bad) console.log(`DIFFERS from close up ${line}`);
process.exit(failures || bad.length ? 1 : 0);

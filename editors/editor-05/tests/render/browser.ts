import CanvasKitInit from 'canvaskit-wasm';
import { WebGlGpu } from '../../shared/gpu/webgl.ts';
import { TextEngine } from '../../shared/text/engine.ts';
import { drawScenes } from './draw.ts';

(window as unknown as { run: () => Promise<string> }).run = async () => {
  const canvas = new OffscreenCanvas(640, 360);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false })!;
  const ck = await CanvasKitInit({ locateFile: (f: string) => `/ck/${f}` });
  const text = new TextEngine(ck, async (file) => (await fetch(`/fonts/${file}`)).arrayBuffer());
  const gpu = new WebGlGpu(gl);
  const started = performance.now();
  let count = 0;
  await drawScenes(gpu, text, async (tex) => gpu.read(tex), async (name, pixels) => {
    count++;
    await fetch(`/result?name=${encodeURIComponent(name.replaceAll(' ', '_'))}`, { method: 'POST', body: pixels as Uint8Array<ArrayBuffer> });
  });
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return `browser: ${count} scenes in ${Math.round(performance.now() - started)} ms on ${info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '?'}, gl error ${gl.getError()}`;
};

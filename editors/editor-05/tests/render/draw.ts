import type { Gpu, Tex } from '../../shared/gpu/types.ts';
import type { Project } from '../../shared/model/types.ts';
import { Compositor } from '../../shared/render/compositor.ts';
import { planFrame } from '../../shared/render/plan.ts';
import type { TextEngine } from '../../shared/text/engine.ts';
import { compileProject } from '../../shared/timeline/compile.ts';
import { MEDIA, scenes, SIZE, testPicture, type Scene } from './scenes.ts';

type Read = (tex: Tex) => Promise<Uint8Array>;

function artist(gpu: Gpu, text: TextEngine, read: Read): (scene: Scene, project: Project, width: number, height: number) => Promise<Uint8Array> {
  const compositor = new Compositor(gpu, text);
  // Measured movement is not part of these scenes, so shots are moved by a fixed amount.
  compositor.steady = (_, frame) => ({ warp: [0.9, -0.03, 0.05, 0.9], drift: [0.01 + (frame % 3) * 0.004, -0.02], zoom: 1.1 });
  const pictures = new Map<string, Tex>();
  const picture = (id: string, frame: number): Tex => {
    const key = `${id}:${frame}`;
    const known = pictures.get(key);
    if (known) return known;
    const image = testPicture(id, frame);
    const tex = gpu.createTexture(image.width, image.height);
    gpu.upload(tex, image.pixels);
    pictures.set(key, tex);
    return tex;
  };
  return async (scene, project, width, height) => {
    for (const t of project.titles) await text.ensure(t.font, t.text);
    if (project.captions) await text.ensure(project.captions.style.font, 'abc');
    const compiled = compileProject(project, (id) => MEDIA.find((m) => m.id === id));
    const result = compositor.render(compiled, planFrame(compiled, scene.frame), width, height, (shot) => picture(shot.clip.media.id, shot.frame));
    if (!result.complete) throw new Error(`${scene.name}: something was not ready`);
    const pixels = await read(result.tex);
    compositor.finish();
    return pixels;
  };
}

export async function drawScenes(gpu: Gpu, text: TextEngine, read: Read, done: (name: string, pixels: Uint8Array) => Promise<void> | void): Promise<void> {
  const draw = artist(gpu, text, read);
  for (const scene of scenes()) await done(scene.name, await draw(scene, scene.project, SIZE.width, SIZE.height));
}

/**
 * What the camera shows from close up is the same as a part of a larger picture. Transitions are left
 * out, because they move the finished picture, and captions, because the camera never touches them.
 */
export async function compareCloseUps(gpu: Gpu, text: TextEngine, read: Read): Promise<{ all: number; bad: string[] }> {
  const [close, large] = [artist(gpu, text, read), artist(gpu, text, read)];
  const [x, y, by] = [0.4, 0.55, 2];
  const bad: string[] = [];
  const some = scenes().filter((s) => !s.project.captions && !s.project.clips.some((c) => c.transition));
  for (const scene of some) {
    const { project } = scene;
    let lane = 0;
    const laid = <T extends object>(items: T[] | undefined): T[] => (items ?? []).map((o) => ({ ...o, lane: ++lane }));
    const flat: Project = { ...project, overlays: laid(project.overlays), adjustments: laid(project.adjustments), shapes: laid(project.shapes), titles: laid(project.titles) };
    const { width } = SIZE;
    const height = Math.round((width * project.height) / project.width / 2) * 2;
    const a = await close(scene, { ...flat, adjustments: [...flat.adjustments!, { id: 'zoom', start: 0, end: 4, lane: lane + 1, fadeIn: 0, fadeOut: 0, zoom: { x, y, by } }] }, width, height);
    const b = await large(scene, flat, width * by, height * by);
    const [left, top] = [Math.round(x * width * by - width / 2), Math.round(y * height * by - height / 2)];
    let [sum, far] = [0, 0];
    for (let row = 0; row < height; row++) {
      for (let i = row * width * 4, o = ((row + top) * width * by + left) * 4; i < (row + 1) * width * 4; i++, o++) {
        const d = Math.abs(a[i] - b[o]);
        sum += d;
        if (d > 24) far++;
      }
    }
    if (sum / a.length > 1.2 || far / a.length > 0.02) bad.push(`${scene.name}: mean ${(sum / a.length).toFixed(3)}, ${((far / a.length) * 100).toFixed(2)} % far`);
  }
  return { all: some.length, bad };
}

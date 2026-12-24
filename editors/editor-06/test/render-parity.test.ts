// The exported video looks like the preview: every feature is drawn by Chrome and by Node from the same input and
// compared. To look at the differences: node scripts/run-ts.mjs test/render/parity.ts <picture.png> [scene ...]
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openChrome, type Chrome } from './render/chrome';
import { compare, drawInNode, type Difference } from './render/node';
import { SCENES, type Scene } from './render/scenes';

const W = 640, H = 360, PAGES = 4;
let pages: Chrome[];
beforeAll(async () => { pages = await Promise.all(Array.from({ length: PAGES }, openChrome)); });
afterAll(async () => { await Promise.all(pages.map((p) => p.close())); });

async function differences(scenes: Scene[], cpuOnly: boolean): Promise<(Difference & { name: string })[]> {
  const left = [...scenes], found: (Difference & { name: string })[] = [];
  await Promise.all(pages.map(async (page) => {
    for (let scene = left.shift(); scene; scene = left.shift()) {
      const inChrome = await page.draw(scene.name, W, H, cpuOnly);
      const inNode = drawInNode(scene, W, H).getContext('2d').getImageData(0, 0, W, H).data;
      found.push({ name: scene.name, ...compare(inNode, inChrome) });
    }
  }));
  return found;
}

/** Mean difference out of 255, and the share of pixels that are clearly different. */
interface Limit { mean: number; strong: number }
const NORMAL: Limit = { mean: 1.7, strong: 0.0025 };
/** Skia rounds down with every scaling, which adds up where a picture is scaled and blurred in several steps. */
const LAYERED: Limit = { mean: 3.8, strong: 0.0025 };
/** Hard thresholds turn the last bit of a colour into a different colour. */
const HARD: Limit = { mean: 1.7, strong: 0.025 };
const limitOf = (name: string): Limit =>
  /^transition\/(whip|blur|pixelate)|^effect\/(grain|comic)/.test(name) ? LAYERED
    : /^effect\/(posterise|stencil)|preset\/countdown/.test(name) ? HARD : NORMAL;

describe('Chrome and Node draw the same picture', () => {
  it('with WebGL2, in every scene', async () => {
    const found = await differences(SCENES, false);
    expect(found).toHaveLength(SCENES.length);
    const bad = found.filter((d) => d.mean > limitOf(d.name).mean || d.strong > limitOf(d.name).strong);
    expect(bad).toEqual([]);
  });
  it('from every kind of picture a player can hand over', async () => {
    const found = await pages[0].call<Record<string, number>>('comparePictures');
    expect(Object.keys(found)).toHaveLength(9);
    expect(Object.entries(found).filter(([, mean]) => mean > 1.5)).toEqual([]);
  });
  it('without WebGL2, wherever pixels are recoloured', async () => {
    const bad = (await differences(SCENES.filter((s) => /^(look|effect|overlay)\/|clip\/(colour|wheels)/.test(s.name)), true))
      .filter((d) => d.mean > limitOf(d.name).mean || d.strong > limitOf(d.name).strong);
    expect(bad).toEqual([]);
  });
});

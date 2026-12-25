// Written colours and long words: what shared/color.ts and shared/raster.ts make of them, on
// the server canvas. Preview and export run the same code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { cssColor, readColor, solidColor } from '../../shared/color.ts';
import { FONTS } from '../../shared/fonts.ts';
import { buildFramePlan } from '../../shared/plan.ts';
import { layoutText, shapeRaster, textRaster } from '../../shared/raster.ts';
import type { Ctx, Raster } from '../../shared/raster.ts';
import type { Clip, MediaInfo, ProjectData, TextStyle } from '../../shared/types.ts';

for (const f of FONTS) GlobalFonts.registerFromPath(path.resolve(import.meta.dirname, '../../assets/fonts', f.file), f.family);
const measure = createCanvas(8, 8).getContext('2d') as unknown as Ctx;

/** the colours of the solid pixels a raster draws, most frequent first */
function inks(raster: Raster): string[] {
  const canvas = createCanvas(raster.width, raster.height);
  raster.draw(canvas.getContext('2d') as unknown as Ctx);
  const data = canvas.getContext('2d').getImageData(0, 0, raster.width, raster.height).data;
  const count = new Map<string, number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 250) continue;
    const hex = `#${[0, 1, 2].map((k) => data[i + k].toString(16).padStart(2, '0')).join('')}`;
    count.set(hex, (count.get(hex) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
}

describe('colours as people write them', () => {
  test('every usual notation is read', () => {
    const same = (text: string, hex: string) => assert.equal(cssColor(text, 'none'), hex, text);
    same('#F00', '#ff0000');
    same(' Tomato ', '#ff6347');
    same('rgb(255, 0, 0)', '#ff0000');
    same('rgb(100% 0% 0%)', '#ff0000');
    same('hsl(120, 100%, 25%)', '#008000');
    same('hsl(0.5turn 100% 50%)', '#00ffff');
    same('hwb(0 20% 20%)', '#cc3333');
    same('lab(100% 0 0)', '#ffffff');
    same('oklch(0 0 0)', '#000000');
    same('color(srgb 0 0 1)', '#0000ff');
    same('color-mix(in srgb, red 50%, blue)', '#800080');
    same('#ff000080', 'rgba(255,0,0,0.502)');
    same('rgb(0 0 0 / 25%)', 'rgba(0,0,0,0.25)');
    assert.deepEqual(readColor('transparent'), [0, 0, 0, 0]);
  });

  test('what is not a colour gets the stand-in', () => {
    for (const bad of ['', 'zzz', '#12', '#ggg', 'rgb()', 'rgb(1,2)', 'hsl(a, b, c)', 'url(x)', 'var(--x)', null, 7, 'x'.repeat(5000)]) {
      assert.equal(readColor(bad), null, String(bad));
      assert.equal(cssColor(bad, '#abcdef'), '#abcdef');
    }
    assert.equal(solidColor('rgba(255,255,255,0.5)', '#000000'), '#808080');
  });

  test('a title with an unusable colour is still seen', () => {
    for (const bad of ['', 'zzz', 'rgb(broken']) {
      const style: TextStyle = { font: 'Inter-800', stroke: { color: 'nonsense', width: 0.08 } };
      const seen = inks(textRaster(measure, 'SEEN', style, bad, 80, 600, 1));
      assert.deepEqual([...seen.slice(0, 2)].sort(), ['#000000', '#ffffff'], `${JSON.stringify(bad)}: ${seen.slice(0, 4)}`);
    }
  });

  test('a shape with an unusable or a named colour is drawn', () => {
    const shape = { id: 's', type: 'rect' as const, start: 0, end: 1, x: 0.5, y: 0.5, w: 0.5, h: 0.5 };
    assert.equal(inks(shapeRaster({ ...shape, fill: 'zzz' }, 100, 100, 0))[0], '#ffffff');
    assert.equal(inks(shapeRaster({ ...shape, fill: 'rebeccapurple' }, 100, 100, 0))[0], '#663399');
    assert.deepEqual(inks(shapeRaster({ ...shape, fill: '' }, 100, 100, 0)), []);
  });

  test('the colours in a frame plan are ones both compositors read', () => {
    const media: Record<string, MediaInfo> = { m: { id: 'm', type: 'video', duration: 2, width: 100, height: 100, hasAudio: false, fps: 30 } };
    const clip = (over: Partial<Clip>): Clip => ({ id: 'c', mediaId: 'm', start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, transform: { scale: 0.5 }, ...over });
    const project = (c: Clip, background?: string): ProjectData => ({ name: 'p', width: 640, height: 360, fps: 30, background, clips: [c], audio: [], titles: [] }) as ProjectData;
    const plan = buildFramePlan(project(clip({
      border: { width: 0.01, color: 'gold' },
      shadow: { blur: 0.02, dx: 0, dy: 0, color: 'rgb(0 0 0 / 50%)', opacity: 0.8 },
      chroma: { color: 'lime', similarity: 0.3, smoothness: 0.1, spill: 0 },
    }), 'navy'), media, 0, 640, 360, measure);
    const layer = plan.base.layers[0];
    assert.equal(plan.base.fill, '#000080');
    assert.ok(layer.kind === 'media');
    assert.equal(layer.border!.color, '#ffd700');
    assert.equal(layer.shadow!.color, '#000000');
    assert.ok(Math.abs(layer.shadow!.opacity - 0.4) < 1e-9);
    assert.deepEqual([layer.chroma!.r, layer.chroma!.g, layer.chroma!.b], [0, 1, 0]);
    const odd = buildFramePlan(project(clip({ border: { width: 0.01, color: 'zzz' }, backdrop: { type: 'color', color: 'nope' } }), 'zzz'), media, 0, 640, 360, measure);
    assert.equal(odd.base.fill, '#000000');
    assert.equal((odd.base.layers[0] as { border: { color: string } }).border.color, '#ffffff');
  });
});

describe('a word is never cut in two', () => {
  const lines = (text: string, px: number, maxWidth: number, style: Partial<TextStyle> = {}) =>
    layoutText(measure, text, { font: 'Inter-800', ...style }, px, maxWidth);

  test('long words shrink to fit a tall picture', () => {
    // the sizes of the title presets and of the report, on 1080 x 1920 and 540 x 960
    const cases: [string, number, number, Partial<TextStyle>?][] = [
      ['SUBSCRIBE', 192, 1015], ['Congratulations!', 154, 1015], ['WAIT', 192, 507], ['Outline', 269, 1015, { uppercase: true, font: 'Anton-400' }],
      ['one Donaudampfschifffahrtsgesellschaftskapitän two', 100, 507], ['Unbelievably extraordinary', 260, 1015, { letterSpacing: 0.1 }],
    ];
    for (const [text, px, maxWidth, style] of cases) {
      const laid = lines(text, px, maxWidth, style);
      const words = (style?.uppercase ? text.toUpperCase() : text).split(' ');
      assert.deepEqual(laid.lines.flatMap((l) => l.words.map((w) => w.text)), words, text);
      assert.ok(laid.width <= maxWidth * 1.001 + 1, `${text}: ${laid.width} wider than ${maxWidth}`);
      assert.ok(laid.px <= px, text);
    }
  });

  test('text that fits keeps its size', () => {
    assert.equal(lines('wraps between these words', 60, 400).px, 60);
  });

  test('Chinese and Japanese wrap between characters and keep their size', () => {
    const laid = lines('これはとても長い日本語のタイトルです。折り返されます。', 60, 400);
    assert.equal(laid.px, 60);
    assert.ok(laid.lines.length > 2);
    for (const l of laid.lines) assert.ok(!/^[。、！？」』）]/.test(l.text), l.text);
    assert.equal(laid.lines.map((l) => l.text).join(''), 'これはとても長い日本語のタイトルです。折り返されます。');
  });

  test('a long address breaks after punctuation, not inside its words', () => {
    const url = 'https://www.example.com/a/very/long/path/to/some/page-about-videos?ref=channel';
    const laid = lines(url, 40, 500);
    assert.equal(laid.lines.map((l) => l.text).join(''), url);
    assert.ok(laid.lines.length > 1);
    for (const l of laid.lines.slice(0, -1)) assert.match(l.text, /[/\-.?=:]$/);
  });

  test('a run nobody could read at any size is cut after all, and stays on the picture', () => {
    const laid = lines('a'.repeat(1500), 100, 500);
    assert.ok(laid.px >= 10);
    assert.ok(laid.width <= 501.5);
  });
});

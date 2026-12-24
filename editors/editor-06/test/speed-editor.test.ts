// Speed curves and smooth slow motion as people use them: mouse and keyboard on the real editor, and what that does to the project.
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import type { Clip, Project } from '@shared/types';
import { itemEnd, itemLength, sourceAt, speedAt } from '@shared/timing';
import { ready } from './app/browser';
import { open, stand, type Panel, type Stand } from './inspector/panel';

let s: Stand;
beforeAll(async () => { s = await stand('speed'); }, 180_000);
afterAll(() => s?.bench.close());
/** Patient enough for a computer that is busy with other tests. */
const until = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 25_000 });

const clipOf = (p: Project, id: string) => p.clips.find((c) => c.id === id)!;
const points = (c: Clip) => (c.speedCurve ?? []).map((q) => [+q.at.toFixed(2), +(q.v * (c.speed ?? 1)).toFixed(2)]);
const editor = (t: Panel) => t.side.getByRole('group', { name: 'Points of the speed curve' });
const point = (t: Panel, i: number) => editor(t).getByRole('button', { name: new RegExp(`^Point ${i} of `) });

async function onClip(id: string): Promise<Panel> {
  const t = await open(s);
  await t.select(id);
  await t.tab('Motion');
  await editor(t).scrollIntoViewIfNeeded();
  return t;
}
/** The place of a speed in the drawing, found with the two outer points of a clip that runs at 1×. */
async function drawing(t: Panel): Promise<(at: number, speed: number) => [x: number, y: number]> {
  const [a, b] = await Promise.all([1, 2].map(async (i) => (await point(t, i).boundingBox())!)), well = (await editor(t).locator('svg').first().boundingBox())!;
  const left = a.x + a.width / 2, right = b.x + b.width / 2, one = a.y + a.height / 2, octave = (one - well.y) / 4;
  return (at, speed) => [left + (right - left) * at, one - octave * Math.log2(speed)];
}

describe.concurrent('speed curves', () => {
  it('a ready-made shape: the clip gets longer, everything behind it follows, it is saved and comes back', async ({ expect }) => {
    const t = await onClip('c1'), { page } = t, before = await t.state();
    await t.side.getByRole('radio', { name: 'Slow in the middle' }).click();
    const after = await t.state(), was = clipOf(before.p, 'c1'), now = clipOf(after.p, 'c1'), longer = itemLength(now) - itemLength(was);
    expect(after.steps).toBe(before.steps + 1);
    expect(after.label).toBe('Speed curve: slow in the middle');
    expect(points(now)).toEqual([[0, 1], [0.25, 1], [0.42, 0.3], [0.58, 0.3], [0.75, 1], [1, 1]]);
    // Two evenly changing stretches of 17 % take 2 / (1 + 0.3) times as long, the 16 % between them 1 / 0.3 times.
    expect(itemLength(now) / (now.out - now.in)).toBeCloseTo(0.5 + 0.34 * 2 / 1.3 + 0.16 / 0.3, 6);
    expect(Math.abs(longer * 30 - Math.round(longer * 30))).toBeLessThan(1e-6);
    for (const c of before.p.clips.slice(1)) expect(clipOf(after.p, c.id).start - c.start).toBeCloseTo(longer, 6);
    await until(expect, () => page.locator('[data-item-id="c1"]').innerText()).toContain('0.3–1×');
    expect(await t.side.getByRole('radio', { name: 'Slow in the middle' }).isChecked()).toBe(true);

    await t.side.getByRole('switch', { name: 'Smooth slow motion' }).click();
    expect(await t.state()).toMatchObject({ label: 'Smooth slow motion', steps: before.steps + 2 });
    const saved = async () => clipOf((await s.bench.api.get(`/api/projects/${after.p.id}`)).body as Project, 'c1');
    await until(expect, async () => (await saved()).slowMotion).toBe('blend');
    expect(points(await saved())).toEqual(points(now));
    await page.reload();
    await ready(page);
    await t.select('c1');
    await t.tab('Motion');
    expect(await t.side.getByRole('switch', { name: 'Smooth slow motion' }).isChecked()).toBe(true);
    expect(await editor(t).getByRole('button', { name: /^Point / }).count()).toBe(6);
    expect(t.problems).toEqual([]);
  });

  it('points: added on the line, dragged, moved with the keyboard, typed, deleted; each is one step back', async ({ expect }) => {
    const t = await onClip('c1'), { page } = t, first = await t.state(), to = await drawing(t);
    await t.seek(0);
    const step = async (label: string, n: number, want: number[][]) => {
      const x = await t.state();
      expect(x).toMatchObject({ label, steps: first.steps + n, busy: false });
      expect(points(clipOf(x.p, 'c1'))).toEqual(want);
    };
    await page.mouse.move(...to(0.5, 1));
    await page.mouse.down();
    await page.mouse.move(...to(0.55, 0.7), { steps: 4 });
    await page.mouse.move(...to(0.6, 0.5), { steps: 4 });
    expect((await t.state()).busy).toBe(true);
    await page.mouse.up();
    const added = points(clipOf(await t.project(), 'c1'));
    expect(added[1][0]).toBeCloseTo(0.6, 1);
    expect(added[1][1]).toBeCloseTo(0.5, 1);
    await step('Add speed point', 1, added);
    expect(added).toHaveLength(3);

    // Escape while dragging: as if nothing had been done.
    const b = (await point(t, 2).boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x - 40, b.y - 30, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await step('Add speed point', 1, added);

    await point(t, 2).focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    const higher = points(clipOf(await t.project(), 'c1'));
    expect(higher[1][1]).toBeCloseTo(added[1][1] + 0.1, 2);
    await step('Change speed curve', 2, higher);
    const field = editor(t).getByRole('spinbutton', { name: 'Speed at this point' });
    await field.click();
    await page.keyboard.type('2.5');
    await page.keyboard.press('Enter');
    await step('Change speed curve', 3, [added[0], [added[1][0], 2.5], added[2]]);
    await point(t, 2).focus();
    await page.keyboard.press('Delete');
    await step('Delete speed point', 4, []);
    // The first and the last point stay.
    await point(t, 1).focus();
    await page.keyboard.press('Delete');
    expect(await editor(t).getByRole('button', { name: /^Point / }).count()).toBe(2);
    for (let i = 0; i < 4; i++) await t.store((x) => x.undo());
    const back = await t.state();
    expect(back.steps).toBe(first.steps);
    expect({ ...back.p, version: 0 }).toEqual({ ...first.p, version: 0 });
    expect(t.problems).toEqual([]);
  });

  it('a typed length keeps the curve, cutting keeps the motion', async ({ expect }) => {
    const t = await onClip('c1'), { page } = t;
    await t.side.getByRole('radio', { name: 'Into slow motion' }).click();
    const shape = points(clipOf(await t.project(), 'c1'));
    await t.side.getByLabel('Length at this speed').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('0:05');
    await page.keyboard.press('Enter');
    expect((await t.state()).label).toBe('Change speed to fit');
    const whole = clipOf(await t.project(), 'c1'), factor = points(whole)[0][1] / shape[0][1];
    expect(itemLength(whole)).toBeCloseTo(5, 6);
    points(whole).forEach(([at, v], i) => { expect(at).toBeCloseTo(shape[i][0], 2); expect(v / shape[i][1] / factor).toBeCloseTo(1, 1); });

    await t.seek(77);
    await page.locator('[data-item-id="c1"]').focus();
    await page.keyboard.press('s');
    const p = await t.project(), [left, right] = p.clips;
    expect((await t.state()).label).toBe('Split');
    expect(itemEnd(left)).toBeCloseTo(77 / 30, 6);
    expect(right.start).toBeCloseTo(77 / 30, 6);
    for (let f = 0; f < 150; f++) {
      const time = f / 30, c = f < 77 ? left : right;
      expect(sourceAt(c, time - c.start)).toBeCloseTo(sourceAt(whole, time), 5);
      expect(speedAt(c, time - c.start)).toBeCloseTo(speedAt(whole, time), 5);
    }
    expect(t.problems).toEqual([]);
  });
});

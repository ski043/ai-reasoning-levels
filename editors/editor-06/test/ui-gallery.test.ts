// Behaviour of the design system in a real browser, on the page /?gallery.
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
let server: ViteDevServer, browser: Browser, address = '';

beforeAll(async () => {
  server = await createServer({ configFile: `${root}vite.config.ts`, cacheDir: `${root}node_modules/.vite/ui-test`, logLevel: 'error', server: { port: 0, host: '127.0.0.1', watch: null, hmr: false } });
  await server.listen();
  const at = server.httpServer!.address();
  address = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}/?gallery`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  // The first visit bundles the packages.
  const first = await browser.newPage();
  await first.goto(address);
  await first.locator('[data-part="frames"]').waitFor();
  await first.close();
});
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function open(): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(address);
  await page.locator('[data-part="frames"]').waitFor();
  return page;
}
const test = (page: Page, name: string) => page.locator(`[data-test="${name}"]`);
const inner = async (l: Locator) => {
  await l.scrollIntoViewIfNeeded();
  return (await l.boundingBox())!;
};
const active = (page: Page) => page.evaluate(() => { const a = document.activeElement; return a?.getAttribute('aria-label') ?? a?.textContent ?? a?.tagName ?? ''; });
/** Patient enough for a computer that is busy with other tests. */
const until = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 8000 });
const insideWindow = async (expect: ExpectStatic, page: Page, l: Locator) => {
  const b = (await l.boundingBox())!, v = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.y).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(v.width);
  expect(b.y + b.height).toBeLessThanOrEqual(v.height);
};

describe.concurrent('design system', () => {
  it('slider: one drag is one undo step, Shift is fine, Escape goes back, double-click resets', async ({ expect }) => {
    const page = await open();
    const slider = test(page, 'slider').getByRole('slider'), log = test(page, 'log');
    const box = await inner(slider), y = box.y + box.height / 2;
    const x = (share: number) => box.x + 3 + (box.width - 6) * share;

    await page.mouse.click(x(0.4), y);
    expect(await log.textContent()).toBe('40 · 0 started · 0 changes · 0 ended');

    await page.mouse.move(x(0.4), y);
    await page.mouse.down();
    await page.mouse.move(x(0.6), y, { steps: 5 });
    expect(await slider.locator('output').textContent()).toBe('60');
    await page.mouse.up();
    expect(await log.textContent()).toMatch(/^60 · 1 started · \d+ changes · 1 ended$/);
    expect(await slider.getAttribute('aria-valuenow')).toBe('60');

    await page.mouse.down();
    await page.keyboard.down('Shift');
    await page.mouse.move(x(0.9), y, { steps: 4 });
    expect(await slider.getAttribute('aria-valuenow')).toBe('63');
    await page.keyboard.up('Shift');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await slider.getAttribute('aria-valuenow')).toBe('60');

    await slider.dblclick({ position: { x: 3 + (box.width - 6) * 0.6, y: 12 } });
    expect(await slider.getAttribute('aria-valuenow')).toBe('50');
    // The mouse did not take keyboard focus away from the editor.
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    expect(await slider.getAttribute('aria-valuenow')).toBe('61');
    await page.keyboard.press('Home');
    expect(await slider.getAttribute('aria-valuenow')).toBe('0');
    await page.context().close();
  });

  it('slider: sticks to the middle, and doubling has the same distance on a log curve', async ({ expect }) => {
    const page = await open();
    const zero = test(page, 'slider-zero').getByRole('slider');
    const b = await inner(zero);
    await page.mouse.click(b.x + b.width / 2 + 4, b.y + 12);
    expect(await zero.getAttribute('aria-valuenow')).toBe('0');
    await page.mouse.click(b.x + b.width - 3, b.y + 12);
    expect(await zero.getAttribute('aria-valuenow')).toBe('100');
    const log = test(page, 'slider-log').getByRole('slider');
    const l = await inner(log);
    const at = (v: number) => l.x + 3 + ((l.width - 6) * Math.log(v / 0.1)) / Math.log(160);
    await page.mouse.click(at(2), l.y + 12);
    expect(await log.getAttribute('aria-valuetext')).toBe('2.00×');
    await page.context().close();
  });

  it('number: typing, maths, dragging, arrow keys, Escape', async ({ expect }) => {
    const page = await open();
    const field = test(page, 'number').getByRole('spinbutton'), log = test(page, 'number-log');
    await field.click();
    await page.keyboard.type('100/3');
    await page.keyboard.press('Enter');
    expect(await field.inputValue()).toBe('33.3');
    expect(await log.textContent()).toContain('x 33.3 ');
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    await field.click();
    await page.keyboard.type('+10');
    await page.keyboard.press('Tab');
    expect(await field.inputValue()).toBe('43.3');

    await field.click();
    await page.keyboard.type('999');
    await page.keyboard.press('Escape');
    expect(await field.inputValue()).toBe('43.3');

    await field.click();
    await page.keyboard.type('12 bananas');
    expect(await field.getAttribute('aria-invalid')).toBe('true');
    await page.keyboard.press('Enter');
    expect(await field.inputValue()).toBe('43.3');

    await field.click();
    await page.keyboard.type('50 px');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Alt+ArrowUp');
    expect(await field.inputValue()).toBe('61.1');
    await page.keyboard.press('Enter');
    expect(await log.textContent()).toContain('x 61.1 ');

    const b = await inner(field);
    await page.mouse.move(b.x + 20, b.y + 10);
    await page.mouse.down();
    await page.mouse.move(b.x + 60, b.y + 10, { steps: 8 });
    await page.mouse.up();
    expect(await field.inputValue()).toBe('101.0');

    const opacity = test(page, 'opacity').getByRole('spinbutton');
    await opacity.click();
    await page.keyboard.type('250%');
    await page.keyboard.press('Enter');
    expect(await log.textContent()).toContain('opacity 1');
    expect(await opacity.inputValue()).toBe('100');
    await opacity.click();
    await page.keyboard.type('33');
    await page.keyboard.press('Enter');
    expect(await log.textContent()).toContain('opacity 0.33');
    await page.context().close();
  });

  it('inspector row: dragging the label, reset dot, folding away is remembered', async ({ expect }) => {
    const page = await open();
    const panel = test(page, 'inspector');
    const field = panel.getByRole('spinbutton', { name: 'Exposure' });
    const label = panel.getByText('Exposure', { exact: true });
    const b = await inner(label);
    await page.mouse.move(b.x + 10, b.y + 8);
    await page.mouse.down();
    await page.mouse.move(b.x + 40, b.y + 8, { steps: 6 });
    await page.mouse.up();
    expect(await field.inputValue()).toBe('+42');
    await panel.getByRole('button', { name: 'Reset Exposure' }).click();
    expect(await field.inputValue()).toBe('0');
    expect(await panel.getByRole('button', { name: 'Reset Exposure' }).count()).toBe(0);

    await panel.getByRole('button', { name: 'Shadow' }).first().click();
    expect(await panel.getByRole('slider', { name: 'Softness' }).count()).toBe(0);
    await page.reload();
    await panel.waitFor();
    expect(await panel.getByRole('slider', { name: 'Softness' }).count()).toBe(0);
    // Switching a part on opens it.
    await panel.getByRole('switch', { name: 'Glow' }).click();
    expect(await panel.getByRole('slider', { name: 'Amount' }).count()).toBe(1);
    await page.context().close();
  });

  it('colour: area, hex code, Escape belongs to the field first, recent colours', async ({ expect }) => {
    const page = await open();
    const trigger = test(page, 'color').getByRole('button').first();
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Text colour' });
    const area = panel.getByRole('slider', { name: 'Saturation and brightness' });
    const b = (await area.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width + 30, b.y - 30, { steps: 4 });
    await page.mouse.up();
    expect(await trigger.textContent()).toMatch(/^#ff4[34]00$/);
    const hex = panel.getByRole('textbox', { name: 'Hex code' });
    await hex.click();
    await page.keyboard.type('zzz');
    await page.keyboard.press('Escape');
    expect(await panel.isVisible()).toBe(true);
    expect(await hex.inputValue()).toMatch(/^#ff4[34]00$/);
    await hex.click();
    await page.keyboard.type('3af');
    await page.keyboard.press('Enter');
    expect(await trigger.textContent()).toBe('#33aaff');
    expect(await panel.getByRole('group', { name: 'Used last' }).getByRole('button', { name: '#33aaff' }).count()).toBe(1);
    await area.focus();
    await page.keyboard.press('Shift+ArrowDown');
    expect(await trigger.textContent()).toBe('#2e99e6');
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.context().close();
  });

  it('angle: turning the dial past a full round', async ({ expect }) => {
    const page = await open();
    const field = test(page, 'angle').getByRole('spinbutton');
    const b = await inner(test(page, 'angle').locator('[aria-hidden="true"]').first());
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    const at = (deg: number): [number, number] => [cx + 60 * Math.sin((deg * Math.PI) / 180), cy - 60 * Math.cos((deg * Math.PI) / 180)];
    await page.mouse.move(cx, cy - 8);
    await page.mouse.down();
    await page.mouse.move(...at(2));
    for (let d = 10; d <= 360; d += 10) await page.mouse.move(...at(d));
    await page.mouse.up();
    // Started at 30° and turned once, so it stops near 390° and not at 30°.
    expect(Math.abs(Number(await field.inputValue()) - 390)).toBeLessThanOrEqual(5);
    await page.context().close();
  });

  it('choices: select, search, segments with the keyboard', async ({ expect }) => {
    const page = await open();
    const select = test(page, 'select').getByRole('combobox');
    await select.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: '30 fps' }).waitFor();
    await page.keyboard.press('ArrowDown');
    await until(expect, () => active(page)).toBe('50 fps');
    await page.keyboard.press('Enter');
    await until(expect, () => select.textContent()).toContain('50 fps');
    await until(expect, () => active(page)).toBe('Frame rate');

    const font = test(page, 'font').getByRole('combobox');
    await font.click();
    await page.keyboard.type('type');
    await until(expect, () => page.getByRole('option').count()).toBe(1);
    await page.keyboard.press('Enter');
    expect(await font.textContent()).toBe('American Typewriter');
    await font.click();
    expect(await page.getByRole('option').first().textContent()).toBe('American Typewriter');
    await page.keyboard.press('Escape');

    const parts = test(page, 'segmented');
    await parts.getByRole('radio', { name: 'Fit' }).focus();
    await page.keyboard.press('ArrowRight');
    await until(expect, () => active(page)).toBe('Fill');
    await page.keyboard.press('Space');
    expect(await parts.getByRole('radio', { name: 'Fill' }).getAttribute('aria-checked')).toBe('true');
    // Pressing the chosen one again does not switch it off.
    await parts.getByRole('radio', { name: 'Fill' }).click();
    expect(await parts.getByRole('radio', { name: 'Fill' }).getAttribute('aria-checked')).toBe('true');
    await page.context().close();
  });

  it('menus: stay in the window, submenu by keyboard, focus goes back', async ({ expect }) => {
    const page = await open();
    const trigger = test(page, 'menu');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Split' }).waitFor();
    await page.keyboard.type('spe');
    await until(expect, () => active(page)).toBe('Speed');
    await page.keyboard.press('ArrowRight');
    await page.getByRole('menuitemradio', { name: 'Half' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('menu').first().waitFor({ state: 'hidden' });
    await until(expect, () => active(page)).toBe('Clip');

    // Opened with the mouse: focus returns to what was in use before.
    const slider = test(page, 'slider').getByRole('slider');
    await slider.focus();
    await trigger.click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await page.getByRole('menu').first().waitFor({ state: 'hidden' });
    await until(expect, () => active(page)).toBe('Volume');

    // The message about the copy lies in the corner that is needed now.
    const messages = page.getByRole('region', { name: 'Messages' });
    await messages.getByRole('button', { name: 'Close' }).click();
    await until(expect, () => messages.getByRole('listitem').count()).toBe(0);
    const point = test(page, 'point'), menu = page.getByRole('menu'), left = async () => (await menu.count()) === 1 ? (await menu.boundingBox())?.x : undefined;
    await page.evaluate((el) => { (el as HTMLElement).style.cssText = 'position:fixed;right:0;bottom:0;width:700px;height:200px;z-index:50'; }, await point.elementHandle());
    await page.mouse.click(1275, 715, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Split' }).waitFor();
    await page.waitForTimeout(150);
    await insideWindow(expect, page, menu);
    // A right-click somewhere else closes this menu and opens the one of that place, far to the left of the first.
    expect(await left()).toBeGreaterThan(900);
    await page.mouse.click(700, 600, { button: 'right' });
    await until(expect, async () => Math.abs(((await left()) ?? Infinity) - 700)).toBeLessThan(12);
    await insideWindow(expect, page, menu);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
    await page.context().close();
  });

  it('dialogs: first field has focus, Tab stays inside, focus goes back', async ({ expect }) => {
    const page = await open();
    const trigger = test(page, 'dialog');
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Export video' });
    await dialog.waitFor();
    await until(expect, () => active(page)).toBe('Name');
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
    }
    // A list inside the dialog opens above it, and Escape closes only the list.
    await dialog.getByRole('combobox').click();
    await page.getByRole('option', { name: '1280 × 720' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('option').first().waitFor({ state: 'hidden' });
    expect(await dialog.isVisible()).toBe(true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await until(expect, () => active(page)).toBe('Export');

    // Opened with the mouse the window itself has the focus, so nothing is framed. Enter still gives the safe answer.
    await test(page, 'confirm').click();
    const question = page.getByRole('alertdialog');
    await question.waitFor();
    await until(expect, () => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('alertdialog');
    expect(await page.locator('[role="alertdialog"] :focus-visible').count()).toBe(0);
    await page.keyboard.press('Enter');
    await until(expect, () => test(page, 'answer').textContent()).toBe('Kept');
    await question.waitFor({ state: 'hidden' });
    await test(page, 'confirm').focus();
    await page.keyboard.press('Enter');
    await question.waitFor();
    await until(expect, () => active(page)).toBe('Cancel');
    await insideWindow(expect, page, question);
    await question.getByRole('button', { name: 'Delete project' }).click();
    await until(expect, () => test(page, 'answer').textContent()).toBe('Deleted');
    await question.waitFor({ state: 'hidden' });
    await test(page, 'confirm').click();
    await question.waitFor();
    await page.keyboard.press('Escape');
    await until(expect, () => test(page, 'answer').textContent()).toBe('Kept');
    await page.context().close();
  });

  it('a window opened with the mouse shows no frame and no tooltip, and lies on top alone', async ({ expect }) => {
    const page = await open(), popover = page.getByRole('dialog', { name: 'Snapping' }), dialog = page.getByRole('dialog', { name: 'Export video' }), long = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await test(page, 'popover').click();
    await popover.waitFor();
    await test(page, 'long').click();
    await long.waitFor();
    await popover.waitFor({ state: 'hidden' });
    await page.waitForTimeout(700);
    expect(await page.locator('[role="dialog"] :focus-visible').count()).toBe(0);
    expect(await page.getByRole('tooltip').count()).toBe(0);
    // A key moves on into the window, and now it can be seen where the focus is.
    await page.keyboard.press('Tab');
    expect(await page.locator('[role="dialog"] :focus-visible').count()).toBe(1);
    await page.keyboard.press('Escape');
    await long.waitFor({ state: 'hidden' });
    // A field to type in is ready at once. Escape closes the window as long as nothing was typed.
    await test(page, 'dialog').click();
    await dialog.waitFor();
    await until(expect, () => active(page)).toBe('Name');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.context().close();
  });

  it('popover: focus with mouse and keyboard, one Escape is enough', async ({ expect }) => {
    const page = await open();
    const trigger = test(page, 'popover');
    const popover = page.getByRole('dialog', { name: 'Snapping' });
    await test(page, 'slider').getByRole('slider').focus();
    await trigger.click();
    await until(expect, () => active(page)).toBe('Snapping');
    // The tooltip of the close button is open as well.
    await page.keyboard.press('Tab');
    await page.getByRole('tooltip').waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');
    await popover.waitFor({ state: 'hidden' });
    await until(expect, () => active(page)).toBe('Volume');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await popover.waitFor();
    await until(expect, () => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('checkbox');
    await page.keyboard.press('Escape');
    await until(expect, () => active(page)).toBe('Snapping');
    await page.context().close();
  });

  it('messages: action, at most four, time stands still under the pointer', async ({ expect }) => {
    const page = await open();
    await page.clock.install();
    const list = page.locator('ol > li');
    await test(page, 'toast').click();
    await list.first().hover();
    await page.clock.runFor(20_000);
    expect(await list.count()).toBe(1);
    await page.mouse.move(300, 20);
    await page.clock.runFor(7_000);
    await until(expect, () => list.count()).toBe(0);
    for (let i = 0; i < 6; i++) await test(page, 'toast-error').click();
    await page.clock.runFor(1000);
    await until(expect, () => list.count()).toBe(4);
    await test(page, 'toast').click();
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await until(expect, () => page.getByText('Clip is back').first().isVisible()).toBe(true);
    await page.context().close();
  });

  it('position: typing a time', async ({ expect }) => {
    const page = await open();
    const part = test(page, 'timecode');
    const type = async (text: string) => {
      await part.getByRole('button').click();
      await page.keyboard.type(text);
      await page.keyboard.press('Enter');
      return (await part.getByRole('button').textContent())!;
    };
    expect(await type('1:23')).toBe('00:01:23:00');
    expect(await type('+10')).toBe('00:01:33:00');
    expect(await type('90f')).toBe('00:00:03:00');
    expect(await type('nonsense')).toBe('00:00:03:00');
    await page.context().close();
  });

  it('long lists: few elements, arrow keys, end of the list', async ({ expect }) => {
    const page = await open();
    const grid = test(page, 'grid');
    await grid.scrollIntoViewIfNeeded();
    const tiles = grid.locator('[data-roving]');
    expect(await tiles.count()).toBeLessThan(40);
    expect(await grid.locator('[data-roving][tabindex="0"]').count()).toBe(1);
    await grid.locator('[data-roving][tabindex="0"]').focus();
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toBe('Clip 2');
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('ArrowDown');
      // As long as a held key leaves between two presses: the next rows appear.
      await page.waitForTimeout(30);
    }
    expect(await active(page)).toBe('Clip 122');
    expect(await grid.locator('[data-roving][tabindex="0"]').count()).toBe(1);
    const scroller = grid.locator('> div');
    await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await until(expect, () => grid.getByRole('button', { name: 'Clip 5000' }).count()).toBe(1);
    // The tile with focus is still there, although it is far away.
    expect(await active(page)).toBe('Clip 122');
    await page.context().close();
  });

  it('panels: drag, keyboard, fold, reset, remembered', async ({ expect }) => {
    const page = await open();
    const panes = test(page, 'panes');
    const line = panes.getByRole('separator', { name: 'Width of the library' });
    const width = async () => Number(await line.getAttribute('aria-valuenow'));
    const drag = async (dx: number) => {
      const b = await inner(line);
      await page.mouse.move(b.x, b.y + 80);
      await page.mouse.down();
      await page.mouse.move(b.x + dx, b.y + 80, { steps: 6 });
      await page.mouse.up();
    };
    expect(await width()).toBe(180);
    await drag(60);
    expect(await width()).toBe(240);
    await drag(5000);
    expect(await width()).toBe(400);
    await page.reload();
    await line.waitFor();
    expect(await width()).toBe(400);
    await line.focus();
    await page.keyboard.press('ArrowLeft');
    expect(await width()).toBe(392);
    await page.keyboard.press('Enter');
    expect(await width()).toBe(0);
    await drag(200);
    expect(await width()).toBe(200);
    await drag(-190);
    expect(await width()).toBe(0);
    await line.dblclick();
    expect(await width()).toBe(180);
    const right = panes.getByRole('separator', { name: 'Width of the inspector' });
    const before = Number(await right.getAttribute('aria-valuenow'));
    await page.setViewportSize({ width: 1680, height: 720 });
    await until(expect, async () => Number(await right.getAttribute('aria-valuenow'))).toBeGreaterThan(before + 80);
    await page.context().close();
  });

  it('everything has a name', async ({ expect }) => {
    const page = await open();
    const nameless = await page.evaluate(() =>
      [...document.querySelectorAll('button, input, textarea, [role="slider"], [role="switch"], [role="combobox"], [role="separator"], [role="button"], [role="progressbar"]')]
        .filter((el) => {
          const label = el.getAttribute('aria-label') || el.textContent?.trim() || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent);
          return !label && !el.getAttribute('aria-hidden');
        })
        .map((el) => el.outerHTML.slice(0, 160)));
    expect(nameless).toEqual([]);
    await page.context().close();
  });
});

// Shared by the tests that work with the editor in a browser.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Browser, Page } from 'playwright-core'
import { open } from './browser.ts'
import { project, type Server, sleep } from './helper.ts'

export type P = Page & { errors: string[] }
const SHOTS = process.env.SHOTS
export const clip = (id: string, mediaId: string, start: number, a: number, e: number, o = {}) => ({ id, mediaId, start, in: a, out: e, volume: 1, fadeIn: 0, fadeOut: 0, ...o })
export const state = (page: Page) => page.evaluate(() => (window as any).kerf.state().project)
export const box = async (page: Page, sel: string) => { const r = await page.locator(sel).first().boundingBox(); assert.ok(r, `${sel} is not on the page`); return r }
export async function pull(page: Page, x: number, y: number, dx: number, dy: number, o: { steps?: number; hold?: () => Promise<void> } = {}) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await page.mouse.move(x + dx, y + dy, { steps: o.steps ?? 6 }); await o.hold?.(); await page.mouse.up() }
export const near = (a: number, c: number, tol: number, what: string) => assert.ok(Math.abs(a - c) <= tol, `${what}: ${a} is not close to ${c}`)
export const clean = async (page: P) => { assert.deepEqual(page.errors, []); await page.close() }
export const key = (page: Page, k: string) => page.keyboard.press(k)
export const seek = (page: Page, t: number) => page.evaluate((x) => (window as any).kerf.player.seek(x), t)
export const pps = async (page: Page, id: string) => { const r = await box(page, `.it[data-id="${id}"]`), p = await state(page), c = [...p.clips, ...p.audio, ...(p.overlays ?? [])].find((x: any) => x.id === id); return r.width / ((c.out - c.in) / (c.speed ?? 1)) }
export const until = (page: Page, f: (p: any, s: any) => boolean, timeout = 8000) => page.waitForFunction(`(${f.toString()})(window.kerf.state().project, window.kerf.state())`, null, { timeout })

/** Mean difference of two pictures and the largest difference of a small area, in 0..255. */
export function compare(a: string, c: string, W: number, H: number): [number, number] {
  const px = (f: string) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${W / 10}:${H / 10}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 2 ** 28 })
  const x = px(a), y = px(c)
  let sum = 0, max = 0
  for (let i = 0; i < x.length; i++) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > max) max = d }
  return [sum / x.length, max]
}

export function tools(s: Server, b: () => Browser) {
  const media: Record<string, Promise<string>> = {}
  const file = (n: string) => (media[n] ??= s.upload(n).then((r) => { assert.equal(r.status, 201, `${n}: ${JSON.stringify(r.body)}`); return r.body.id }))
  async function load(p: any): Promise<{ page: P; id: string }> {
    const r = await s.call('POST', '/api/projects', project(p)); assert.equal(r.status, 201, JSON.stringify(r.body))
    const page = await open(b(), `${s.base}/?project=${r.body.id}`)
    await page.waitForSelector('.tl-bar'); await page.waitForFunction(() => (window as any).kerf.state().ready)
    await sleep(150)
    return { page, id: r.body.id }
  }
  const saved = async (page: Page, id?: string) => { await page.waitForFunction(() => (window as any).kerf.state().save === 'saved', null, { timeout: 8000 }); return (await s.call('GET', `/api/projects/${id ?? (await state(page)).id}`)).body }
  const shot = async (page: Page, n: string) => { if (SHOTS) { await sleep(300); await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }) } }
  /** The picture of the preview and the one the server would export must be the same. */
  const alike = async (page: Page, times: number[], mean = 2.4, max = 48) => {
    const p = await saved(page), bad: string[] = []
    for (const t of times) {
      await page.evaluate(async (t) => {
        const pl = (window as any).kerf.player, end = performance.now() + 8000
        pl.seek(t, true)
        await new Promise((r) => setTimeout(r, 30))
        while ((!pl.settled || !pl.fontsReady()) && performance.now() < end) await new Promise((r) => setTimeout(r, 20))
      }, t)
      const a = path.join(s.dir, `${p.id}-${t}-a.png`), e = path.join(s.dir, `${p.id}-${t}-b.png`)
      fs.writeFileSync(a, Buffer.from(((await page.evaluate(() => (window as any).kerf.shot())) as string).split(',')[1], 'base64'))
      const r = await fetch(`${s.base}/api/projects/${p.id}/frame?t=${t}`); assert.equal(r.status, 200)
      fs.writeFileSync(e, Buffer.from(await r.arrayBuffer()))
      const [me, mx] = compare(a, e, p.width, p.height)
      if (me > mean || mx > max) { bad.push(`at ${t}s: mean ${me.toFixed(2)}, max ${mx}`); if (SHOTS) { fs.copyFileSync(a, path.join(SHOTS, `bad-${p.id.slice(0, 5)}-${t}-preview.png`)); fs.copyFileSync(e, path.join(SHOTS, `bad-${p.id.slice(0, 5)}-${t}-export.png`)) } }
    }
    assert.deepEqual(bad, [], 'preview and export differ')
  }
  return { load, file, saved, shot, alike }
}

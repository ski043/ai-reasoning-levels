import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'

function findBrowser(): string | undefined {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH
  const dirs = [path.join(os.homedir(), 'Library/Caches/ms-playwright'), path.join(os.homedir(), '.cache/ms-playwright')]
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue
    const all = fs.readdirSync(d).filter((x) => /^chromium-\d+$/.test(x)).sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
    for (const x of all) for (const sub of ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux/chrome', 'chrome-linux64/chrome']) { const f = path.join(d, x, sub); if (fs.existsSync(f)) return f }
  }
  for (const f of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']) if (fs.existsSync(f)) return f
  return undefined
}
export const launch = (): Promise<Browser> => chromium.launch({ executablePath: findBrowser(), headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-gpu', '--mute-audio'] })

export async function open(b: Browser, url: string, size = { width: 1440, height: 900 }, before = ''): Promise<Page & { errors: string[] }> {
  const page = await b.newPage({ viewport: size, acceptDownloads: true }) as Page & { errors: string[] }
  page.errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => page.errors.push(String(e.stack ?? e)))
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()) })
  if (before) await page.addInitScript(before)
  await page.goto(url)
  return page
}

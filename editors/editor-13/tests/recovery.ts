import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { blank, type Project } from '../src/shared/model'
import { TestServer, work } from './fixture'

const folder = join(work, 'recovery')
mkdirSync(folder, { recursive: true })
process.env.TMPDIR = folder
const server = await new TestServer().start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const context = await browser.newContext({ viewport: { width: 1330, height: 810 } })
const errors: string[] = []
context.on('page', p => p.on('pageerror', e => errors.push(e.message)))
context.setDefaultTimeout(60000)
async function rename(p: Page, name: string) {
  await p.locator('.project-name').click()
  const field = p.locator('header').getByLabel('Project name', { exact: true })
  await field.fill(name)
  await field.press('Enter')
}
const view = (page: Page, name: string) =>
  page.waitForFunction(value => document.querySelector('.project-name')?.textContent === value, name)
const status = (page: Page, name: string) =>
  page.waitForFunction(value => document.querySelector('.save-status')?.textContent === value, name)
async function draft(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const r = indexedDB.open('cutroom-recovery')
        r.onerror = () => reject(r.error)
        r.onsuccess = () => {
          const t = r.result.transaction('drafts')
          const records = t.objectStore('drafts').getAll()
          t.oncomplete = () => {
            resolve(records.result.map(s => JSON.parse(s).p.name))
            r.result.close()
          }
        }
      }),
  )
}
try {
  const p = await server.call<Project>('projects', 'POST', blank('Original'), 201)
  const url = server.base + '/?project=' + p.id
  const route = '**/api/projects/' + p.id
  const latest = () => server.call<Project>('projects/' + p.id)
  // Simulate both localStorage and sessionStorage being full in all tabs.
  await context.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Quota exhausted', 'QuotaExceededError')
    }
  })
  const first = await context.newPage()
  await first.route(route, r =>
    r.request().method() === 'PUT' ? r.abort('connectionfailed') : r.continue(),
  )
  await first.goto(url)
  await view(first, 'Original')
  await rename(first, 'Kept locally')
  await status(first, 'Offline')
  assert.equal((await latest()).name, 'Original')
  assert.deepEqual(await draft(first), ['Kept locally'])
  await first.close()
  const second = await context.newPage()
  await second.goto(url)
  await view(second, 'Kept locally')
  await status(second, 'Saved')
  assert.equal((await latest()).name, 'Kept locally')
  assert.deepEqual(await draft(second), [])
  console.log('✓ Restored an offline draft in a new tab after both Web Storage areas filled up')

  await second.route(route, r =>
    r.request().method() === 'PUT' ? r.abort('connectionfailed') : r.continue(),
  )
  await rename(second, 'Unsynced')
  await status(second, 'Offline')
  const prior = await latest()
  const remote = await server.call<Project>('projects/' + prior.id, 'PUT', { ...prior, name: 'Remote' })
  assert.deepEqual(await draft(second), ['Unsynced'])
  await second.close()
  const third = await context.newPage()
  await third.goto(url)
  await view(third, 'Unsynced (recovered)')
  await status(third, 'Saved')
  assert.deepEqual(await latest(), remote)
  const id = new URL(third.url()).searchParams.get('project')
  assert.notEqual(id, p.id)
  assert.equal((await server.call<Project>('projects/' + id)).name, 'Unsynced (recovered)')
  assert.deepEqual(await draft(third), [])
  console.log('✓ Kept both edits after recovering a conflicting IndexedDB draft')
  await third.goto(url)
  await view(third, 'Remote')
  await third.getByRole('button', { name: 'Edit history' }).click()
  await third.getByRole('button', { name: 'Saved versions' }).click()
  const older = third.getByRole('button', { name: 'Open version 2 as copy' })
  await older.waitFor()
  await third.screenshot({ path: join(folder, 'versions.png'), animations: 'disabled' })
  await older.click()
  await view(third, 'Kept locally (v2)')
  assert.deepEqual(await latest(), remote)
  const copy = new URL(third.url()).searchParams.get('project')
  assert.ok(copy !== p.id && copy !== id)
  assert.equal((await server.call<Project>('projects/' + copy)).version, 1)
  console.log('✓ Opened a previously saved version as an independent project')
  await third.goto(url)
  await view(third, 'Remote')
  await third.route(route, r =>
    r.request().method() === 'PUT' ? r.abort('connectionfailed') : r.continue(),
  )
  await rename(third, 'Last offline edit')
  await status(third, 'Offline')
  assert.deepEqual(await draft(third), ['Last offline edit'])
  await server.call('projects/' + p.id, 'DELETE', undefined, 204)
  await third.close()
  const fourth = await context.newPage()
  await fourth.goto(url)
  await fourth.locator('.project-name').waitFor()
  assert.equal(await fourth.locator('.project-name').innerText(), 'Last offline edit (recovered)')
  await status(fourth, 'Saved')
  const recovered = new URL(fourth.url()).searchParams.get('project')
  assert.ok(recovered && recovered !== p.id && recovered !== copy && recovered !== id)
  assert.equal((await server.call<Project>('projects/' + recovered)).version, 1)
  await server.call('projects/' + p.id, 'GET', undefined, 404)
  assert.deepEqual(await draft(fourth), [])
  assert.deepEqual(errors, [])
  console.log('✓ Recovered an offline edit in a separate copy after another client deleted its project')
} finally {
  await browser.close()
  await server.close()
}

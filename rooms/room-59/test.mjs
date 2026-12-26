import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
const dir = await mkdtemp('./test-stays-')
const port = String(18000 + Math.floor(Math.random() * 20000))
let server
async function start() {
  server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start'],
    {
      env: { ...process.env, PORT: port, DATA_DIR: dir, HOLD_SECONDS: '2' },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (s) => {
      if (s.toString().includes('Ready')) resolve()
    })
    server.on('exit', () => reject(Error('Server failed')))
  })
}
async function stop() {
  if (server.exitCode === null && !server.signalCode)
    await new Promise((resolve) => {
      server.on('exit', resolve)
      server.kill()
    })
}
const date = (n) =>
  new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10)
const dates = (a, b) => ({ checkIn: date(a), checkOut: date(b) })
async function api(method, path = '', body, status = 200) {
  const res = await fetch('http://localhost:' + port + '/api/' + path, {
    method,
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (status) assert.equal(res.status, status, JSON.stringify(data))
  if (res.status >= 400) assert.ok(data.error)
  return data
}
const get = (id) => api('GET', 'bookings/' + id)
const add = (a, b, opts = {}, status = 201) =>
  api(
    'POST',
    'bookings',
    { guestName: ' Guest ', ...dates(a, b), ...opts },
    status,
  )
const cancel = (id) => api('DELETE', 'bookings/' + id)
const move = (id, a, b, status) =>
  api('PATCH', 'bookings/' + id, dates(a, b), status)
try {
  await start()
  const { pricePerNight } = await api('GET', 'room')
  for (const bad of [
    { guestName: ' ' },
    { checkIn: '2032-02-30' },
    { hold: 1 },
    { waitlist: true, hold: true },
    dates(-1, 1),
    dates(1, 32),
    dates(2, 2),
  ])
    await add(0, 1, bad, 400)
  const race = await Promise.all(
    Array.from({ length: 50 }, () => add(9, 11, { totalPrice: 1 }, 0)),
  )
  const [win] = race.filter((s) => s.id)
  assert.equal(race.filter((s) => s.error).length, 49)
  assert.equal(win.totalPrice, pricePerNight * 2)
  const next = await add(11, 12)
  const waiter = await add(9, 10, { waitlist: true })
  await move(win.id, 10, 12, 409)
  assert.deepEqual(await get(win.id), win)
  await move(win.id, 10, 11)
  assert.equal((await get(waiter.id)).status, 'confirmed')
  assert.equal((await cancel(next.id)).refundAmount, pricePerNight)
  for (const i of [0, 1, 2, 6, 7]) {
    const s = await add(i, i + 1)
    const result = await cancel(s.id)
    assert.equal(
      result.refundAmount,
      i >= 7 ? pricePerNight : i >= 2 ? Math.floor(pricePerNight / 2) : 0,
    )
    assert.deepEqual(await cancel(s.id), result)
  }
  const one = await add(15, 16, { hold: true })
  await delay(150)
  await add(16, 17, { hold: true })
  const wide = await add(15, 17, { waitlist: true })
  const early = await add(15, 16, { waitlist: true })
  const later = await add(15, 16, { waitlist: true })
  await stop()
  await delay(2200)
  await start()
  assert.equal((await get(one.id)).status, 'expired')
  assert.equal((await get(wide.id)).status, 'waiting')
  assert.equal((await get(early.id)).status, 'confirmed')
  assert.equal((await get(later.id)).status, 'waiting')
  await cancel(early.id)
  assert.equal((await get(wide.id)).status, 'confirmed')
  const availability = await api(
    'GET',
    'availability?from=' + date(15) + '&to=' + date(18),
  )
  assert.deepEqual(
    availability.nights.map((d) => d.available),
    [false, false, true],
  )
  console.log('Booking tests passed')
} finally {
  await stop()
  await rm(dir, { recursive: true, force: true })
}

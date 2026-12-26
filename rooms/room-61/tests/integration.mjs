// Run after npm run build. Use private, empty databases in this workspace.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import assert from "node:assert/strict"

mkdirSync(".testing", { recursive: true })
const root = mkdtempSync(resolve(".testing", "integration-"))
const active = new Set()
async function start(folder, seconds) {
  const listener = createServer().listen(0, "127.0.0.1")
  await once(listener, "listening")
  const port = listener.address().port
  listener.close()
  await once(listener, "close")
  const env = {
    ...process.env,
    PORT: String(port),
    DATA_DIR: resolve(root, folder),
    HOLD_SECONDS: String(seconds),
  }
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1"],
    { env, stdio: "inherit" },
  )
  active.add(server)
  const base = "http://127.0.0.1:" + port
  for (let i = 0; i < 180; i++) {
    if (server.exitCode !== null) throw Error("Server exited during startup")
    if (
      await fetch(base + "/api/room")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return { server, base }
    await sleep(80)
  }
  throw Error("Production server did not start")
}
async function stop(server) {
  if (server.exitCode === null && !server.signalCode) {
    const ended = once(server, "exit")
    server.kill("SIGKILL")
    await ended
  }
  active.delete(server)
}
try {
  const test = await start("desk", 3)
  const results = spawn(process.execPath, ["tests/desk.mjs"], {
    env: { ...process.env, TEST_URL: test.base },
    stdio: "inherit",
  })
  assert.equal((await once(results, "exit"))[0], 0)
  await stop(test.server)
  const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
  const create = (host, a, b, opts = {}) =>
    fetch(host + "/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ guestName: "Traveler", checkIn: date(a), checkOut: date(b), ...opts }),
    })
  const before = await start("recovery", 2)
  const first = await (await create(before.base, 12, 13, { hold: true })).json()
  await sleep(133)
  const second = await (await create(before.base, 13, 14, { hold: true })).json()
  await create(before.base, 12, 14, { waitlist: true })
  await create(before.base, 12, 13, { waitlist: true })
  await create(before.base, 13, 14, { waitlist: true })
  const booked = await (await create(before.base, 27, 29)).json()
  await stop(before.server)
  await sleep(Math.max(0, Date.parse(second.holdExpiresAt) - Date.now() + 100))
  const after = await start("recovery", 600)
  const records = async () => (await (await fetch(after.base + "/api/bookings")).json()).bookings
  const rows = await records()
  assert.equal(rows[0].id, first.id)
  assert.equal(rows[1].id, second.id)
  assert.deepEqual(
    rows.map((r) => r.status),
    ["expired", "expired", "waiting", "confirmed", "confirmed", "confirmed"],
  )
  assert.deepEqual(rows[5], booked)
  const held = await (await create(after.base, 16, 21, { hold: true })).json()
  await stop(after.server)
  const fresh = await start("recovery", 4)
  const copy = await (await fetch(fresh.base + "/api/bookings/" + held.id)).json()
  assert.deepEqual(copy, held)
  console.log("Crash recovery and persisted hold deadlines passed.")
  const other = await start("recovery", 5)
  const replies = await Promise.all(
    Array.from({ length: 100 }, (_, i) => create(i % 2 ? fresh.base : other.base, 77, 78)),
  )
  assert.equal(replies.filter((r) => r.status === 201).length, 1)
  assert.equal(replies.filter((r) => r.status === 409).length, 99)
  console.log("Two-server contention test passed.")
  if (process.env.TEST_BROWSER === "1") {
    const ui = await start("browser", 600)
    const child = spawn(process.execPath, ["tests/browser.mjs"], {
      env: { ...process.env, TEST_URL: ui.base },
      stdio: "inherit",
    })
    assert.equal((await once(child, "exit"))[0], 0)
  }
} finally {
  await Promise.all([...active].map(stop))
  rmSync(root, { recursive: true, force: true })
}

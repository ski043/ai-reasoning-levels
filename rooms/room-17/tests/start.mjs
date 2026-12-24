// Build first, then run npm test. Only this process's scratch database is used.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";

const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
probe.close();
await once(probe, "close");
const dir = await mkdtemp(join(process.cwd(), ".test-data-"));
const url = "http://127.0.0.1:" + port;
let server;
async function start() {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1"], {
    env: { ...process.env, PORT: String(port), DATA_DIR: join(dir, "stays"), HOLD_SECONDS: "2" },
    stdio: "inherit",
  });
  for (let tries = 0; tries < 100 && server.exitCode === null; tries++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await pause(100);
  }
  throw Error("The production server did not start.");
}
async function stop() {
  if (server && server.exitCode === null && server.signalCode === null) {
    const closed = once(server, "exit");
    server.kill("SIGTERM");
    await closed;
  }
}
try {
  await start();
  process.env.BASE = url;
  process.env.TEST_EMPTY_DB = "yes";
  await import("./api.mjs");
  const bookings = url + "/api/bookings";
  const date = (i) => new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
  const create = async (a, b, options) => {
    const response = await fetch(bookings, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ guestName: "Restart test", checkIn: date(a), checkOut: date(b), ...options }),
    });
    assert.equal(response.status, 201);
    return response.json();
  };
  const list = async () => (await (await fetch(bookings)).json()).bookings;
  const previous = await list();
  await create(40, 41, { hold: true });
  await pause(160);
  const later = await create(41, 42, { hold: true });
  await create(40, 42, { waitlist: true });
  await create(40, 41, { waitlist: true });
  await create(41, 42, { waitlist: true });
  await stop();
  await pause(Math.max(0, Date.parse(later.holdExpiresAt) - Date.now() + 80));
  await start();
  const restored = await list();
  assert.deepEqual(restored.slice(0, -5), previous);
  assert.deepEqual(
    restored.slice(-5).map((b) => b.status),
    ["expired", "expired", "waiting", "confirmed", "confirmed"],
  );
  console.log("Restart and offline expiration tests passed");
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}

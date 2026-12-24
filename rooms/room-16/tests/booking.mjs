import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";

const socket = createServer().listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
socket.close();
const folder = mkdtempSync("./.booking-test-");
const base = "http://127.0.0.1:" + port + "/api/";
let server;
async function start() {
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start"],
    {
      env: {
        ...process.env,
        PORT: String(port),
        DATA_DIR: folder,
        HOLD_SECONDS: "2",
      },
      stdio: "inherit",
    },
  );
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + "room")).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("Could not start suite");
}
async function stop() {
  if (server?.exitCode === null && !server.signalCode) {
    server.kill();
    await once(server, "exit");
  }
}
const date = (n) =>
  new Date(Date.now() + 86400000 * n).toISOString().slice(0, 10);
const nights = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
async function call(path = "", method = "GET", body, status = 200) {
  const r = await fetch(base + "bookings" + path, {
    method,
    body: body && JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, status, JSON.stringify(data));
  if (status >= 400) assert.ok(data.error);
  return data;
}
const book = (a, b, extra = {}, status = 201) =>
  call("", "POST", { guestName: " Ada ", ...nights(a, b), ...extra }, status);
const cancel = (b) => call("/" + b.id, "DELETE");
const get = (b) => call("/" + b.id);
try {
  await start();
  assert.deepEqual(await call(), { bookings: [] });
  const price = (await (await fetch(base + "room")).json()).pricePerNight;
  for (const extra of [
    { hold: true, waitlist: true },
    { guestName: "  " },
    { hold: 1 },
    { waitlist: "false" },
    { checkIn: "2028-02-30" },
  ])
    await book(1, 3, extra, 400);
  await book(-1, 1, {}, 400);
  await book(2, 2, {}, 400);
  await book(0, 31, {}, 400);
  await call("/missing", "GET", undefined, 404);
  const requests = await Promise.all(
    Array.from({ length: 40 }, () =>
      fetch(base + "bookings", {
        method: "POST",
        body: JSON.stringify({
          guestName: "A",
          ...nights(7, 9),
          totalPrice: 1,
        }),
      }),
    ),
  );
  assert.equal(requests.filter((r) => r.status === 201).length, 1);
  assert.equal(requests.filter((r) => r.status === 409).length, 39);
  const winner = await requests.find((r) => r.status === 201).json();
  assert.equal(winner.totalPrice, price * 2);
  const next = await book(9, 10);
  await call("/" + winner.id, "PATCH", nights(8, 11), 409);
  assert.deepEqual(await get(winner), winner);
  const first = await book(7, 8, { waitlist: true });
  const second = await book(7, 8, { waitlist: true });
  await call("/" + winner.id, "PATCH", nights(8, 9));
  assert.equal((await get(first)).status, "confirmed");
  assert.equal((await get(second)).status, "waiting");
  assert.equal((await cancel(first)).refundAmount, price);
  assert.equal((await get(second)).status, "confirmed");
  assert.deepEqual(await cancel(next), await cancel(next));
  for (const n of [0, 1, 2, 6])
    assert.equal(
      (await cancel(await book(n, n + 1))).refundAmount,
      n < 2 ? 0 : Math.floor(price / 2),
    );
  const hold = await book(11, 12, { hold: true });
  const confirm = () => call("/" + hold.id + "/confirm", "POST");
  assert.deepEqual(await confirm(), await confirm());
  const early = await book(15, 16, { hold: true });
  await delay(130);
  const late = await book(16, 17, { hold: true });
  const broad = await book(15, 17, { waitlist: true });
  const narrow = await book(15, 16, { waitlist: true });
  await stop();
  await delay(Math.max(0, Date.parse(late.holdExpiresAt) - Date.now() + 30));
  await start();
  await book(15, 16, {}, 409);
  assert.equal((await get(early)).status, "expired");
  assert.equal((await get(late)).status, "expired");
  assert.equal((await get(broad)).status, "waiting");
  assert.equal((await get(narrow)).status, "confirmed");
  await call("/" + late.id + "/confirm", "POST", undefined, 409);
  const available = await (
    await fetch(base + "availability?from=" + date(15) + "&to=" + date(17))
  ).json();
  assert.deepEqual(available.nights, [
    { date: date(15), available: false },
    { date: date(16), available: true },
  ]);
  console.log("Booking checks passed");
} finally {
  await stop();
  rmSync(folder, { recursive: true, force: true });
}

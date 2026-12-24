import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
const dir = mkdtempSync(join(process.cwd(), ".test-data-"));
process.env.DATA_DIR = dir;
process.env.HOLD_SECONDS = "2";
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const load = (version) => import("./app/api/[...path]/route.ts?v=" + version);
let routes = await load(1);
const date = (i) =>
  new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
const dates = (a, b) => ({ checkIn: date(a), checkOut: date(b) });
async function req(path = "", method = "GET", data, status = 200) {
  const r = await routes[method](
    new Request("http://localhost/api/bookings" + path, {
      method,
      body: JSON.stringify(data),
    }),
  );
  const j = await r.json();
  if (status) assert.equal(r.status, status, JSON.stringify(j));
  if (r.status >= 400) assert.ok(j.error);
  return j;
}
const book = (a, b, extra = {}, status = 201) =>
  req("", "POST", { guestName: " Ada ", ...dates(a, b), ...extra }, status);
const cancel = (s) => req("/" + s.id, "DELETE");
const read = (s) => req("/" + s.id);
await book(1, 2, { guestName: "  " }, 400);
await book(1, 2, { checkIn: "2030-02-30" }, 400);
await book(1, 32, {}, 400);
await book(1, 2, { hold: true, waitlist: true }, 400);
const all = await Promise.all(
  Array.from({ length: 40 }, () => book(20, 24, { totalPrice: 0 }, 0)),
);
const winners = all.filter((x) => x.id);
assert.equal(winners.length, 1);
const s = winners[0];
assert.equal(s.totalPrice, 168000);
const next = await book(24, 26);
const waiting = await book(20, 21, { waitlist: true });
await req("/" + s.id, "PATCH", dates(21, 25), 409);
await req("/" + s.id, "PATCH", dates(21, 24));
assert.equal((await read(waiting)).status, "confirmed");
assert.equal((await cancel(s)).refundAmount, 126000);
assert.deepEqual(await cancel(s), await read(s));
assert.equal((await cancel(await book(3, 5))).refundAmount, 42000);
assert.equal((await cancel(await book(0, 1))).refundAmount, 0);
const h = await book(30, 31, { hold: true });
const confirm = () => req("/" + h.id + "/confirm", "POST");
assert.equal((await confirm()).status, "confirmed");
assert.deepEqual(await confirm(), await read(h));
const one = await book(40, 41, { hold: true });
await new Promise((r) => setTimeout(r, 200));
const two = await book(41, 42, { hold: true });
const first = await book(40, 42, { waitlist: true });
const second = await book(40, 41, { waitlist: true });
await new Promise((r) => setTimeout(r, 2200));
routes = await load(2);
assert.equal((await read(second)).status, "confirmed");
assert.equal((await read(first)).status, "waiting");
assert.equal((await read(two)).status, "expired");
await req("/" + one.id + "/confirm", "POST", undefined, 409);
await cancel(second);
assert.equal((await read(first)).status, "confirmed");
console.log("API passed");

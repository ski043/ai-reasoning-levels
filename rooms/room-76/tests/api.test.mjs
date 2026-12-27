// Tests for the booking API (SPEC.md).
//
//   npm run build && node --test tests/
//       starts the built app itself (`next start`) with temporary data folders.
//
//   BASE_URL=http://127.0.0.1:3000 node --test tests/
//       runs the black-box part against a server that is already running. Tests that
//       need to restart it, change its environment or look into its data are skipped.
//       Bookings made there are cancelled again, but stay listed as "cancelled".
//
//   APP_DIR=/path/to/built/app   where to find the build when not the project root.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_DIR = path.resolve(process.env.APP_DIR || ROOT);
const EXTERNAL = process.env.BASE_URL?.replace(/\/+$/, '') || null;
const OWN = { skip: EXTERNAL ? 'needs a server this script starts itself (unset BASE_URL)' : false };
const PRICE = 36500;
const DAY = 86_400_000;

// ------------------------------------------------------------------ dates

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Today (UTC) plus `offset` days. */
const day = (offset = 0) => iso(Date.now() + offset * DAY);
const addDays = (date, n) => iso(Date.parse(`${date}T00:00:00Z`) + n * DAY);
const nightsBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const nightsOf = (b) => Array.from({ length: nightsBetween(b.checkIn, b.checkOut) }, (_, i) => addDays(b.checkIn, i));

// Every test gets its own stretch of the far future, so tests never collide with each
// other (nor, with luck, with whatever an external server already holds).
let nextBlock = 2000 + Math.floor(Math.random() * 20000) * 7;
function block(length = 40) {
  const start = day(nextBlock);
  nextBlock += length + 10;
  return (n) => addDays(start, n);
}

/** Tests that compare against "today" should not straddle UTC midnight. */
async function awayFromMidnight(marginMs = 20_000) {
  const left = DAY - (Date.now() % DAY);
  if (left < marginMs) await sleep(left + 500);
}

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (list) => list[next.int(list.length)];
  return next;
}

// ------------------------------------------------------------------ server

const running = new Set();
process.on('exit', () => running.forEach((child) => child.kill('SIGKILL')));

let scratch = null;
function dataDir(label) {
  if (!scratch) {
    const parent = path.join(ROOT, '.test-tmp');
    mkdirSync(parent, { recursive: true });
    scratch = mkdtempSync(path.join(parent, 'run-'));
  }
  // Deliberately nested and missing: the app has to create it.
  return path.join(mkdtempSync(path.join(scratch, `${label}-`)), 'not-yet', 'data');
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function startServer(dir, env = {}) {
  const next = path.join(APP_DIR, 'node_modules', 'next', 'dist', 'bin', 'next');
  assert.ok(existsSync(path.join(APP_DIR, '.next', 'BUILD_ID')), `No build in ${APP_DIR}. Run "npm run build" first.`);
  const port = await freePort();
  const childEnv = { ...process.env, NEXT_TELEMETRY_DISABLED: '1', PORT: String(port), DATA_DIR: dir };
  delete childEnv.HOLD_SECONDS;
  delete childEnv.NODE_ENV;
  delete childEnv.NODE_TEST_CONTEXT;
  Object.assign(childEnv, env);

  const child = spawn(process.execPath, [next, 'start'], { cwd: APP_DIR, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(child);
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const exited = new Promise((resolve) => child.once('exit', resolve));
  exited.then(() => running.delete(child));

  const base = `http://127.0.0.1:${port}`;
  const stop = async (signal = 'SIGTERM') => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill(signal);
      const forced = setTimeout(() => child.kill('SIGKILL'), 10_000);
      await exited;
      clearTimeout(forced);
    }
    await assert.rejects(fetch(`${base}/api/room`), `the server on ${base} should be gone`);
  };

  for (const deadline = Date.now() + 60_000; ; ) {
    assert.ok(child.exitCode === null, `server exited during start:\n${log}`);
    assert.ok(Date.now() < deadline, `server did not answer in time:\n${log}`);
    try {
      // /api/nothing does not touch the database, so starting is free of side effects.
      if ((await fetch(`${base}/api/nothing`)).status === 404) break;
    } catch {
      await sleep(50);
    }
  }
  return { base, stop, log: () => log };
}

/** Run `body` against its own server, always stopping it (or its successor) afterwards. */
async function withServer(label, env, body) {
  const dir = dataDir(label);
  let server = await startServer(dir, env);
  const ctl = {
    dir,
    get base() {
      return server.base;
    },
    log: () => server.log(),
    stop: (signal) => server.stop(signal),
    start: async (newEnv = env) => (server = await startServer(dir, newEnv)),
    restart: async (newEnv = env, signal) => {
      await server.stop(signal);
      server = await startServer(dir, newEnv);
    },
  };
  try {
    await body(ctl);
  } finally {
    await server.stop();
  }
}

// ------------------------------------------------------------------ client

/** One request. Checks what every API response must satisfy. */
async function api(base, method, url, body) {
  const init = { method, redirect: 'follow' };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    init.headers = { 'content-type': 'application/json' };
  }
  const res = await fetch(base + url, init);
  const text = await res.text();
  const where = `${method} ${url} -> ${res.status} ${text.slice(0, 200)}`;
  assert.equal(res.headers.get('cache-control'), 'no-store', where);
  let data = null;
  if (method !== 'HEAD' && res.status !== 204) {
    assert.match(res.headers.get('content-type') ?? '', /^application\/json/, where);
    data = JSON.parse(text);
  }
  if ([400, 404, 405, 409].includes(res.status) && method !== 'HEAD') {
    assert.deepEqual(Object.keys(data), ['error'], where);
    assert.ok(typeof data.error === 'string' && data.error.length > 0, where);
    assert.doesNotMatch(data.error, /\bat\b .*\.(js|ts):\d+/, where);
  }
  return { status: res.status, headers: res.headers, body: data, where };
}

function assertBooking(b) {
  assert.deepEqual(Object.keys(b).sort(), [
    'checkIn', 'checkOut', 'guestName', 'holdExpiresAt', 'id', 'refundAmount', 'status', 'totalPrice',
  ]);
  assert.ok(typeof b.id === 'string' && b.id.length > 0);
  assert.ok(['held', 'confirmed', 'waiting', 'cancelled', 'expired'].includes(b.status), b.status);
  assert.equal(b.totalPrice, nightsBetween(b.checkIn, b.checkOut) * PRICE);
  assert.ok(Number.isInteger(b.refundAmount));
  if (b.status === 'held') assert.match(b.holdExpiresAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  else assert.equal(b.holdExpiresAt, null);
  if (b.status !== 'cancelled') assert.equal(b.refundAmount, 0);
}

/** Booking helpers bound to a server, remembering what they made. */
function client(base, t) {
  const made = [];
  const c = {
    made,
    get: (url) => api(base(), 'GET', url),
    post: async (body) => {
      const res = await api(base(), 'POST', '/api/bookings', body);
      if (res.status === 201) {
        assertBooking(res.body);
        made.push(res.body.id);
      }
      return res;
    },
    /** A booking that must succeed; returns it. */
    book: async (checkIn, checkOut, extra = {}) => {
      const res = await c.post({ guestName: 'Ada Lovelace', checkIn, checkOut, ...extra });
      assert.equal(res.status, 201, res.where);
      return res.body;
    },
    read: async (id) => {
      const res = await api(base(), 'GET', `/api/bookings/${typeof id === 'string' ? id : id.id}`);
      assert.equal(res.status, 200, res.where);
      assertBooking(res.body);
      return res.body;
    },
    status: async (b) => (await c.read(b)).status,
    confirm: (b) => api(base(), 'POST', `/api/bookings/${b.id}/confirm`),
    move: (b, checkIn, checkOut) => api(base(), 'PATCH', `/api/bookings/${b.id}`, { checkIn, checkOut }),
    cancel: async (b) => {
      const res = await api(base(), 'DELETE', `/api/bookings/${b.id}`);
      if (res.status === 200) assertBooking(res.body);
      return res;
    },
    list: async () => {
      const res = await api(base(), 'GET', '/api/bookings');
      assert.equal(res.status, 200, res.where);
      res.body.bookings.forEach(assertBooking);
      return res.body.bookings;
    },
    nights: async (from, to) => {
      const res = await api(base(), 'GET', `/api/availability?from=${from}&to=${to}`);
      assert.equal(res.status, 200, res.where);
      return res.body.nights;
    },
    /** "x" for a taken night, "." for a free one. */
    picture: async (from, to) => (await c.nights(from, to)).map((n) => (n.available ? '.' : 'x')).join(''),
  };
  // Leave a shared server as it was found: waiting bookings first, so that
  // freeing nights does not confirm them on the way.
  if (t && EXTERNAL) {
    t.after(async () => {
      const mine = (await c.list()).filter((b) => made.includes(b.id));
      mine.sort((a, b) => Number(b.status === 'waiting') - Number(a.status === 'waiting'));
      for (const b of mine) await api(base(), 'DELETE', `/api/bookings/${b.id}`);
    });
  }
  return c;
}

/** The rules that must hold after anything, however much happened at once. */
function assertInvariants(bookings) {
  const taken = new Map();
  for (const b of bookings) {
    assertBooking(b);
    if (b.status !== 'held' && b.status !== 'confirmed') continue;
    for (const night of nightsOf(b)) {
      assert.ok(!taken.has(night), `${night} has two holders: ${taken.get(night)} and ${b.id}`);
      taken.set(night, b.id);
    }
  }
  for (const b of bookings) {
    if (b.status === 'waiting' && b.checkIn >= day()) {
      assert.ok(nightsOf(b).some((n) => taken.has(n)), `waiting booking ${b.id} fits but was not confirmed`);
    }
  }
  assert.equal(new Set(bookings.map((b) => b.id)).size, bookings.length, 'ids are unique');
  return taken;
}

// ------------------------------------------------------------------ black box

let shared = null;
const base = () => EXTERNAL ?? shared.base;

before(async () => {
  await awayFromMidnight();
  if (!EXTERNAL) shared = await startServer(dataDir('shared'));
});

after(async () => {
  await shared?.stop();
  if (!scratch) return;
  rmSync(scratch, { recursive: true, force: true });
  try {
    rmdirSync(path.dirname(scratch));
  } catch {
    // another test run is still using it
  }
});

describe('room and routing', () => {
  test('GET /api/room', async () => {
    const res = await api(base(), 'GET', '/api/room');
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['description', 'name', 'pricePerNight']);
    assert.equal(res.body.name, "The Year-Keeper's Suite — Room 365");
    assert.ok(res.body.description.length > 20);
    assert.equal(res.body.pricePerNight, PRICE);
  });

  test('unknown /api paths answer 404 with a JSON error', async () => {
    for (const url of ['/api', '/api/nothing', '/api/rooms', '/api/bookings/x/y', '/api/bookings/x/confirm/y', '/api/room/1']) {
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
        const res = await api(base(), method, url);
        assert.equal(res.status, 404, res.where);
      }
    }
  });

  test('broken percent-encoding in a path is a JSON 404, not a server error', async () => {
    const paths = ['/api/%ZZ', '/api/bookings/%', '/api/bookings/100%', '/api/bookings/%FF', '/api/bookings/%ZZ/confirm'];
    for (const url of paths) {
      for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
        const res = await api(base(), method, url);
        assert.equal(res.status, 404, res.where);
        assert.ok(res.body.error, res.where);
      }
    }
    // well-formed encodings still reach the booking they name
    const res = await api(base(), 'GET', '/api/bookings/a%20b');
    assert.deepEqual([res.status, res.body.error], [404, 'We could not find that booking.'], res.where);
  });

  test('a sandboxed iframe (Origin: null) may use the API; other websites get no CORS headers', async () => {
    const ask = (url, origin, method = 'GET') => fetch(base() + url, { method, headers: { Origin: origin } });
    for (const url of ['/api/room', '/api/bookings', '/api/availability?from=2027-01-01&to=2027-01-02', '/api/bookings/nope']) {
      assert.equal((await ask(url, 'null')).headers.get('access-control-allow-origin'), 'null', url);
      assert.equal((await ask(url, 'https://elsewhere.example')).headers.get('access-control-allow-origin'), null, url);
    }
    const preflight = await ask('/api/bookings/abc', 'null', 'OPTIONS');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), 'null');
    assert.match(preflight.headers.get('access-control-allow-methods'), /POST.*PATCH.*DELETE/);
    assert.match(preflight.headers.get('access-control-allow-headers'), /content-type/i);
    const foreign = await ask('/api/bookings/abc', 'https://elsewhere.example', 'OPTIONS');
    assert.equal(foreign.headers.get('access-control-allow-origin'), null);
    // the room's files are public to anyone
    const file = await ask('/models/suite.json', 'null');
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('access-control-allow-origin'), '*');
  });

  test('other methods are refused with JSON, and OPTIONS is not cached either', async () => {
    for (const [method, url] of [['POST', '/api/room'], ['PUT', '/api/bookings'], ['DELETE', '/api/bookings'], ['GET', '/api/bookings/x/confirm']]) {
      const res = await api(base(), method, url);
      assert.equal(res.status, 405, res.where);
      assert.ok(res.headers.get('allow'));
    }
    assert.equal((await api(base(), 'OPTIONS', '/api/bookings')).status, 204);
    assert.equal((await api(base(), 'HEAD', '/api/room')).status, 200);
  });
});

describe('availability', () => {
  test('lists every night from "from" up to, not including, "to", in order', async (t) => {
    const c = client(base, t);
    assert.deepEqual((await c.nights('2028-02-27', '2028-03-02')).map((n) => n.date), [
      '2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01',
    ]);
    assert.deepEqual((await c.nights('2027-12-30', '2028-01-02')).map((n) => n.date), ['2027-12-30', '2027-12-31', '2028-01-01']);
    assert.deepEqual(await c.nights('2027-03-01', '2027-03-01'), []);
    for (const n of await c.nights(day(-30), day(-27))) assert.deepEqual(Object.keys(n), ['date', 'available']);
  });

  test('held and confirmed nights are taken; waiting and cancelled are not', async (t) => {
    const c = client(base, t);
    const d = block();
    await c.book(d(1), d(3));
    await c.book(d(4), d(5), { hold: true });
    const gone = await c.book(d(6), d(7));
    await c.cancel(gone);
    assert.equal((await c.book(d(2), d(8), { waitlist: true })).status, 'waiting');
    assert.equal(await c.picture(d(0), d(9)), '.xx.x....');
  });

  test('bad queries are refused', async () => {
    const bad = [
      '', '?from=2027-01-01', '?to=2027-01-01', '?from=&to=', '?from=2027-1-1&to=2027-01-05',
      '?from=2027-02-29&to=2027-03-02', '?from=2027-01-01&to=2027-13-01', '?from=2027-01-05&to=2027-01-04',
      '?from=2027-01-01T00:00:00Z&to=2027-01-05', '?from=0001-01-01&to=9999-12-31',
      `?from=2027-01-01&to=${addDays('2027-01-01', 36_601)}`, '?from=tomorrow&to=2027-01-05',
    ];
    for (const query of bad) {
      const res = await api(base(), 'GET', `/api/availability${query}`);
      assert.equal(res.status, 400, res.where);
    }
  });

  test('long but sensible ranges are allowed', async (t) => {
    const c = client(base, t);
    assert.equal((await c.nights('2027-01-01', addDays('2027-01-01', 366))).length, 366);
    assert.equal((await c.nights('2027-01-01', '2037-03-01')).length, 3712);
    assert.equal((await c.nights('2027-01-01', addDays('2027-01-01', 36_600))).length, 36_600);
  });
});

describe('creating bookings', () => {
  test('201 with exactly the fields of the spec; the client cannot set price, status or id', async (t) => {
    const c = client(base, t);
    const d = block();
    const res = await c.post({
      guestName: '  Ada Lovelace \n ', checkIn: d(0), checkOut: d(3),
      totalPrice: 1, status: 'held', id: 'mine', refundAmount: 999, holdExpiresAt: '2099-01-01T00:00:00.000Z', extra: {},
    });
    assert.equal(res.status, 201, res.where);
    assert.notEqual(res.body.id, 'mine');
    assert.deepEqual(res.body, {
      id: res.body.id, guestName: 'Ada Lovelace', checkIn: d(0), checkOut: d(3),
      totalPrice: 3 * PRICE, status: 'confirmed', holdExpiresAt: null, refundAmount: 0,
    });
    assert.deepEqual(await c.read(res.body), res.body);
  });

  test('hold makes a held booking that expires in 600 s by default', async (t) => {
    const c = client(base, t);
    const d = block();
    const before = Date.now();
    const held = await c.book(d(0), d(2), { hold: true, waitlist: false });
    assert.equal(held.status, 'held');
    const lasts = Date.parse(held.holdExpiresAt) - before;
    if (!EXTERNAL) assert.ok(lasts >= 600_000 - 50 && lasts <= 601_000, `lasts ${lasts} ms`);
    else assert.ok(lasts > 0);
    assert.equal((await c.book(d(2), d(3), { hold: false })).status, 'confirmed');
  });

  test('names: 1 to 100 characters, not counting spaces at either end', async (t) => {
    const c = client(base, t);
    const d = block();
    const good = ['A', 'x'.repeat(100), `   ${'y'.repeat(100)}\t  `, '🎆'.repeat(100), 'Zoë Ångström-Ōkami', ' '.repeat(500) + 'Bo'];
    let n = 0;
    for (const name of good) {
      const res = await c.post({ guestName: name, checkIn: d(n), checkOut: d(n + 1) });
      assert.equal(res.status, 201, res.where);
      assert.equal(res.body.guestName, name.trim());
      assert.equal((await c.read(res.body)).guestName, name.trim());
      n++;
    }
    // Whatever cannot be stored is replaced the same way in every response.
    const odd = await c.book(d(n), d(n + 1), { guestName: 'a\u0000b \ud800' });
    assert.equal((await c.read(odd)).guestName, odd.guestName);

    for (const name of [undefined, null, 7, true, ['Ada'], { first: 'Ada' }, '', '   ', '\t\n\u00a0', 'x'.repeat(101), '🎆'.repeat(101), 'z'.repeat(100_000)]) {
      const res = await c.post({ guestName: name, checkIn: d(20), checkOut: d(21) });
      assert.equal(res.status, 400, `${JSON.stringify(name)?.slice(0, 40)}: ${res.where}`);
    }
    assert.equal(await c.picture(d(20), d(21)), '.');
  });

  test('the body must be a JSON object', async (t) => {
    const c = client(base, t);
    for (const body of [undefined, '', '{', '{"guestName":}', 'null', '42', '"Ada"', '[]', '[{"guestName":"Ada"}]', 'true', 'guestName=Ada']) {
      const res = await c.post(body);
      assert.equal(res.status, 400, `${body}: ${res.where}`);
    }
    assert.equal((await c.post(`{"guestName":"${'x'.repeat(2_000_000)}"}`)).status, 400);
  });

  test('dates must be real YYYY-MM-DD dates', async (t) => {
    const c = client(base, t);
    const year = Number(day().slice(0, 4)) + 60;
    const notLeap = [year, year + 1, year + 2, year + 3].find((y) => y % 4 !== 0);
    const bad = [
      undefined, null, 20990101, '', `${year}-3-1`, `${year}/03/01`, `01-03-${year}`, `${year}-03-01T00:00:00Z`, ` ${year}-03-01`,
      `${year}-03-01\n`, `${year}-13-01`, `${year}-00-10`, `${year}-04-31`, `${notLeap}-02-29`, `${year}-03-00`, `+0${year}-03-01`,
    ];
    for (const value of bad) {
      for (const stay of [{ checkIn: value, checkOut: `${year + 5}-01-01` }, { checkIn: `${year}-03-01`, checkOut: value }]) {
        const res = await c.post({ guestName: 'Ada', ...stay });
        assert.equal(res.status, 400, `${JSON.stringify(stay)}: ${res.where}`);
      }
    }
  });

  test('a stay is 1 to 30 nights, today or later', async (t) => {
    await awayFromMidnight();
    const c = client(base, t);
    const d = block(80);
    assert.equal((await c.book(d(0), d(1))).totalPrice, PRICE);
    assert.equal((await c.book(d(1), d(31))).totalPrice, 30 * PRICE);
    for (const [from, to] of [[d(40), d(40)], [d(41), d(40)], [d(40), d(71)], [day(-1), day(2)], [day(-400), day(-399)]]) {
      const res = await c.post({ guestName: 'Ada', checkIn: from, checkOut: to });
      assert.equal(res.status, 400, `${from}..${to}: ${res.where}`);
    }
    const today = await c.post({ guestName: 'Ada', checkIn: day(), checkOut: day(1) });
    if (!EXTERNAL) assert.equal(today.status, 201, today.where);
    else assert.ok([201, 409].includes(today.status), today.where);
    if (today.status === 201) await c.cancel(today.body);
  });

  test('hold and waitlist must be booleans, and not both true', async (t) => {
    const c = client(base, t);
    const d = block();
    for (const flags of [{ hold: 'true' }, { hold: 1 }, { hold: null }, { waitlist: 'false' }, { waitlist: 0 }, { waitlist: null }, { hold: true, waitlist: true }]) {
      const res = await c.post({ guestName: 'Ada', checkIn: d(0), checkOut: d(1), ...flags });
      assert.equal(res.status, 400, `${JSON.stringify(flags)}: ${res.where}`);
    }
    assert.equal(await c.picture(d(0), d(1)), '.');
  });

  test('409 for any overlap; back-to-back stays are fine', async (t) => {
    const c = client(base, t);
    const d = block();
    await c.book(d(5), d(10));
    for (const [from, to] of [[5, 10], [4, 6], [9, 11], [6, 8], [3, 12], [9, 10]]) {
      for (const hold of [false, true]) {
        const res = await c.post({ guestName: 'Grace', checkIn: d(from), checkOut: d(to), hold });
        assert.equal(res.status, 409, res.where);
      }
    }
    await c.book(d(3), d(5));
    await c.book(d(10), d(12), { hold: true });
  });

  test('unknown ids are 404', async () => {
    for (const [method, url] of [
      ['GET', '/api/bookings/nope'], ['GET', '/api/bookings/1'], ['GET', "/api/bookings/'%20OR%201=1--"],
      ['POST', '/api/bookings/nope/confirm'], ['DELETE', '/api/bookings/nope'],
    ]) {
      const res = await api(base(), method, url);
      assert.equal(res.status, 404, res.where);
    }
  });

  test('GET /api/bookings lists every status in the order of creation', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(2));
    const b = await c.book(d(2), d(4), { hold: true });
    const w = await c.book(d(0), d(1), { waitlist: true });
    const x = await c.book(d(6), d(7));
    await c.cancel(x);
    const z = await c.book(d(8), d(9));
    const mine = (await c.list()).filter((r) => c.made.includes(r.id));
    assert.deepEqual(mine.map((r) => r.id), [a.id, b.id, w.id, x.id, z.id]);
    assert.deepEqual(mine.map((r) => r.status), ['confirmed', 'held', 'waiting', 'cancelled', 'confirmed']);
  });
});

describe('confirming a hold', () => {
  test('held -> confirmed, and confirming again changes nothing', async (t) => {
    const c = client(base, t);
    const d = block();
    const held = await c.book(d(0), d(2), { hold: true });
    const first = await c.confirm(held);
    assert.equal(first.status, 200, first.where);
    assert.deepEqual(first.body, { ...held, status: 'confirmed', holdExpiresAt: null });
    const again = await c.confirm(held);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body, first.body);
    assert.equal(await c.picture(d(0), d(2)), 'xx');
  });

  test('409 for waiting and cancelled bookings', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(2));
    const w = await c.book(d(0), d(1), { waitlist: true });
    assert.equal((await c.confirm(w)).status, 409);
    assert.equal((await c.status(w)), 'waiting');
    await c.cancel(w);
    assert.equal((await c.confirm(w)).status, 409);
    await c.cancel(a);
    assert.equal((await c.confirm(a)).status, 409);
    assert.equal(await c.picture(d(0), d(2)), '..');
  });
});

describe('moving a booking', () => {
  test('keeps the id, recomputes the price, frees the old nights', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(2), { guestName: 'Mary Shelley' });
    const res = await c.move(a, d(5), d(9));
    assert.equal(res.status, 200, res.where);
    assert.deepEqual(res.body, { ...a, checkIn: d(5), checkOut: d(9), totalPrice: 4 * PRICE });
    assert.equal(await c.picture(d(0), d(10)), '.....xxxx.');
  });

  test('may overlap its own old nights, also unchanged', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(2), d(6));
    for (const [from, to] of [[3, 7], [1, 5], [3, 4], [0, 9], [0, 9]]) {
      const res = await c.move(a, d(from), d(to));
      assert.equal(res.status, 200, res.where);
      assert.equal(await c.picture(d(0), d(10)), '.'.repeat(from) + 'x'.repeat(to - from) + '.'.repeat(10 - to));
    }
  });

  test('409 on a clash leaves the booking exactly as it was', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(3));
    await c.book(d(5), d(6));
    await c.book(d(8), d(9), { hold: true });
    for (const [from, to] of [[5, 6], [2, 6], [4, 9], [8, 10]]) {
      const res = await c.move(a, d(from), d(to));
      assert.equal(res.status, 409, res.where);
      assert.deepEqual(await c.read(a), a);
      assert.equal(await c.picture(d(0), d(10)), 'xxx..x..x.');
    }
  });

  test('409 unless the booking is confirmed', async (t) => {
    const c = client(base, t);
    const d = block();
    const held = await c.book(d(0), d(1), { hold: true });
    const waiting = await c.book(d(0), d(1), { waitlist: true });
    const cancelled = await c.book(d(2), d(3));
    await c.cancel(cancelled);
    for (const b of [held, waiting, cancelled]) {
      const before = await c.read(b);
      const res = await c.move(b, d(5), d(6));
      assert.equal(res.status, 409, res.where);
      assert.deepEqual(await c.read(b), before);
    }
    assert.equal(await c.picture(d(5), d(6)), '.');
  });

  test('404 is checked first, then 400; both dates are required and follow the date rules', async (t) => {
    const c = client(base, t);
    const d = block(80);
    for (const body of [undefined, '{', '[]', { checkIn: day(-9) }, { checkIn: d(0), checkOut: d(1) }]) {
      const res = await api(base(), 'PATCH', '/api/bookings/nope', body);
      assert.equal(res.status, 404, res.where);
    }
    const a = await c.book(d(0), d(2));
    const bad = [
      undefined, '', '{', 'null', '[]', {}, { checkIn: d(3) }, { checkOut: d(4) }, { checkIn: d(3), checkOut: d(3) },
      { checkIn: d(4), checkOut: d(3) }, { checkIn: d(3), checkOut: d(34) }, { checkIn: day(-1), checkOut: day(1) },
      { checkIn: '2099-02-30', checkOut: '2099-03-05' }, { checkIn: 5, checkOut: 6 },
    ];
    for (const body of bad) {
      const res = await api(base(), 'PATCH', `/api/bookings/${a.id}`, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.where}`);
    }
    assert.deepEqual(await c.read(a), a);
    const thirty = await api(base(), 'PATCH', `/api/bookings/${a.id}`, { checkIn: d(3), checkOut: d(33), guestName: 'Eve', totalPrice: 1 });
    assert.equal(thirty.status, 200, thirty.where);
    assert.equal(thirty.body.guestName, a.guestName);
    assert.equal(thirty.body.totalPrice, 30 * PRICE);
  });

  test('the freed nights go to the waiting list', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(4));
    const w = await c.book(d(0), d(2), { waitlist: true });
    await c.move(a, d(1), d(5));
    assert.equal(await c.status(w), 'waiting');
    await c.move(a, d(2), d(5));
    assert.equal(await c.status(w), 'confirmed');
    assert.equal(await c.picture(d(0), d(5)), 'xxxxx');
  });
});

describe('cancelling and refunds', () => {
  // [days until check-in, share of the price refunded]
  for (const [ahead, share] of [[0, 0], [1, 0], [2, 0.5], [3, 0.5], [6, 0.5], [7, 1], [8, 1], [400, 1]]) {
    test(`confirmed, ${ahead} days ahead: refund ${share * 100}%`, async (t) => {
      await awayFromMidnight();
      const c = client(base, t);
      const res = await c.post({ guestName: 'Ada', checkIn: day(ahead), checkOut: day(ahead + 1) });
      if (res.status === 409 && EXTERNAL) return t.skip('that night is already taken on this server');
      assert.equal(res.status, 201, res.where);
      const cancelled = await c.cancel(res.body);
      assert.equal(cancelled.status, 200);
      assert.deepEqual(cancelled.body, { ...res.body, status: 'cancelled', refundAmount: Math.floor(PRICE * share) });
      assert.equal(await c.picture(day(ahead), day(ahead + 1)), '.');

      const again = await c.cancel(res.body);
      assert.equal(again.status, 200);
      assert.deepEqual(again.body, cancelled.body);
    });
  }

  test('held and waiting bookings cancel without a refund', async (t) => {
    const c = client(base, t);
    const d = block();
    const held = await c.book(d(0), d(2), { hold: true });
    const waiting = await c.book(d(1), d(3), { waitlist: true });
    const w = await c.cancel(waiting);
    assert.deepEqual([w.status, w.body.status, w.body.refundAmount], [200, 'cancelled', 0]);
    const h = await c.cancel(held);
    assert.deepEqual([h.status, h.body.status, h.body.refundAmount, h.body.holdExpiresAt], [200, 'cancelled', 0, null]);
    assert.equal(await c.status(waiting), 'cancelled', 'a cancelled waiting booking is never confirmed');
    assert.equal(await c.picture(d(0), d(3)), '...');
  });

  test('a confirmed hold is refunded like any confirmed booking', async (t) => {
    const c = client(base, t);
    const d = block();
    const held = await c.book(d(0), d(3), { hold: true });
    await c.confirm(held);
    assert.equal((await c.cancel(held)).body.refundAmount, 3 * PRICE);
  });
});

describe('waiting list', () => {
  test('free nights confirm at once; taken nights wait without taking anything', async (t) => {
    const c = client(base, t);
    const d = block();
    assert.equal((await c.book(d(0), d(2), { waitlist: true })).status, 'confirmed');
    const w = await c.book(d(1), d(4), { waitlist: true });
    assert.equal(w.status, 'waiting');
    assert.equal(w.totalPrice, 3 * PRICE);
    assert.equal(await c.picture(d(0), d(4)), 'xx..');
    await c.book(d(2), d(3)); // the waiting booking does not fit anyway, so this is open to all
  });

  test('oldest first; those that do not fit are skipped and keep their place', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(2));
    const b = await c.book(d(2), d(4));
    const w1 = await c.book(d(0), d(4), { waitlist: true }); // needs both freed
    const w2 = await c.book(d(0), d(2), { waitlist: true }); // needs only a's nights
    const w3 = await c.book(d(0), d(2), { waitlist: true });
    await c.cancel(a);
    assert.deepEqual([await c.status(w1), await c.status(w2), await c.status(w3)], ['waiting', 'confirmed', 'waiting']);
    await c.cancel(b);
    assert.deepEqual([await c.status(w1), await c.status(w3)], ['waiting', 'waiting']);
    await c.cancel(w2);
    assert.deepEqual([await c.status(w1), await c.status(w3)], ['confirmed', 'waiting'], 'w1 is older than w3');
    await c.cancel(w1);
    assert.equal(await c.status(w3), 'confirmed');
  });

  test('one cancellation can confirm several, and a newcomer cannot get in first', async (t) => {
    const c = client(base, t);
    const d = block();
    const a = await c.book(d(0), d(4));
    const w1 = await c.book(d(0), d(2), { waitlist: true });
    const w2 = await c.book(d(2), d(4), { waitlist: true });
    await c.cancel(a);
    assert.deepEqual([await c.status(w1), await c.status(w2)], ['confirmed', 'confirmed']);
    assert.equal((await c.post({ guestName: 'Late', checkIn: d(0), checkOut: d(1) })).status, 409);
  });

  test('cancelling a hold serves the list too', async (t) => {
    const c = client(base, t);
    const d = block();
    const held = await c.book(d(0), d(2), { hold: true });
    const w = await c.book(d(1), d(2), { waitlist: true });
    await c.cancel(held);
    assert.equal(await c.status(w), 'confirmed');
  });
});

describe('concurrency', () => {
  test('60 guests want the same nights: exactly one gets them', async (t) => {
    const c = client(base, t);
    const d = block();
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => c.post({ guestName: `Guest ${i}`, checkIn: d(0), checkOut: d(3), hold: i % 2 === 0 })),
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 59);
  });

  test('60 overlapping requests with a waiting list, then served strictly in order', async (t) => {
    const c = client(base, t);
    const d = block();
    const results = await Promise.all(
      Array.from({ length: 60 }, (_, i) => c.post({ guestName: `Guest ${i}`, checkIn: d(0), checkOut: d(2), waitlist: true })),
    );
    assert.ok(results.every((r) => r.status === 201));
    let queue = (await c.list()).filter((b) => c.made.includes(b.id));
    assert.equal(queue.filter((b) => b.status === 'confirmed').length, 1);
    assert.equal(queue.filter((b) => b.status === 'waiting').length, 59);
    assert.equal(queue[0].status, 'confirmed');
    for (let next = 1; next <= 5; next++) {
      await c.cancel(queue[next - 1]);
      queue = (await c.list()).filter((b) => c.made.includes(b.id));
      assert.deepEqual(queue.flatMap((b, i) => (b.status === 'confirmed' ? [i] : [])), [next]);
    }
  });

  test('many bookings move to the same free nights at once: one succeeds', async (t) => {
    const c = client(base, t);
    const d = block(80);
    const stays = [];
    for (let i = 0; i < 20; i++) stays.push(await c.book(d(i), d(i + 1)));
    const results = await Promise.all(stays.map((b) => c.move(b, d(30), d(33))));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 19);
    assert.equal((await c.picture(d(0), d(33))).split('x').length - 1, 19 + 3);
  });

  test('confirm and cancel race on the same holds', async (t) => {
    const c = client(base, t);
    const d = block();
    const holds = [];
    for (let i = 0; i < 20; i++) holds.push(await c.book(d(i), d(i + 1), { hold: true }));
    const results = await Promise.all(holds.flatMap((b) => [c.confirm(b), c.cancel(b), c.confirm(b)]));
    assert.ok(results.every((r) => r.status === 200 || r.status === 409));
    for (const b of holds) assert.equal(await c.status(b), 'cancelled');
    assert.equal(await c.picture(d(0), d(20)), '.'.repeat(20));
  });

  for (const seed of [1, 2, 3]) {
    test(`storm of creates, confirms, moves and cancels never double-books (seed ${seed})`, async (t) => {
      const c = client(base, t);
      const d = block();
      const rnd = random(seed);
      const stay = () => {
        const from = rnd.int(12);
        return [d(from), d(from + 1 + rnd.int(4))];
      };
      const pool = [];
      for (let round = 0; round < 6; round++) {
        const ops = Array.from({ length: 50 }, async () => {
          const kind = pool.length < 8 ? 0 : rnd.int(5);
          if (kind <= 1) {
            const [checkIn, checkOut] = stay();
            const extra = rnd.pick([{}, { hold: true }, { waitlist: true }, { waitlist: true }]);
            const res = await c.post({ guestName: 'Storm', checkIn, checkOut, ...extra });
            assert.ok([201, 409].includes(res.status), res.where);
            if (res.status === 201) pool.push(res.body);
          } else {
            const b = rnd.pick(pool);
            const res = kind === 2 ? await c.confirm(b) : kind === 3 ? await c.move(b, ...stay()) : await c.cancel(b);
            assert.ok([200, 409].includes(res.status), res.where);
          }
        });
        await Promise.all(ops);
        const all = await c.list();
        const taken = assertInvariants(all);
        for (const night of await c.nights(d(0), d(16))) {
          assert.equal(night.available, !taken.has(night.date), night.date);
        }
      }
    });
  }
});

// ------------------------------------------------------------------ own server

/** A tiny reference implementation of the rules, to compare the real one against. */
class Model {
  bookings = [];
  free(stay, except) {
    return !this.bookings.some(
      (o) => o !== except && (o.status === 'held' || o.status === 'confirmed') && o.checkIn < stay.checkOut && stay.checkIn < o.checkOut,
    );
  }
  serve(today) {
    for (const b of this.bookings) if (b.status === 'waiting' && b.checkIn >= today && this.free(b, b)) b.status = 'confirmed';
  }
  create({ checkIn, checkOut, hold, waitlist }) {
    const free = this.free({ checkIn, checkOut });
    if (!free && !waitlist) return { code: 409 };
    const booking = { checkIn, checkOut, status: !free ? 'waiting' : hold ? 'held' : 'confirmed', refundAmount: 0 };
    this.bookings.push(booking);
    return { code: 201, booking };
  }
  confirm(b) {
    if (b.status === 'held') b.status = 'confirmed';
    return b.status === 'confirmed' ? 200 : 409;
  }
  move(b, stay) {
    if (b.status !== 'confirmed' || !this.free(stay, b)) return 409;
    Object.assign(b, stay);
    this.serve(day());
    return 200;
  }
  cancel(b) {
    if (b.status === 'cancelled') return 200;
    if (b.status === 'expired') return 409;
    const ahead = nightsBetween(day(), b.checkIn);
    const price = nightsBetween(b.checkIn, b.checkOut) * PRICE;
    if (b.status === 'confirmed') b.refundAmount = ahead >= 7 ? price : ahead >= 2 ? Math.floor(price / 2) : 0;
    const freed = b.status !== 'waiting';
    b.status = 'cancelled';
    if (freed) this.serve(day());
    return 200;
  }
  /** Holds run out one instant at a time, in order. */
  expire(now) {
    const due = () => this.bookings.filter((b) => b.status === 'held' && Date.parse(b.holdExpiresAt) <= now);
    for (let list = due(); list.length; list = due()) {
      const at = Math.min(...list.map((b) => Date.parse(b.holdExpiresAt)));
      for (const b of list) if (Date.parse(b.holdExpiresAt) === at) b.status = 'expired';
      this.serve(iso(at));
    }
  }
  snapshot() {
    return this.bookings.map((b) => `${b.checkIn}..${b.checkOut} ${b.status} ${b.refundAmount}`);
  }
}
const snapshot = (list) => list.map((b) => `${b.checkIn}..${b.checkOut} ${b.status} ${b.refundAmount}`);

describe('against a reference model', () => {
  test('1200 random operations around today behave identically', OWN, async () => {
    await awayFromMidnight(60_000);
    for (const seed of [11, 12, 13, 14]) {
      await withServer('model', {}, async (s) => {
        const c = client(() => s.base);
        const model = new Model();
        const ids = new Map();
        const rnd = random(seed);
        const stay = () => {
          const from = rnd.int(14);
          return { checkIn: day(from), checkOut: day(from + 1 + rnd.int(4)) };
        };
        for (let step = 0; step < 300; step++) {
          const kind = model.bookings.length < 3 ? 0 : rnd.int(9);
          let label;
          if (kind <= 2) {
            const request = { ...stay(), ...rnd.pick([{}, { hold: true }, { waitlist: true }]) };
            label = `create ${JSON.stringify(request)}`;
            const expected = model.create(request);
            const res = await c.post({ guestName: 'Model', ...request });
            assert.equal(res.status, expected.code, `seed ${seed} step ${step} ${label}: ${res.where}`);
            if (expected.booking) ids.set(expected.booking, res.body);
          } else {
            const live = model.bookings.filter((b) => b.status !== 'cancelled');
            const target = rnd() < 0.85 && live.length ? rnd.pick(live) : rnd.pick(model.bookings);
            let expected, res;
            if (kind === 3 || kind === 4) {
              label = 'confirm';
              expected = model.confirm(target);
              res = await c.confirm(ids.get(target));
            } else if (kind === 5 || kind === 6) {
              const to = stay();
              label = `move to ${JSON.stringify(to)}`;
              expected = model.move(target, to);
              res = await c.move(ids.get(target), to.checkIn, to.checkOut);
            } else {
              label = 'cancel';
              expected = model.cancel(target);
              res = await c.cancel(ids.get(target));
            }
            assert.equal(res.status, expected, `seed ${seed} step ${step} ${label}: ${res.where}`);
          }
          if (step % 10 === 9) {
            const all = await c.list();
            assert.deepEqual(snapshot(all), model.snapshot(), `seed ${seed} after step ${step} (${label})`);
            assertInvariants(all);
          }
        }
      });
    }
  });

  test('random holds and waiting lists settle as if handled exactly on time', OWN, async () => {
    await awayFromMidnight(60_000);
    await withServer('settle', { HOLD_SECONDS: '2' }, async (s) => {
      for (let seed = 100; seed < 112; seed++) {
        const c = client(() => s.base);
        const model = new Model();
        const rnd = random(seed);
        const d = block(12);
        let firstExpiry = Infinity;
        let lastStarted = 0;
        for (let i = 0; i < 24; i++) {
          const from = rnd.int(6);
          const length = i < 10 ? 1 + rnd.int(2) : 1 + rnd.int(4);
          const request = { checkIn: d(from), checkOut: d(from + length), ...(i < 10 ? { hold: true } : rnd.pick([{ waitlist: true }, { waitlist: true }, { hold: true }, {}])) };
          const expected = model.create(request);
          lastStarted = Date.now();
          const res = await c.post({ guestName: 'Settle', ...request });
          assert.equal(res.status, expected.code, res.where);
          if (expected.booking?.status === 'held') {
            expected.booking.holdExpiresAt = res.body.holdExpiresAt;
            firstExpiry = Math.min(firstExpiry, Date.parse(res.body.holdExpiresAt));
          }
          await sleep(3); // distinct expiry instants
        }
        assert.ok(lastStarted < firstExpiry, 'test machine too slow: a hold ran out during set-up');

        const lastExpiry = Math.max(...model.bookings.filter((b) => b.status === 'held').map((b) => Date.parse(b.holdExpiresAt)));
        // Half the rounds sleep with the server running and silent, half with it switched off.
        if (seed % 2) await s.stop();
        await sleep(lastExpiry - Date.now() + 30);
        if (seed % 2) await s.start();
        model.expire(Date.now());
        const all = (await c.list()).filter((b) => c.made.includes(b.id));
        assert.deepEqual(snapshot(all), model.snapshot(), `seed ${seed}`);
        assertInvariants(all);
      }
    });
  });
});

describe('holds', () => {
  test('a hold runs out: expired, nights free, nothing more can be done with it', OWN, async () => {
    await withServer('expiry', { HOLD_SECONDS: '2' }, async (s) => {
      const c = client(() => s.base);
      const d = block();
      const t0 = Date.now();
      const held = await c.book(d(0), d(2), { hold: true });
      const kept = await c.book(d(3), d(4), { hold: true });
      const lasts = Date.parse(held.holdExpiresAt) - t0;
      assert.ok(lasts >= 1950 && lasts <= 2500, `lasts ${lasts} ms`);
      assert.equal(await c.status(held), 'held');
      assert.equal(await c.picture(d(0), d(2)), 'xx');
      assert.equal((await c.confirm(kept)).status, 200);

      await sleep(Date.parse(held.holdExpiresAt) - Date.now() + 20);
      assert.equal(await c.picture(d(0), d(4)), '...x', 'the very first response after expiry shows it');
      assert.deepEqual(await c.read(held), { ...held, status: 'expired', holdExpiresAt: null });
      assert.equal((await c.confirm(held)).status, 409);
      assert.equal((await c.cancel(held)).status, 409);
      assert.equal((await c.move(held, d(8), d(9))).status, 409);
      assert.equal(await c.status(kept), 'confirmed', 'confirmed in time, so it stays');
      await c.book(d(0), d(2));
    });
  });

  test('when a hold runs out, the waiting guest gets the nights before any newcomer', OWN, async () => {
    await withServer('expiry-wait', { HOLD_SECONDS: '1' }, async (s) => {
      const c = client(() => s.base);
      const d = block();
      const held = await c.book(d(0), d(2), { hold: true });
      const w = await c.book(d(0), d(2), { waitlist: true });
      await sleep(Date.parse(held.holdExpiresAt) - Date.now() + 10);
      const newcomer = await c.post({ guestName: 'Late', checkIn: d(0), checkOut: d(1) });
      assert.equal(newcomer.status, 409, newcomer.where);
      assert.equal(await c.status(w), 'confirmed');
    });
  });

  test('HOLD_SECONDS: unusable values mean 600', OWN, async () => {
    for (const [value, seconds] of [[undefined, 600], ['', 600], ['abc', 600], ['0', 600], ['-5', 600], ['Infinity', 600], ['90', 90], ['1e15', null]]) {
      await withServer('seconds', value === undefined ? {} : { HOLD_SECONDS: value }, async (s) => {
        const c = client(() => s.base);
        const d = block();
        const t0 = Date.now();
        const held = await c.book(d(0), d(1), { hold: true });
        const lasts = (Date.parse(held.holdExpiresAt) - t0) / 1000;
        if (seconds === null) assert.ok(lasts > 1e9, `HOLD_SECONDS=${value}: ${lasts}`);
        else assert.ok(Math.abs(lasts - seconds) < 2, `HOLD_SECONDS=${value}: ${lasts}`);
      });
    }
  });

  test('several holds expiring at different times while the app is down', OWN, async () => {
    await withServer('ordering', { HOLD_SECONDS: '2' }, async (s) => {
      const c = client(() => s.base);
      const d = block();
      const h1 = await c.book(d(0), d(1), { hold: true });
      await sleep(250);
      const h2 = await c.book(d(2), d(3), { hold: true });
      const w1 = await c.book(d(0), d(3), { waitlist: true }); // needs both
      const w2 = await c.book(d(0), d(1), { waitlist: true }); // needs only the first
      assert.ok(Date.parse(h1.holdExpiresAt) < Date.parse(h2.holdExpiresAt));
      await s.stop();
      await sleep(Date.parse(h2.holdExpiresAt) - Date.now() + 50);
      await s.start();
      // Handled on time: at h1's instant w2 moves in, so w1 never fits. Handled all
      // at once, w1 would wrongly have jumped in front.
      assert.deepEqual(
        [await c.status(h1), await c.status(h2), await c.status(w1), await c.status(w2)],
        ['expired', 'expired', 'waiting', 'confirmed'],
      );
      assert.equal(await c.picture(d(0), d(3)), 'x..');
    });
  });

  test('holds that share an instant expire together; past check-ins are judged at that instant', OWN, async () => {
    await awayFromMidnight(60_000);
    await withServer('instants', {}, async (s) => {
      const c = client(() => s.base);
      const d = block();
      // Same instant: both nights free at once, so the older, longer wish wins.
      const a = await c.book(d(0), d(1), { hold: true });
      const b = await c.book(d(2), d(3), { hold: true });
      const long = await c.book(d(0), d(3), { waitlist: true });
      const short = await c.book(d(0), d(1), { waitlist: true });
      // These are moved into the past below.
      const oldHold = await c.book(d(10), d(11), { hold: true });
      const inTime = await c.book(d(10), d(11), { waitlist: true });
      const newHold = await c.book(d(12), d(13), { hold: true });
      const tooLate = await c.book(d(12), d(13), { waitlist: true });
      const blocker = await c.book(d(14), d(15));
      const stale = await c.book(d(14), d(15), { waitlist: true });
      await s.stop();

      const db = new DatabaseSync(path.join(s.dir, 'bookings.sqlite'));
      const noonYesterday = Date.parse(`${day(-1)}T12:00:00Z`);
      const expireAt = (booking, ms) => db.prepare('UPDATE bookings SET hold_expires_at = ? WHERE id = ?').run(ms, booking.id);
      const redate = (booking, from, to) => {
        db.prepare('UPDATE bookings SET check_in = ?, check_out = ? WHERE id = ?').run(from, to, booking.id);
        const held = db.prepare('DELETE FROM nights WHERE booking_id = ?').run(booking.id).changes;
        if (held) db.prepare('INSERT INTO nights (night, booking_id) VALUES (?, ?)').run(from, booking.id);
      };
      const instant = Date.now() - 1000;
      expireAt(a, instant);
      expireAt(b, instant);
      // Ran out yesterday: the guest waiting for yesterday night was still in time then.
      redate(oldHold, day(-1), day(0));
      redate(inTime, day(-1), day(0));
      expireAt(oldHold, noonYesterday);
      // Ran out only now: that waiting check-in is in the past and stays on the list.
      redate(newHold, day(-2), day(-1));
      redate(tooLate, day(-2), day(-1));
      expireAt(newHold, instant);
      redate(blocker, day(-3), day(-2));
      redate(stale, day(-3), day(-2));
      db.close();
      await s.start();

      assert.deepEqual([await c.status(long), await c.status(short)], ['confirmed', 'waiting']);
      assert.deepEqual([await c.status(oldHold), await c.status(inTime)], ['expired', 'confirmed']);
      assert.deepEqual([await c.status(newHold), await c.status(tooLate)], ['expired', 'waiting']);
      const res = await c.cancel(blocker);
      assert.equal(res.body.refundAmount, 0);
      assert.equal(await c.status(stale), 'waiting', 'a past check-in is never confirmed');
    });
  });
});

describe('restarts, time zones and shared storage', () => {
  test('bookings survive restarts (even a kill -9) and holds are not extended', OWN, async () => {
    await withServer('persist', { HOLD_SECONDS: '30' }, async (s) => {
      const c = client(() => s.base);
      const d = block();
      const a = await c.book(d(0), d(2), { guestName: 'Émilie du Châtelet' });
      const h = await c.book(d(2), d(3), { hold: true });
      await c.book(d(0), d(3), { waitlist: true });
      const x = await c.book(d(5), d(6));
      await c.cancel(x);
      const before = await c.list();
      const picture = await c.picture(d(0), d(7));
      assert.ok(readdirSync(s.dir).includes('bookings.sqlite'));

      await s.restart({ HOLD_SECONDS: '3000' }, 'SIGKILL');
      assert.deepEqual(await c.list(), before);
      assert.equal(await c.picture(d(0), d(7)), picture);
      assert.equal((await c.read(h)).holdExpiresAt, h.holdExpiresAt);

      await s.restart({});
      assert.deepEqual(await c.list(), before);
      await c.cancel(a);
      const later = await c.book(d(10), d(11));
      assert.equal((await c.list()).at(-1).id, later.id, 'order of creation continues');
    });
  });

  test('a hold that ran out while the app was off is expired at once', OWN, async () => {
    await withServer('offline', { HOLD_SECONDS: '1' }, async (s) => {
      const c = client(() => s.base);
      const d = block();
      const h = await c.book(d(0), d(2), { hold: true });
      await s.stop();
      await sleep(1200);
      await s.start({ HOLD_SECONDS: '600' });
      assert.equal(await c.status(h), 'expired');
      assert.equal(await c.picture(d(0), d(2)), '..');
    });
  });

  test('"today" is the UTC date whatever the time zone of the machine', OWN, async () => {
    await awayFromMidnight(60_000);
    for (const TZ of ['Pacific/Kiritimati', 'Etc/GMT+12']) {
      await withServer('zone', { TZ }, async (s) => {
        const c = client(() => s.base);
        assert.equal((await c.post({ guestName: 'Ada', checkIn: day(-1), checkOut: day(1) })).status, 400, TZ);
        const today = await c.book(day(0), day(1));
        const week = await c.book(day(7), day(8));
        assert.equal((await c.cancel(today)).body.refundAmount, 0, TZ);
        assert.equal((await c.cancel(week)).body.refundAmount, PRICE, TZ);
      });
    }
  });

  test('two server processes on one data folder still give each night to one guest', OWN, async () => {
    const dir = dataDir('twins');
    const [one, two] = await Promise.all([startServer(dir), startServer(dir)]);
    try {
      const c1 = client(() => one.base);
      const c2 = client(() => two.base);
      const d = block();
      for (let round = 0; round < 5; round++) {
        const results = await Promise.all(
          Array.from({ length: 40 }, (_, i) => (i % 2 ? c1 : c2).post({ guestName: `G${i}`, checkIn: d(round), checkOut: d(round + 1) })),
        );
        assert.equal(results.filter((r) => r.status === 201).length, 1, one.log() + two.log());
        assert.equal(results.filter((r) => r.status === 409).length, 39);
      }
      assertInvariants(await c1.list());
    } finally {
      await Promise.all([one.stop(), two.stop()]);
    }
  });
});

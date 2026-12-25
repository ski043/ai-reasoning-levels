// The preview's sound cache: range requests, memory limit, files that are not there yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK, PcmStore } from '../../web/src/engine/audio/pcm-store.ts';

const SAMPLES = BLOCK * 20 + 1234;
const value = (i: number, ch: number) => ((i * 7 + ch * 3) % 60000) - 30000;

function fakeServer() {
  const file = new Int16Array(SAMPLES * 2);
  for (let i = 0; i < SAMPLES; i++) {
    file[2 * i] = value(i, 0);
    file[2 * i + 1] = value(i, 1);
  }
  const bytes = new Uint8Array(file.buffer);
  const state = { available: true, requests: [] as string[] };
  globalThis.fetch = (async (url: string, init: { headers: Record<string, string> }) => {
    const range = init.headers.range;
    state.requests.push(range);
    assert.match(String(url), /\/api\/media\/m%201\/audio$/);
    if (!state.available) return new Response('{"error":"not ready"}', { status: 404 });
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(range)!.map(Number);
    if (a >= bytes.length) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${bytes.length}` } });
    const end = Math.min(bytes.length - 1, b);
    return new Response(bytes.slice(a, end + 1), { status: 206, headers: { 'content-range': `bytes ${a}-${end}/${bytes.length}` } });
  }) as typeof fetch;
  return state;
}

const read = (store: PcmStore, start: number, count: number) => {
  const l = new Float32Array(count), r = new Float32Array(count);
  store.source('m 1', SAMPLES / 48000)!.read(start, count, l, r);
  return { l, r };
};

function check(store: PcmStore, start: number, count: number) {
  const { l, r } = read(store, start, count);
  for (let i = 0; i < count; i++) {
    const at = start + i;
    const inside = at >= 0 && at < SAMPLES;
    assert.equal(l[i], inside ? value(at, 0) / 32768 : 0, `left ${at}`);
    assert.equal(r[i], inside ? value(at, 1) / 32768 : 0, `right ${at}`);
  }
}

test('blocks are fetched once, in ranges, and read back exactly', async () => {
  const server = fakeServer();
  const store = new PcmStore('http://x.invalid');
  const range = (from: number, to: number) => [{ mediaId: 'm 1', from, to }];
  const [a, b] = await Promise.all([store.ensure(range(100, 3 * BLOCK)), store.ensure(range(BLOCK, 2 * BLOCK))]);
  assert.ok(a && b);
  assert.deepEqual(server.requests, [`bytes=0-${3 * BLOCK * 4 - 1}`]);
  check(store, 0, 100);
  check(store, BLOCK - 50, BLOCK + 100);
  check(store, -100, 300);
  await store.ensure(range(0, 3 * BLOCK));
  assert.equal(server.requests.length, 1, 'cached');
  // the end of the file, and beyond it
  assert.ok(await store.ensure(range(SAMPLES - 5000, SAMPLES + 3 * BLOCK)));
  check(store, SAMPLES - 3000, 6000);
  assert.equal(store.source('m 1', 0)!.length, SAMPLES);
  const before = server.requests.length;
  assert.ok(await store.ensure(range(SAMPLES + BLOCK, SAMPLES + 2 * BLOCK)));
  assert.equal(server.requests.length, before, 'the length is known now');
});

test('a start past the end of the file is silence, not an error', async () => {
  fakeServer();
  const store = new PcmStore('http://x.invalid');
  assert.ok(await store.ensure([{ mediaId: 'm 1', from: 30 * BLOCK, to: 31 * BLOCK }]));
  assert.ok(read(store, 30 * BLOCK, 100).l.every((v) => v === 0));
});

test('the cache stays within its memory limit and drops the least recently used', async () => {
  const server = fakeServer();
  const store = new PcmStore('http://x.invalid', 6 * BLOCK * 4);
  const one = (b: number) => [{ mediaId: 'm 1', from: b * BLOCK, to: (b + 1) * BLOCK }];
  for (let b = 0; b < 6; b++) await store.ensure(one(b));
  await store.ensure(one(0)); // used again: block 1 is now the oldest
  await store.ensure(one(10));
  assert.ok(store.size <= 6 * BLOCK * 4);
  const count = server.requests.length;
  await store.ensure(one(0));
  assert.equal(server.requests.length, count, 'block 0 was kept');
  await store.ensure(one(1));
  assert.equal(server.requests.length, count + 1, 'block 1 was dropped');
  for (let b = 0; b < 20; b++) await store.ensure(one(b));
  assert.ok(store.size <= 6 * BLOCK * 4);
});

test('a file that is not ready is silent, asked again later, and announced', async () => {
  const server = fakeServer();
  server.available = false;
  const store = new PcmStore('http://x.invalid');
  let recovered = 0;
  store.onRecovered = () => recovered++;
  const range = [{ mediaId: 'm 1', from: 0, to: 1000 }];
  assert.equal(await store.ensure(range), false);
  assert.equal(store.source('m 1', 1), null);
  assert.deepEqual(store.waiting(), ['m 1']);
  assert.equal(await store.ensure(range), false);
  assert.equal(server.requests.length, 1, 'not hammered');
  assert.equal(await store.probe('m 1'), false);
  server.available = true;
  assert.equal(await store.probe('m 1'), true);
  assert.equal(recovered, 1);
  assert.ok(await store.ensure(range));
  check(store, 0, 1000);
  // forget drops the data
  store.forget('m 1');
  assert.equal(store.size, 0);
});

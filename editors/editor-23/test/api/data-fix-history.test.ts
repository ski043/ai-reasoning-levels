// Version history, "recently deleted" and the exports of deleted projects, over HTTP, also
// across a restart of the server.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { make, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('data-fix-history');
const dataDir = path.join(work.dir, 'data');
let server: Server;

before(async () => {
  server = await startServer(dataDir);
});
after(async () => {
  await server?.stop();
  work.remove();
});

const title = (text: string) => ({ id: 't1', text, start: 0, end: 1, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' });
const from = (name: string) => ({ 'x-reelsmith-window': name });

async function create(over: Record<string, unknown> = {}, headers = from('a')) {
  const made = await server.request('POST', '/api/projects', { body: projectBody(over), headers });
  assert.equal(made.status, 201, made.body.toString());
  return made.json;
}
async function put(project: Record<string, unknown>, headers = from('a')) {
  const saved = await server.request('PUT', `/api/projects/${project.id}`, { body: project, headers });
  assert.equal(saved.status, 200, saved.body.toString());
  return saved.json;
}
const versions = async (id: string): Promise<any[]> => (await server.request('GET', `/api/projects/${id}/versions`)).json.versions;
const version = async (id: string, seq: number) => (await server.request('GET', `/api/projects/${id}/versions/${seq}`)).json;

test('earlier states of a project are kept and survive a restart', async () => {
  const first = await create({ name: 'history', titles: [title('one')] });
  const second = await put({ ...first, titles: [title('two')] });
  const third = await put({ ...second, titles: [title('three')] }, from('b'));

  let list = await versions(third.id);
  assert.deepEqual(list.map((v) => v.reason), ['other-window', 'auto'], 'another window saving keeps what it replaces');
  assert.equal((await version(third.id, list[0].id)).project.titles[0].text, 'two');
  const oldest = await version(third.id, list[1].id);
  assert.equal(oldest.project.titles[0].text, 'one');
  assert.equal(oldest.project.version, third.version, 'ready to be saved back');

  const named = await server.request('POST', `/api/projects/${third.id}/versions`, { body: { label: 'keep me' } });
  assert.equal(named.status, 201);

  await server.stop();
  server = await startServer(dataDir);
  list = await versions(third.id);
  assert.equal(list.length, 3);
  assert.equal(list.find((v) => v.label === 'keep me').reason, 'named');

  // restoring is an ordinary save: the state it replaces can still be reached
  const restored = await put({ ...oldest.project }, from('c'));
  assert.equal(restored.titles[0].text, 'one');
  const texts = await Promise.all((await versions(third.id)).map(async (v) => (await version(third.id, v.id)).project.titles[0].text));
  assert.ok(texts.includes('three'));
});

test('a save that takes much away keeps the state before it', async () => {
  const clips = Array.from({ length: 6 }, (_, i) => ({ ...title(`t${i}`), id: `t${i}`, start: i, end: i + 1 }));
  const p = await create({ name: 'big change', titles: clips });
  const q = await put({ ...p, name: 'big change, renamed' }); // the first change
  const before = (await versions(p.id)).length;
  const r = await put({ ...q, name: 'small' }); // small, and soon after: not kept
  assert.equal((await versions(p.id)).length, before);
  await put({ ...r, titles: [] });
  const list = await versions(p.id);
  assert.equal(list.length, before + 1);
  assert.equal((await version(p.id, list[0].id)).project.titles.length, 6);
});

test('what is about to be replaced by a restore is kept, although it is the saved state', async () => {
  const p = await create({ name: 'before restore', titles: [title('one')] });
  const q = await put({ ...p, titles: [title('two')] });
  const r = await put({ ...q, titles: [title('three')] }); // a small change: not in the history by itself
  const kept = await server.request('POST', `/api/projects/${r.id}/versions`, { body: { reason: 'before-restore' } });
  assert.equal(kept.status, 201, kept.body.toString());
  const newestFirst = await versions(r.id);
  assert.equal(newestFirst[0].reason, 'before-restore');
  assert.equal((await version(r.id, newestFirst[0].id)).project.titles[0].text, 'three');
  // once is enough
  assert.equal((await server.request('POST', `/api/projects/${r.id}/versions`, { body: { reason: 'before-restore' } })).status, 200);
  // and a leftover that says nothing new is not worth an entry
  const nothing = await server.request('POST', `/api/projects/${p.id}/versions`, { body: { project: { ...r }, reason: 'recovered' } });
  assert.equal(nothing.json.added, false);
});

test('a deleted project is gone for the API but can be brought back', async () => {
  const media = await server.add(await make(work.dir, 'photo.jpg'));
  await server.ready(media.id);
  const clip = { id: 'c1', mediaId: media.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 };
  const p = await create({ name: 'throw away', clips: [clip] });
  await put({ ...p, name: 'thrown away' });

  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 204);
  assert.equal((await server.request('GET', `/api/projects/${p.id}`)).status, 404);
  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 404);
  assert.ok((await server.request('GET', '/api/projects')).json.projects.every((x: any) => x.id !== p.id));
  const bin = (await server.request('GET', '/api/deleted-projects')).json.projects;
  assert.equal(bin.find((x: any) => x.id === p.id).name, 'thrown away');
  // work that was not saved in time can still be put beside it
  const late = await server.request('POST', `/api/projects/${p.id}/versions`, { body: { project: { ...p, name: 'typed too late' }, reason: 'recovered' } });
  assert.equal(late.status, 201, late.body.toString());

  const back = await server.request('POST', `/api/deleted-projects/${p.id}/restore`);
  assert.equal(back.status, 200);
  assert.equal(back.json.name, 'thrown away');
  assert.ok((await versions(p.id)).length >= 2);

  // media used only by deleted projects can be deleted
  assert.equal((await server.request('DELETE', `/api/media/${media.id}`)).status, 409);
  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/media/${media.id}`)).status, 204);
  assert.equal((await server.request('DELETE', `/api/deleted-projects/${p.id}`)).status, 204);
  assert.equal((await server.request('POST', `/api/deleted-projects/${p.id}/restore`)).status, 404);
  assert.equal((await server.request('GET', `/api/projects/${p.id}/versions`)).status, 404);
});

test('the list of exports says which project each one is from, also after it is deleted', async () => {
  const p = await create({ name: 'to export', width: 320, height: 180, titles: [title('hi')] });
  const started = await server.request('POST', `/api/projects/${p.id}/exports`);
  assert.equal(started.status, 202, started.body.toString());
  let info = started.json;
  for (let i = 0; i < 600 && info.status !== 'done'; i++) {
    assert.notEqual(info.status, 'error', info.error);
    await sleep(100);
    info = (await server.request('GET', `/api/exports/${info.id}`)).json;
  }
  assert.equal((await server.request('DELETE', `/api/projects/${p.id}`)).status, 204);
  const listed = (await server.request('GET', '/api/exports')).json.exports.find((e: any) => e.id === info.id);
  assert.equal(listed.projectName, 'to export');
  assert.equal(listed.projectDeleted, true);
  assert.equal((await server.request('GET', `/api/exports/${info.id}/file`)).status, 200);
});

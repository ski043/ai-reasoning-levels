import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { MediaItem, Project, Saved } from '../../shared/model/types.ts';
import { App, clipOf } from '../lib/app.ts';

/** Designs, looks and caption styles that are there in every project. */

const app = new App();
let logo: MediaItem;
before(async () => { await app.start(); logo = await app.upload('picture.png', 'logo.png'); });
after(() => app.stop());

const body = (more: Record<string, unknown> = {}) => ({ name: '', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...more });
const title = { id: 't', text: 'Hello', start: 0, end: 2, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' };
const list = async () => (await app.call<{ saved: Saved[] }>('GET', '/api/saved')).body.saved;

test('they can be saved, renamed and deleted', async () => {
  assert.deepEqual(await list(), []);
  const made = await app.call<Saved>('POST', '/api/saved', { kind: 'design', name: '  Name plate ', project: body({ titles: [title], id: 'x', version: 4 }) });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.kind, made.body.name, made.body.project.titles[0].text], ['design', 'Name plate', 'Hello']);
  assert.equal('version' in made.body.project, false);
  assert.deepEqual(await list(), [made.body]);
  const named = await app.call<Saved>('PATCH', `/api/saved/${made.body.id}`, { name: 'Host' });
  assert.deepEqual([named.status, named.body.name], [200, 'Host']);
  assert.equal((await app.call('DELETE', `/api/saved/${made.body.id}`)).status, 204);
  assert.deepEqual(await list(), []);
  for (const [method, sent] of [['PATCH', { name: 'x' }], ['DELETE', undefined]] as const) {
    const gone = await app.call(method, `/api/saved/${made.body.id}`, sent);
    assert.equal(gone.status, 404);
    assert.equal(typeof gone.body.error, 'string');
  }
});

test('what cannot be used is refused', async () => {
  const look = { id: 'look', start: 0, end: 4 };
  for (const [what, sent] of Object.entries({
    'no name': { kind: 'design', name: ' ', project: body({ titles: [title] }) },
    'another kind': { kind: 'toString', name: 'x', project: body({ titles: [title] }) },
    'no project': { kind: 'design', name: 'x' },
    'a broken title': { kind: 'design', name: 'x', project: body({ titles: [{ ...title, end: 0 }] }) },
    'a missing file': { kind: 'design', name: 'x', project: body({ overlays: [{ ...clipOf(logo.id, 'c', 0, 0, 2), mediaId: 'nothing' }] }) },
    'nothing in it': { kind: 'design', name: 'x', project: body() },
    'captions without a style': { kind: 'caption', name: 'x', project: body({ captions: { cues: [] } }) },
    'two looks': { kind: 'look', name: 'x', project: body({ adjustments: [look, { ...look, id: 'b' }] }) },
    'no object': 'hello',
  })) {
    const reply = await app.call('POST', '/api/saved', sent);
    assert.equal(reply.status, 400, `${what}: ${JSON.stringify(reply.body)}`);
    assert.ok((reply.body.error as string).length > 8, what);
  }
  assert.deepEqual(await list(), []);
});

test('a file in a design is not deleted, and everything survives a power cut', async () => {
  const made = await app.call<Saved>('POST', '/api/saved', { kind: 'design', name: 'Corner logo', project: body({ overlays: [{ ...clipOf(logo.id, 'c', 0, 0, 3), scale: 0.1 }] }) });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const refused = await app.call('DELETE', `/api/media/${logo.id}`);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error as string, /Corner logo/);
  await app.halt('SIGKILL');
  await app.start();
  assert.deepEqual(await list(), [made.body]);
  // A project knows nothing about it.
  const p = await app.call<Project>('POST', '/api/projects', body({ name: 'P' }));
  assert.equal((await app.call('DELETE', `/api/projects/${p.body.id}`)).status, 204);
  assert.equal((await app.call('DELETE', `/api/saved/${made.body.id}`)).status, 204);
  assert.equal((await app.call('DELETE', `/api/media/${logo.id}`)).status, 204);
});

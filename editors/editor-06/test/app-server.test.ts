// What the server does for the screens around the editor: bringing projects back, pictures the browser may keep, file names.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as ops from '../src/client/edit/ops';
import type { MediaItem, Project } from '../src/shared/types';
import { api, project } from './helpers/api';
import { startServer, type TestServer } from './helpers/server';

let server: TestServer, call: ReturnType<typeof api>;
beforeAll(async () => { server = await startServer(); call = api(server.url); });
afterAll(() => server?.stop());

describe('a deleted project', () => {
  it('comes back with its versions, and everybody hears of it', async () => {
    const made = await call.create(project({ name: 'One', titles: [{ text: 'first' }] }));
    const saved = (await call.put(`/api/projects/${made.id}`, { ...made, name: 'Two' })).body;
    expect((await call.del(`/api/projects/${made.id}`)).status).toBe(204);
    expect((await call.get(`/api/projects/${made.id}`)).status).toBe(404);
    expect((await call.get(`/api/projects/${made.id}/versions`)).status).toBe(404);

    const events = await fetch(`${server.url}/api/events`), reader = events.body!.getReader();
    const back = await call.post(`/api/projects/${made.id}/restore`);
    expect(back).toMatchObject({ status: 200, body: { id: made.id, name: 'Two', version: saved.version } });
    let heard = '';
    while (!heard.includes('event: project\n')) heard += new TextDecoder().decode((await reader.read()).value);
    expect(heard).toContain(made.id);
    await reader.cancel();
    const { versions } = (await call.get(`/api/projects/${made.id}/versions`)).body;
    expect(versions.map((v: { name: string }) => v.name)).toEqual(['Two', 'One']);
    // Saving goes on where it was, and asking twice does no harm.
    expect((await call.put(`/api/projects/${made.id}`, { ...back.body, name: 'Three' })).status).toBe(200);
    expect((await call.post(`/api/projects/${made.id}/restore`)).body.name).toBe('Three');
  });
  it('that never was cannot come back', async () => {
    expect((await call.post('/api/projects/nothing/restore')).status).toBe(404);
  });
});

it('a picture of the present version may be kept by the browser, others not', async () => {
  const p = await call.create(project({ titles: [{ text: 'Hi', end: 2 }] }));
  const cache = async (query: string) => (await call.get(`/api/projects/${p.id}/frame?t=1&h=90${query}`)).headers.get('cache-control');
  expect(await cache('')).toBe('no-store');
  expect(await cache(`&v=${p.version}`)).toContain('immutable');
  expect(await cache(`&v=${p.version + 1}`)).toBe('no-store');
});

it('an export can have a name of its own', async () => {
  const p = await call.create(project({ name: 'Project', width: 128, height: 72, titles: [{ text: 'Hi', end: 0.2 }] }));
  const job = await call.export(p.id, { quality: 'draft', name: 'Déjà vu' });
  expect(job).toMatchObject({ status: 'done', options: { name: 'Déjà vu' } });
  const head = (await fetch(`${server.url}/api/exports/${job.id}/file?download=1`)).headers.get('content-disposition')!;
  expect(head).toContain(encodeURIComponent('Déjà vu.mp4'));
  expect((await call.post(`/api/projects/${p.id}/exports`, { name: 5 })).status).toBe(400);
});

it('new pictures and titles last as long as the preferences say', () => {
  const empty: Project = { ...project(), id: 'p', version: 1 }, photo = { id: 'P', name: 'p.jpg', type: 'image', duration: null, width: 800, height: 600, hasAudio: false, fps: null, previewFps: null } as MediaItem;
  const ctx: ops.Ctx = { media: () => photo, magnet: true, imageLength: 7, titleLength: 2 };
  const { project: a } = ops.addMedia(empty, ctx, { mediaIds: ['P'] }), { project: b } = ops.addTitle(empty, ctx, { time: 1, props: { text: 'x' } });
  expect(a.clips[0].out - a.clips[0].in).toBeCloseTo(7);
  expect([b.titles[0].start, b.titles[0].end]).toEqual([1, 3]);
});

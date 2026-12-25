// A server whose data disk is completely full still starts, so that files and projects can be
// deleted from inside the editor to make room. The full disk is a small disk image (macOS).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import { ffmpeg, projectBody, scratch, sleep, startServer } from './helpers.ts';
import type { Server } from './helpers.ts';

const work = scratch('data-fix-disk');
const image = path.join(work.dir, 'disk.dmg');
const mount = path.join(work.dir, 'mnt');
const hdiutil = (...args: string[]) => execFileSync('hdiutil', args, { stdio: 'ignore' });

let mounted = false;
let skip: string | false = process.platform === 'darwin' ? false : 'needs a disk image (macOS)';
if (!skip) {
  try {
    mkdirSync(mount);
    hdiutil('create', '-size', '80m', '-fs', 'HFS+', '-volname', 'reelsmith-full', image);
    hdiutil('attach', image, '-mountpoint', mount, '-nobrowse');
    mounted = true;
  } catch {
    skip = 'cannot make a disk image here';
  }
}

let server: Server | undefined;
after(async () => {
  await server?.stop();
  if (mounted) hdiutil('detach', mount, '-force');
  work.remove();
});

/** takes every last byte of the volume */
function fill(file: string): void {
  const block = Buffer.alloc(1 << 20, 7);
  const fd = openSync(file, 'a');
  for (let size = block.length; size >= 1;) {
    try {
      writeSync(fd, block, 0, size);
    } catch {
      size = Math.floor(size / 2);
    }
  }
  closeSync(fd);
}

for (const how of ['SIGTERM', 'SIGKILL'] as const) {
  test(`with no room left the server still starts and things can be deleted (stopped by ${how})`, { skip }, async () => {
    const data = path.join(mount, 'data');
    const filler = path.join(mount, 'filler');
    rmSync(data, { recursive: true, force: true });
    server = await startServer(data);
    const sound = path.join(work.dir, 'long.wav'); // some megabytes, to be freed later
    await ffmpeg(['-f', 'lavfi', '-i', 'sine=duration=60', sound]);
    const media = await server.add(sound);
    await server.ready(media.id);
    const made = await server.request('POST', '/api/projects', { body: projectBody() });
    assert.equal(made.status, 201);
    await sleep(500);
    await server.stop(how);
    fill(filler);

    server = await startServer(data); // rejects when it exits instead
    assert.equal((await server.request('GET', '/api/projects')).status, 200);
    const rename = () => server!.request('PUT', `/api/projects/${made.json.id}`, { body: { ...made.json, name: 'renamed on a full disk' } });
    const full = await rename();
    assert.ok(full.status === 200 || full.status === 507, `a save says plainly when there is no room: ${full.body.toString()}`);
    assert.equal((await server.request('DELETE', `/api/media/${media.id}`)).status, 204);
    if (full.status === 507) assert.equal((await rename()).status, 200, 'and works once something was deleted');
    assert.equal((await server.request('DELETE', `/api/projects/${made.json.id}`)).status, 204);
    await server.stop();
    server = undefined;
    rmSync(filler, { force: true });
  });
}

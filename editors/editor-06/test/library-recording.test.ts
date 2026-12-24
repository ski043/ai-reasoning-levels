// Recordings are never lost: in a real browser that is loaded again, killed, out of disk space, or whose microphone or
// camera is unplugged.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it, type ExpectStatic } from 'vitest';
import type { MediaItem } from '../src/shared/types';
import { startWorld, type Editor, type World } from './library/page';

let w: World;
beforeAll(async () => { w = await startWorld(); });
afterAll(async () => { await w?.stop(); });

const until = <T>(expect: ExpectStatic, look: () => T) => expect.poll(look, { timeout: 25_000 });
const uploads = '**/api/media?*';
/** Loudest sample in dB, as ffmpeg hears it. */
async function loudest(e: Editor, m: MediaItem): Promise<number> {
  const path = join(tmpdir(), `rushes-${process.pid}-${m.id}`), data = await e.page.evaluate(async (id) => [...new Uint8Array(await (await fetch(`/api/media/${id}/file`)).arrayBuffer())], m.id);
  execFileSync('dd', [`of=${path}`], { input: Buffer.from(data), stdio: ['pipe', 'ignore', 'ignore'] });
  const said = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "$0" -af volumedetect -f null - 2>&1`, path], { encoding: 'utf8' });
  rmSync(path);
  return Number(/max_volume: (-?[\d.]+) dB/.exec(said)?.[1] ?? NaN);
}
/** The questions the page asks before it is left. All are answered with "Leave". */
function questions(e: Editor): string[] {
  const asked: string[] = [];
  e.page.on('dialog', (d) => { asked.push(d.type()); void d.accept(); });
  return asked;
}
const offer = (e: Editor) => e.page.getByRole('region', { name: 'Recording that was not saved' });
/** Unplugs the newest microphone or camera. */
const unplug = (e: Editor, kind: 'audio' | 'video') => e.page.evaluate((k) => { const t = window.fakeTracks.filter((x) => x.kind === k).at(-1)!; t.stop(); t.dispatchEvent(new Event('ended')); }, kind);
/** Parts of recordings in the browser's own storage. */
const storedParts = (e: Editor) => e.page.evaluate(() => new Promise<number>((resolve) => {
  const open = indexedDB.open('rushes-recordings', 1);
  open.onsuccess = () => { const all = open.result.transaction('parts').objectStore('parts').count(); all.onsuccess = () => { open.result.close(); resolve(all.result); }; };
}));
const recordedFor = (e: Editor, seconds: number) => e.page.waitForFunction((s) => Rushes.player.state.frame > (1 + s) * 30, seconds);
/** Voice-overs on the timeline, with their files. */
async function takes(e: Editor) {
  const files = await e.files();
  return (await e.project()).audio.filter((a) => a.id !== 'voice').map((a) => ({ start: a.start, file: files.find((m) => m.id === a.mediaId)! })).sort((a, b) => a.file.name.localeCompare(b.file.name));
}
async function startVoice(e: Editor): Promise<void> {
  await e.page.keyboard.press('r');
  await e.button('Stop').waitFor();
}

describe.concurrent('recordings', () => {
  it('a voice-over that a reload interrupts is asked about, offered again, and lands where it began', async ({ expect }) => {
    const e = await w.open(), asked = questions(e);
    await e.seek(1);
    await startVoice(e);
    await recordedFor(e, 2.5);
    await e.reload();
    expect(asked).toEqual(['beforeunload']);
    await until(expect, () => offer(e).textContent()).toMatch(/^A recording of 0:0[23] was not finished\.Voice-over/);
    await offer(e).getByRole('button', { name: 'Add it' }).click();
    await until(expect, async () => (await takes(e)).map((t) => [t.start, t.file.name])).toEqual([[1, expect.stringMatching(/^Voice-over \d+\.wav$/)]]);
    const [{ file }] = await takes(e);
    expect(file.duration).toBeGreaterThan(1.9);
    expect(await loudest(e, file)).toBeGreaterThan(-15);
    await until(expect, () => offer(e).count()).toBe(0);
    await e.reload();
    await e.page.waitForTimeout(500);
    expect([await offer(e).count(), asked, e.problems]).toEqual([0, ['beforeunload'], []]);
    await e.close();
  });

  it('a recording whose upload fails is kept until it is on the server or thrown away', async ({ expect }) => {
    const e = await w.open(), { page } = e, asked = questions(e), tray = page.getByRole('region', { name: 'Imports' });
    await page.route(uploads, (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 507, json: { error: 'The disk is full.' } }) : r.fallback()));
    await e.seek(1);
    await startVoice(e);
    await recordedFor(e, 1);
    await e.button('Stop').click();
    await until(expect, () => tray.getByRole('alert').textContent()).toContain('The disk is full');
    await e.reload();
    expect(asked).toEqual(['beforeunload']);
    await until(expect, () => offer(e).textContent()).toMatch(/was not saved/);
    // Still no room: it stays in the list of imports, and taken out there it is offered again.
    await offer(e).getByRole('button', { name: 'Add it' }).click();
    await until(expect, () => tray.getByRole('alert').textContent()).toContain('The disk is full');
    expect(await offer(e).count()).toBe(0);
    await tray.getByRole('button', { name: /^Dismiss ./ }).click();
    await offer(e).waitFor();
    await offer(e).getByRole('button', { name: 'Throw away' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Throw away' }).click();
    await until(expect, () => offer(e).count()).toBe(0);
    await e.reload();
    await page.waitForTimeout(500);
    expect([await offer(e).count(), asked.length, (await takes(e)).length]).toEqual([0, 1, 0]);
    // Another try that works ends the matter.
    await e.seek(1);
    await startVoice(e);
    await recordedFor(e, 1);
    await e.button('Stop').click();
    await tray.getByRole('alert').waitFor();
    await page.unroute(uploads);
    await tray.getByRole('button', { name: /^Try .* again$/ }).click();
    await until(expect, async () => (await takes(e)).map((t) => t.start)).toEqual([1]);
    await e.reload();
    await page.waitForTimeout(500);
    expect([await offer(e).count(), asked.length]).toEqual([0, 1]);
    await e.close();
  });

  it('a camera recording survives when the browser is killed, also into another project', async ({ expect }) => {
    const profile = mkdtempSync(join(tmpdir(), 'rushes-crash-'));
    try {
      const before = await w.open({ profile, project: { name: 'Garden' } });
      await before.panel('Record');
      await before.view('Camera');
      await before.button('Turn on the camera').click();
      await before.button('Record').click();
      await before.button('Stop').waitFor();
      // On a busy computer the pictures come out of the encoder much later than they went in.
      await until(expect, () => storedParts(before)).toBeGreaterThan(5);
      const gone = new Promise((resolve) => before.page.context().once('close', resolve));
      execFileSync('pkill', ['-KILL', '-f', `user-data-dir=${profile}`]);
      await gone;
      const e = await w.open({ profile });
      // Also without the library.
      await e.page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Media', exact: true }).click();
      await until(expect, () => offer(e).textContent()).toMatch(/^A recording of 0:\d\d was not finished\.Camera, made in “Garden”/);
      await offer(e).getByRole('button', { name: 'Add it' }).click();
      await e.tile('Camera').waitFor();
      const { id } = await e.project(), file = (await e.files()).find((m) => m.projectId === id)!;
      expect([file.type, file.hasAudio]).toEqual(['video', true]);
      // As long as what was stored, but for the last second.
      expect(file.duration).toBeGreaterThan(4);
      expect(await loudest(e, file)).toBeGreaterThan(-20);
      await e.close();
    } finally { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
  });

  it('a microphone that is unplugged ends the take, and the next one opens a microphone again', async ({ expect }) => {
    const e = await w.open();
    await e.seek(1);
    await startVoice(e);
    await recordedFor(e, 1.5);
    const opened = await e.page.evaluate(() => window.fakeTracks.length);
    await unplug(e, 'audio');
    await until(expect, () => e.lib.getByRole('alert').textContent()).toContain('What was recorded until then is kept.');
    await until(expect, async () => (await takes(e)).length).toBe(1);
    // Unplugged while nothing runs: only a message.
    await e.button('Try again').click();
    await until(expect, () => e.page.evaluate(() => window.fakeTracks.length)).toBe(opened + 1);
    await unplug(e, 'audio');
    await until(expect, () => e.lib.getByRole('alert').textContent()).toBe('The microphone was disconnected.Try again');
    await e.seek(1);
    await startVoice(e);
    expect(await e.page.evaluate(() => window.fakeTracks.length)).toBe(opened + 2);
    await recordedFor(e, 1.5);
    await e.page.keyboard.press('r');
    await until(expect, async () => (await takes(e)).map((t) => t.start)).toEqual([1, 1]);
    for (const { file } of await takes(e)) expect(await loudest(e, file)).toBeGreaterThan(-15);
    await e.close();
  });

  it('a camera that is unplugged ends the recording with what there is', async ({ expect }) => {
    const e = await w.open();
    await e.panel('Record');
    await e.view('Camera');
    await e.button('Turn on the camera').click();
    await e.button('Record').click();
    await e.button('Stop').waitFor();
    await e.page.waitForTimeout(2500);
    await unplug(e, 'video');
    await until(expect, () => e.lib.getByRole('alert').textContent()).toContain('The camera was disconnected. What was recorded until then is kept.');
    await e.button('Add to timeline').waitFor();
    const { id } = await e.project(), file = (await e.files()).find((m) => m.projectId === id)!;
    expect(file.duration).toBeGreaterThan(1.5);
    // Turned on again, it is a new one.
    await e.button('Try again').click();
    await e.button('Record').waitFor();
    expect(await e.lib.getByRole('alert').count()).toBe(0);
    expect(e.problems).toEqual([]);
    await e.close();
  });

  it('the camera ends with the screen, although it went on for a moment after sharing was stopped', async ({ expect }) => {
    const e = await w.open(), { 'red.mp4': screen, 'landscape.mp4': camera } = w.media;
    expect(camera.duration!).toBeGreaterThan(screen.duration! + 0.1);
    await e.panel('Record');
    await e.view('Screen');
    // Two files of known length in place of a take. A string, because the test runner would rewrite import().
    await e.page.evaluate(`import('/library/record/capture.ts').then((m) => m.useCapture.setState({ kind: 'screen', done: [{ kind: 'camera', mediaId: '${camera.id}' }, { kind: 'screen', mediaId: '${screen.id}' }] }))`);
    await e.button('Add to timeline').click();
    await until(expect, async () => (await e.project()).overlays?.length ?? 0).toBe(1);
    const { clips, overlays } = await e.project(), under = clips.at(-1)!, face = overlays![0];
    expect([under.mediaId, face.mediaId, face.start]).toEqual([screen.id, camera.id, under.start]);
    expect(face.out! - face.in!).toBeCloseTo(under.out - under.in, 5);
    expect(e.problems).toEqual([]);
    await e.close();
  });
});

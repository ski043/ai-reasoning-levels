import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, test } from 'node:test';
import type { MediaItem, Project } from '../../shared/model/types.ts';
import { MEDIA } from '../lib/app.ts';
import { App, clipOf, Editor, near, sleep } from './lib.ts';

/** Recording the voice, the camera and the screen, with made-up devices. A recording is never lost. */

const app = new App();
let ed: Editor;
let video: MediaItem;
let possible = true;

/** Runs in the page before the editor. A tone sounds every second, and the pictures move. */
function devices(): void {
  const picture = (w: number, h: number, colour: string): MediaStream => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = canvas.getContext('2d')!;
    let n = 0;
    const draw = () => { n++; g.fillStyle = colour; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect((n * 6) % w, h * 0.4, 80, 80); };
    draw();
    setInterval(draw, 33);
    return canvas.captureStream(30);
  };
  const sound = (pitch: number): MediaStream => {
    const context = new AudioContext();
    void context.resume();
    const tone = new OscillatorNode(context, { frequency: pitch });
    const gain = new GainNode(context, { gain: 0 });
    for (let i = 0; i < 100; i++) { gain.gain.setValueAtTime(0.4, context.currentTime + i); gain.gain.setValueAtTime(0, context.currentTime + i + 0.5); }
    const out = context.createMediaStreamDestination();
    tone.connect(gain).connect(out);
    tone.start();
    return out.stream;
  };
  // On the prototype: WebKit forgets what is set on the object itself.
  const devices = MediaDevices.prototype;
  devices.getUserMedia = async (q) => new MediaStream([...(q?.audio ? sound(440).getAudioTracks() : []), ...(q?.video ? picture(1280, 720, '#7a2f8f').getVideoTracks() : [])]);
  devices.getDisplayMedia = async () => new MediaStream([...picture(1600, 1000, '#1f6f5c').getVideoTracks(), ...sound(880).getAudioTracks()]);
  devices.enumerateDevices = async () => [];
}

/** How many recordings are waiting in the browser. */
const waiting = (): Promise<number> => ed.page.evaluate(() => new Promise<number>((resolve) => {
  const open = indexedDB.open('kerf-recordings', 1);
  open.onupgradeneeded = () => { open.transaction!.abort(); };
  open.onerror = () => resolve(0);
  open.onsuccess = () => {
    const all = open.result.transaction('heads').objectStore('heads').count();
    all.onsuccess = () => { open.result.close(); resolve(all.result); };
  };
}));
const library = async (): Promise<MediaItem[]> => ed.state<MediaItem[]>('[...s.media.values()]');
/** The file that is new in the library. */
async function arrived(known: readonly MediaItem[], ms: number): Promise<MediaItem> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const found = (await library()).find((m) => !known.some((k) => k.id === m.id)); if (found) return found; }
  throw new Error('nothing new is in the library');
}
const speak = async (seconds: number): Promise<void> => {
  await ed.keys('r');
  await ed.page.waitForSelector('.recorder.ready');
  await ed.keys('r');
  await ed.page.waitForSelector('.recorder.live');
  await sleep(seconds * 1000);
};
const show = (what: 'camera' | 'screen'): Promise<void> => ed.page.evaluate((kind) => (window as never as { kerf: { editor: { openDialog: (d: object) => void } } }).kerf.editor.openDialog({ kind: 'record', what: kind }), what);
const film = async (seconds: number): Promise<void> => {
  await ed.page.click('.sheet footer .btn:has-text("Record")');
  await ed.page.waitForSelector('.sheet footer .time');
  await sleep(seconds * 1000);
  await ed.page.click('.sheet footer .btn:has-text("Stop")');
  await ed.page.waitForSelector('.sheet .btn:has-text("Add to the timeline")');
};

before(async () => {
  await app.start();
  video = await app.upload('landscape.mp4');
  ed = await Editor.start(app);
  await ed.context.addInitScript(devices);
  possible = await ed.page.evaluate(() => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus'));
});
after(async () => { await ed.close(); await app.stop(); });
beforeEach(async (t) => {
  if (!possible) { (t as unknown as { skip: (why: string) => void }).skip('this browser cannot record without devices'); return; }
  const project = await app.create({ width: 1280, height: 720, clips: [clipOf(video.id, 'one', 0, 0, 10)] });
  await ed.go(`/?project=${project.id}`);
  await ed.keys('Shift+Z');
});
afterEach(() => ed.clean());

describe('recording', () => {
  test('a voice-over lies where the playhead was', async () => {
    await ed.seek(2);
    await speak(2.5);
    assert.ok(await waiting() === 1, 'it is kept in the browser while it runs');
    await ed.keys('r');
    await ed.page.waitForSelector('.recorder.done', { timeout: 15000 });
    const p = await ed.until('the voice', (q) => q.audio.length === 1);
    const [voice] = p.audio;
    assert.deepEqual([voice.start, voice.audio?.role, voice.name], [2, 'voice', 'Voice-over 1']);
    near(voice.out - voice.in, 2.5, 0.8, 'length');
    assert.ok(voice.in >= 0 && voice.in < 1.5, `begins at ${voice.in}`);
    assert.equal(await waiting(), 0, 'the server has it now');
    // Once more: the new one takes its place.
    await ed.page.click('.recorder .btn:has-text("Again")');
    await ed.page.waitForSelector('.recorder.live');
    await sleep(1200);
    await ed.keys('r');
    await ed.page.waitForSelector('.recorder.done', { timeout: 15000 });
    const again = await ed.until('another one', (q) => q.audio.length === 1 && q.audio[0].mediaId !== voice.mediaId);
    assert.equal(again.audio[0].start, 2);
    await ed.page.click('.recorder .btn:has-text("Done")');
  });

  test('after a reload in the middle, everything up to then is in the library', async () => {
    const before = await library();
    await speak(3.4);
    await ed.page.reload();
    await ed.ready();
    const media = await arrived(before, 15000);
    assert.match(media.name, /^Voice-over 1\./);
    assert.ok(media.duration! > 1.8 && media.duration! < 5, String(media.duration));
    await ed.page.waitForSelector('.toast:has-text("had not reached the server")');
    await sleep(300);
    assert.equal(await waiting(), 0);
  });

  test('when the server cannot take it, it is sent later', async () => {
    let refused = 0;
    await ed.page.route(/\/api\/media\?name=/, (route) => { refused++; return route.fulfill({ status: 500, json: { error: 'The disk is full.' } }); });
    await speak(1.5);
    await ed.keys('r');
    await ed.page.waitForSelector('.toast:has-text("is kept in this browser")');
    assert.ok(refused > 0);
    assert.equal(await waiting(), 1);
    await ed.keys('Escape');
    await ed.page.unroute(/\/api\/media\?name=/);
    await arrived(await library(), 25000);
    assert.equal(await waiting(), 0);
  });

  test('the camera goes onto the timeline, or into the library if the window is closed', async () => {
    await show('camera');
    await film(2);
    await ed.shot('recorded');
    await ed.page.click('.sheet .btn:has-text("Add to the timeline")');
    const p = await ed.until('the recording', (q) => q.clips.length === 2, 15000);
    const media = (await library()).find((m) => m.id === p.clips[1].mediaId)!;
    assert.deepEqual([media.width, media.height, media.hasAudio, p.clips[1].start], [1280, 720, true, 10]);
    near(media.duration!, 2, 0.8);
    const count = (await library()).length;
    await show('camera');
    await film(1.2);
    await ed.keys('Escape');
    await ed.page.waitForSelector('.toast:has-text("in your library")', { timeout: 15000 });
    assert.equal((await library()).length, count + 1);
    assert.equal((await ed.doc()).clips.length, 2);
    // Only what is thrown away is gone.
    await show('camera');
    await film(1.2);
    await ed.page.click('.sheet .btn:has-text("Again")');
    await ed.page.waitForSelector('.sheet .btn:has-text("Record")');
    await sleep(200);
    assert.equal(await waiting(), 0);
    await ed.keys('Escape');
    assert.equal(await ed.page.locator('.sheet').count(), 0);
  });

  test('the screen with the camera in its corner', async () => {
    await show('screen');
    await ed.page.click('[aria-label="Camera in the corner"]');
    await ed.page.click('.sheet .btn:has-text("Choose a screen")');
    await ed.page.waitForSelector('.cornercam video');
    await film(2);
    await ed.page.click('.sheet .btn:has-text("Add to the timeline")');
    const p: Project = await ed.until('both', (q) => q.clips.length === 2 && q.overlays?.length === 1, 30000);
    const [over] = p.overlays!;
    assert.equal(over.start, p.clips[1].start);
    assert.ok(over.scale! < 0.3 && over.x! > 0.7 && over.y! > 0.7, JSON.stringify(over));
    const sizes = [p.clips[1], over].map((c) => c.mediaId);
    assert.deepEqual((await library()).filter((m) => sizes.includes(m.id)).map((m) => m.width).sort(), [1280, 1600]);
  });

  test('a file whose import was cut off by a reload is named', async () => {
    await ed.page.route(/\/api\/media\?name=/, () => undefined);
    const chooser = ed.page.waitForEvent('filechooser');
    await ed.page.click('.panel .btn:has-text("Import")');
    await (await chooser).setFiles(path.join(MEDIA, 'photo.jpg'));
    await ed.page.waitForSelector('.uploads');
    await ed.page.reload();
    await ed.ready();
    await ed.page.waitForSelector('.toast:has-text("“photo.jpg” was still being imported")');
    await ed.page.unroute(/\/api\/media\?name=/);
    await ed.page.reload();
    await ed.ready();
    await sleep(200);
    assert.equal(await ed.page.locator('.toast').count(), 0, 'told once');
  });
});

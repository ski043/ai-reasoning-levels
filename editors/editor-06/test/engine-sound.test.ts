// The sound of the preview, recorded in the browser right before the loudspeaker: the same samples as the export mixes,
// in step with the picture, undisturbed by a busy page, and quick to follow changes.
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Mixer } from '@shared/audio';
import { compileProject } from '@shared/timing';
import type { MediaItem, Project } from '@shared/types';
import { db, frequency, peak, readerOf, rms, type Files } from './audio-helpers';
import { launchChrome, openEngine, serveEngine, type Harness } from './engine/open';
import { dir, fixtures } from './fixtures.mjs';
import { api, project } from './helpers/api';
import { sourceCodes } from './helpers/frames';
import { startServer, type TestServer } from './helpers/server';

const RATE = 48_000;
fixtures();
let server: TestServer, harness: Harness, chrome: Browser, page: Page, codes: number[];
let song: Project, tone: Project;
const items = new Map<string, MediaItem>(), files: Files = {};

beforeAll(async () => {
  server = await startServer();
  const a = api(server.url);
  [harness, chrome] = await Promise.all([serveEngine(server.url), launchChrome()]);
  const [video, voice, beat, flat] = await Promise.all(['landscape.mp4', 'voice.m4a', 'beat.wav', 'tone.wav'].map((f) => a.upload(dir + f).then((m) => a.prepared(m.id, 120_000))));
  for (const m of [video, voice, beat, flat]) {
    items.set(m.id, m);
    files[m.id] = new Int16Array(await (await fetch(`${server.url}/api/media/${m.id}/audio`)).arrayBuffer());
  }
  const sound = { volume: 1, fadeIn: 0, fadeOut: 0 };
  song = await a.create(project({
    clips: [{ mediaId: video.id, start: 0, in: 1, out: 5, volume: 0.5 }, { mediaId: video.id, start: 4, in: 8, out: 12, volume: 0.5, audioFx: { reverb: 0.4, bass: 4 } }],
    audio: [{ ...sound, id: 'v', mediaId: voice.id, start: 0.5, in: 1, out: 7, pan: 0.4, speed: 1.25 }, { ...sound, id: 'b', mediaId: beat.id, start: 0, in: 0, out: 8, volume: 0.6, fadeIn: 1 }],
  }));
  tone = await a.create(project({ clips: [{ mediaId: video.id, start: 0, in: 0, out: 10, muted: true }], audio: [{ ...sound, id: 't', mediaId: flat.id, start: 0, in: 0, out: 10 }] }));
  codes = await sourceCodes(dir + 'landscape.mp4', 30, 360);
  page = await openEngine(chrome, harness.url, song.id);
  // The recorder is ready a moment after the player opened the sound device.
  await page.evaluate('(async () => { player.play(); await wait(1200); player.pause(); await wait(300); })()');
}, 240_000);
afterAll(async () => { await chrome?.close(); await harness?.close(); await server?.stop(); });

interface Look { at: number; frame: number; code: number }
interface Tape { left: Float32Array; right: Float32Array; /** performance.now() when the first sample is heard. */ heardAt: number; looks: Look[]; marks: number[] }

/** Runs `script` in the page while recording. It can note times with mark() and return what watch() saw. */
async function record(script: string): Promise<Tape> {
  const r = await page.evaluate(`(async () => {
    const marks = [], mark = () => marks.push(performance.now());
    player.pause();
    await wait(150);
    startTape();
    const looks = await (async () => { ${script} })() ?? [];
    return { ...stopTape(), looks, marks };
  })()`) as { left: string; right: string; heardAt: number; looks: Look[]; marks: number[] };
  const samples = (s: string) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  return { ...r, left: samples(r.left), right: samples(r.right) };
}
const open = (p: Project) => page.evaluate(`session.openProject('${p.id}').then(() => player.settled())`);
const firstSound = (x: Float32Array) => x.findIndex((v) => v !== 0);

/** What the export mixes for these stretches of the timeline, one after the other. */
function exported(p: Project, stretches: [from: number, count: number][]) {
  const mixer = new Mixer(compileProject(p), (id) => items.get(id)), total = stretches.reduce((n, [, count]) => n + count, 0);
  const left = new Float32Array(total), right = new Float32Array(total);
  let at = 0;
  for (const [from, count] of stretches) { mixer.render(from, count, readerOf(files), left.subarray(at, at + count), right.subarray(at, at + count)); at += count; }
  return { left, right };
}
/** Where `want` begins on the tape. The first 2 ms are faded in and do not count. */
function find(tape: Tape, want: { left: Float32Array; right: Float32Array }): number {
  const near = firstSound(tape.left), same = (at: number) => { for (let i = 96; i < 2000; i++) if (tape.left[at + i] !== want.left[i]) return false; return true; };
  for (let at = Math.max(0, near - 2000); at <= near; at++) if (same(at)) return at;
  return -1;
}
/** Samples from 96 on that are the same, until the first that is not. */
function sameUntil(tape: Tape, at: number, want: { left: Float32Array; right: Float32Array }): number {
  for (let i = 96; i < want.left.length; i++) if (tape.left[at + i] !== want.left[i] || tape.right[at + i] !== want.right[i]) return i;
  return want.left.length;
}
const steepest = (x: Float32Array) => { let most = 0; for (let i = 1; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1])); return most; };

describe('the sound of the preview', () => {
  it('is sample for sample what the export mixes, and in step with the picture', async () => {
    const tape = await record('await go(37); return watch(4000);'), from = Math.round((37 / 30) * RATE);
    const want = exported(song, [[from, 3.5 * RATE]]), at = find(tape, want);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(sameUntil(tape, at, want)).toBe(want.left.length);
    // When each frame came on screen (one refresh after it was drawn), against when its first sample was heard.
    const start = tape.heardAt + (at / RATE) * 1000, off: number[] = [];
    let last = -1;
    for (const look of tape.looks) {
      if (look.frame === last || look.frame <= 38) { last = look.frame; continue; }
      last = look.frame;
      const time = look.frame / 30;
      expect(codes[Math.floor((time < 4 ? time + 1 : time + 4) * 30 + 0.001)]).toBe(look.code);
      off.push(look.at + 16 - (start + (time - 37 / 30) * 1000));
    }
    off.sort((x, y) => x - y);
    console.log(`picture after sound: median ${off[off.length >> 1].toFixed(1)} ms, from ${off[0].toFixed(1)} to ${off.at(-1)!.toFixed(1)} ms, ${off.length} frames`);
    expect(off.length).toBeGreaterThan(100);
    expect(Math.abs(off[off.length >> 1])).toBeLessThan(25);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(45);
    expect(off[0]).toBeGreaterThan(-25);
  });

  it('goes on while the page is busy', async () => {
    const tape = await record(`await go(37); player.play();
      for (let i = 0; i < 6; i++) { await wait(200); for (const t = performance.now(); performance.now() - t < 220;); }
      player.pause(); await wait(100);`);
    const want = exported(song, [[Math.round((37 / 30) * RATE), 2 * RATE]]), at = find(tape, want);
    expect(sameUntil(tape, at, want)).toBe(want.left.length);
  });

  it('repeats a range without a gap', async () => {
    const tape = await record('player.set({ loop: true }); player.setRange({ start: 60, end: 75 }); await go(60); player.play(); await wait(1900); player.pause(); player.set({ loop: false }); player.setRange(null); await wait(100);');
    const half = 0.5 * RATE, want = exported(song, [[2 * RATE, half], [2 * RATE, half], [2 * RATE, half]]), at = find(tape, want);
    expect(sameUntil(tape, at, want)).toBe(want.left.length);
  });

  it('starts at once and stops at once, without clicks', async () => {
    await open(tone);
    const tape = await record('await go(60); await wait(400); mark(); player.play(); await wait(700); mark(); player.pause(); await wait(400);');
    const begin = firstSound(tape.left), end = tape.left.findLastIndex((v) => v !== 0);
    const started = tape.heardAt + (begin / RATE) * 1000 - tape.marks[0], stopped = tape.heardAt + (end / RATE) * 1000 - tape.marks[1];
    console.log(`sound begins ${started.toFixed(0)} ms after the key press and ends ${stopped.toFixed(0)} ms after it`);
    expect(started).toBeLessThan(250);
    expect(stopped).toBeLessThan(200);
    // A tone of 440 Hz this loud (0.177) rises by 0.0102 per sample.
    expect(steepest(tape.left)).toBeLessThan(0.014);
  });

  it('follows the volume slider within 200 ms and without clicks', async () => {
    const tape = await record(`await go(30); player.play(); await wait(600); mark();
      store.commit('Change volume', (p) => ({ ...p, audio: p.audio.map((a) => ({ ...a, volume: 0.25 })) }));
      await wait(700); player.pause(); await wait(100); store.undo();`);
    const sampleAt = (ms: number) => Math.round(((ms - tape.heardAt) / 1000) * RATE), change = sampleAt(tape.marks[0]);
    const before = rms(tape.left, change - 9600, change), after = rms(tape.left, change + 0.4 * RATE, change + 0.6 * RATE);
    expect(db(after / before)).toBeCloseTo(-12, 0);
    let heard = change;
    while (heard < change + RATE && rms(tape.left, heard, heard + 480) > before * 0.5) heard += 48;
    console.log(`a change is heard after ${((heard - change) / 48).toFixed(0)} ms`);
    expect((heard - change) / RATE).toBeLessThan(0.23);
    expect(steepest(tape.left)).toBeLessThan(0.014);
  });

  it('is an octave higher at double speed and silent beyond and backwards', async () => {
    const twice = await record('await go(30); player.play(2); await wait(900); player.pause(); await wait(100);');
    const begin = firstSound(twice.left);
    expect(frequency(twice.left, begin + 4800, begin + 28_800)).toBeCloseTo(880, 0);
    expect(steepest(twice.left)).toBeLessThan(0.04);
    for (const rate of [4, -1]) {
      const none = await record(`await go(100); await wait(200); startTape(); player.play(${rate}); await wait(500); player.pause();`);
      expect(peak(none.left)).toBe(0);
    }
  });

  it('can be heard in short pieces while scrubbing', async () => {
    const tape = await record(`await go(100); await wait(300);
      for (let i = 0; i < 12; i++) { player.seek(100 + i * 4, { scrub: true }); await wait(40); }
      await wait(400);`);
    const begin = firstSound(tape.left), end = tape.left.findLastIndex((v) => v !== 0);
    expect(peak(tape.left)).toBeGreaterThan(0.1);
    expect((end - begin) / RATE).toBeGreaterThan(0.3);
    expect((end - begin) / RATE).toBeLessThan(0.75);
    expect(steepest(tape.left)).toBeLessThan(0.04);
  });

  it('has a monitoring volume, mute and meters', async () => {
    const levels = 'await wait(300); levels.push(player.levels());';
    const tape = await record(`const levels = []; await go(30); player.play(); await wait(200); ${levels}
      player.set({ volume: 0.5 }); ${levels} mark(); player.set({ muted: true }); ${levels} mark(); await wait(100); player.pause(); player.set({ muted: false, volume: 1 }); await wait(300); levels.push(player.levels()); window.levels = levels;`);
    const levelsSeen = await page.evaluate('levels') as { peakL: number; peakR: number; rmsL: number; rmsR: number }[];
    for (const l of levelsSeen.slice(0, 3)) {
      expect(l.peakL).toBeCloseTo(0.177, 2); expect(l.peakR).toBeCloseTo(0.177, 2);
      expect(l.rmsL).toBeCloseTo(0.125, 2); expect(l.rmsR).toBeCloseTo(0.125, 2);
    }
    expect(levelsSeen[3].peakL).toBe(0);
    const at = (ms: number) => ((ms - tape.heardAt) / 1000) * RATE;
    expect(peak(tape.left, at(tape.marks[0]) - 4800, at(tape.marks[0]))).toBeCloseTo(0.0885, 2);
    expect(peak(tape.left, at(tape.marks[1]) - 2400, at(tape.marks[1]))).toBeLessThan(0.001);
  });

  it('begins as soon as the sound of a file is prepared, while playing', async () => {
    const id = tone.audio[0].mediaId, setAudio = (audio: string) => `store.useEditor.setState((s) => ({ media: { ...s.media, '${id}': { ...s.media['${id}'], derived: { ...s.media['${id}'].derived, audio: '${audio}' } } } }));`;
    const tape = await record(`${setAudio('pending')} await go(0); player.play(); await wait(500); mark(); ${setAudio('ready')} await wait(500); player.pause(); await wait(100);`);
    const begin = tape.heardAt + (firstSound(tape.left) / RATE) * 1000 - tape.marks[0];
    expect(begin).toBeGreaterThan(-60);
    expect(begin).toBeLessThan(250);
  });
});

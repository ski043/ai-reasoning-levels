import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { MediaItem } from '../../shared/model/types.ts';
import { App } from '../lib/app.ts';

/** Built-in music and effects, and music that is made as long as a video. */

interface Sound { id: string; name: string; kind: string; group: string; duration: number; bpm: number; bar: number; parts: number[]; wave: number[] }
interface Fit { pieces: { from: number; to: number }[]; speed: number }

const app = new App();
let sounds: Sound[];
before(async () => {
  await app.start();
  sounds = (await app.call<{ sounds: Sound[] }>('GET', '/api/sounds')).body.sounds;
});
after(() => app.stop());

const lengthOf = ({ pieces, speed }: Fit) => pieces.reduce((sum, p) => sum + p.to - p.from, 0) / speed;

describe('recordings of the same moment', () => {
  test('the sound tells how they lie to each other', async () => {
    const [camera, recorder, beeps] = [await app.upload('camera.mp4'), await app.upload('recorder.m4a'), await app.upload('beeps.wav')];
    const ask = async (a: MediaItem, b: MediaItem, query = '') => (await app.call<{ offset: number; sure: boolean }>('GET', `/api/media/${a.id}/match?with=${b.id}${query}`)).body;
    // The codecs add a delay of their own, but less than a frame of it.
    for (const [a, b, query, offset] of [[camera, recorder, '', 2.345], [camera, recorder, '&from=6&to=11', 2.345], [recorder, camera, '', -2.345]] as const) {
      const found = await ask(a, b, query);
      assert.ok(found.sure && Math.abs(found.offset - offset) < 0.004, `${query} ${JSON.stringify(found)}`);
    }
    // Beeps at every second fit everywhere, and other sounds fit nowhere.
    assert.equal((await ask(beeps, beeps, '&from=2&to=6')).sure, false);
    assert.equal((await ask(camera, beeps)).sure, false);
    assert.equal((await app.call('GET', `/api/media/${camera.id}/match`)).status, 404);
    const mute = await app.upload('silent60.mp4');
    assert.equal((await app.call('GET', `/api/media/${mute.id}/match?with=${camera.id}`)).status, 400);
  });
});

describe('built-in sounds', () => {
  test('there is music and there are effects, each with a wave', () => {
    const music = sounds.filter((s) => s.kind === 'music');
    assert.ok(music.length >= 20 && sounds.length - music.length >= 60, `${music.length} of ${sounds.length}`);
    assert.equal(new Set(sounds.map((s) => s.id)).size, sounds.length);
    for (const s of sounds) assert.ok(s.name && s.group && s.duration > 0.05 && s.wave.length > 10 && s.wave.every((v) => v >= 0 && v <= 1), s.id);
    for (const s of music) assert.ok(s.bpm > 40 && s.parts.length > 2 && s.duration > 60, s.id);
  });

  test('they can be heard before they are used', async () => {
    const part = await app.bytes(`/api/sounds/${sounds[0].id}/file`, { Range: 'bytes=0-99' });
    assert.equal(part.status, 206);
    assert.equal(part.data.length, 100);
    assert.equal(part.data.toString('latin1', 4, 8), 'ftyp');
    assert.equal((await app.call('GET', '/api/sounds/nothing/file')).status, 404);
    assert.equal((await app.call('GET', '/api/sounds/..%2F..%2Fpackage.json/file')).status, 404);
  });

  test('a used sound becomes media once', async () => {
    const id = sounds.find((s) => s.kind === 'effect')!.id;
    const [a, b] = await Promise.all([app.call<MediaItem>('POST', `/api/sounds/${id}`), app.call<MediaItem>('POST', `/api/sounds/${id}`)]);
    const again = await app.call<MediaItem>('POST', `/api/sounds/${id}`);
    assert.deepEqual([a.status, b.status, again.status], [201, 201, 201]);
    assert.equal(a.body.id, b.body.id);
    assert.equal(a.body.id, again.body.id);
    assert.deepEqual([a.body.type, a.body.hasAudio, a.body.width], ['audio', true, null]);
    const { body } = await app.call<{ media: MediaItem[] }>('GET', '/api/media');
    assert.equal(body.media.filter((m) => m.id === a.body.id).length, 1);
    assert.equal((await app.call('POST', '/api/sounds/nothing')).status, 404);
  });
});

describe('music as long as a video', () => {
  const fit = (id: string, length: unknown) => app.call<Fit & { error?: string }>('GET', `/api/media/${id}/fit?length=${length}`);

  test('built-in music jumps by whole bars and keeps its start and end', async () => {
    const sound = sounds.find((s) => s.kind === 'music')!;
    const { body: media } = await app.call<MediaItem>('POST', `/api/sounds/${sound.id}`);
    const beat = 60 / sound.bpm;
    for (const length of [40, sound.duration * 0.995, 150, 640]) {
      const { status, body } = await fit(media.id, length);
      assert.equal(status, 200);
      const missing = length - lengthOf(body);
      assert.ok(missing > -0.01 && missing < (length < 60 ? sound.bar * beat : 0.01), `${length} s became ${lengthOf(body)} s`);
      assert.ok(Math.abs(body.speed - 1) <= 0.015);
      assert.equal(body.pieces[0].from, 0);
      assert.ok(Math.abs(body.pieces.at(-1)!.to - media.duration!) < 0.01);
      for (let i = 1; i < body.pieces.length; i++) {
        const beats = (body.pieces[i - 1].to - body.pieces[i].from) / beat;
        assert.ok(Math.abs(beats - Math.round(beats)) < 0.002, `jump of ${beats} beats`);
        assert.ok(Math.round(beats) % sound.bar === 0, `jump of ${beats} beats`);
      }
    }
  });

  test('any other music jumps on its beat too', async () => {
    const sound = sounds.find((s) => s.id === 'music-heavy-steps') ?? sounds[0];
    const { data } = await app.bytes(`/api/sounds/${sound.id}/file`);
    const { body: media } = await app.call<MediaItem>('POST', '/api/media?name=somebody.m4a', new Uint8Array(data));
    const { body } = await fit(media.id, 125);
    assert.ok(Math.abs(lengthOf(body) - 125) < 0.01, `${lengthOf(body)} s`);
    const beat = 60 / sound.bpm;
    for (let i = 1; i < body.pieces.length; i++) {
      const beats = (body.pieces[i - 1].to - body.pieces[i].from) / beat;
      assert.ok(Math.abs(beats - Math.round(beats)) * beat < 0.03, `jump of ${beats} beats`);
    }
  });

  test('short lengths only play the beginning', async () => {
    const { body: media } = await app.call<MediaItem>('POST', `/api/sounds/${sounds[0].id}`);
    assert.deepEqual((await fit(media.id, 4)).body, { pieces: [{ from: 0, to: 4 }], speed: 1 });
  });

  test('what cannot be fitted is refused', async () => {
    const picture = await app.upload('picture.png');
    const { body: media } = await app.call<MediaItem>('POST', `/api/sounds/${sounds[0].id}`);
    for (const [id, length, status] of [[picture.id, 10, 400], [media.id, 0, 400], [media.id, 'x', 400], ['none', 10, 404]] as const) {
      const reply = await fit(id, length);
      assert.equal(reply.status, status);
      assert.ok(reply.body.error!.length > 8);
    }
  });
});

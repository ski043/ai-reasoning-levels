// Speech to text with the real model, on speech made by the macOS `say` command.
// Skipped where `say` or the model is missing.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { MODEL_DIR, ROOT } from '../../server/config.ts';
import { missingModelFiles } from '../../server/captions/model.ts';
import { createTranscriber } from '../../server/captions/transcriber.ts';
import type { TranscribeJob, Transcriber } from '../../server/types.ts';

const skip = !existsSync('/usr/bin/say') ? 'needs the macOS say command' : missingModelFiles(MODEL_DIR).length ? 'the speech model is not installed' : false;
// a folder of its own, so that two runs at the same time do not take each other's files
mkdirSync(path.join(ROOT, '.work', 'extras'), { recursive: true });
const dir = mkdtempSync(path.join(ROOT, '.work', 'extras', 'test-speech-'));

/** a spoken sentence as 48 kHz mono samples without the silence around it */
function speak(text: string, voice?: string): Float32Array {
  const file = path.join(dir, 'say.aiff');
  execFileSync('say', [...(voice ? ['-v', voice] : []), '-o', file, text]);
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', '48000', '-'], { maxBuffer: 1 << 28 });
  const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  let a = 0, b = x.length;
  while (a < b && Math.abs(x[a]) < 0.003) a++;
  while (b > a && Math.abs(x[b - 1]) < 0.003) b--;
  return x.subarray(a, b);
}

/** sentences with the given pauses in front of them; returns where each one lies */
function compose(name: string, parts: [pause: number, sound: Float32Array][]): { file: string; spans: [number, number][] } {
  const spans: [number, number][] = [];
  const chunks: Float32Array[] = [];
  let length = 0;
  for (const [pause, sound] of parts) {
    chunks.push(new Float32Array(Math.round(pause * 48000)), sound);
    length += Math.round(pause * 48000);
    spans.push([length / 48000, (length + sound.length) / 48000]);
    length += sound.length;
  }
  chunks.push(new Float32Array(48000));
  const data = Buffer.alloc((length + 48000) * 4);
  let o = 0;
  for (const chunk of chunks) {
    for (const v of chunk) {
      const s = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
      data.writeInt16LE(s, o);
      data.writeInt16LE(s, o + 2);
      o += 4;
    }
  }
  const file = path.join(dir, name);
  writeFileSync(file, data);
  return { file, spans };
}

async function finished(t: Transcriber, job: TranscribeJob, seen: number[] = []): Promise<TranscribeJob> {
  while (job.status === 'queued' || job.status === 'running') {
    await new Promise((resolve) => setTimeout(resolve, 50));
    job = t.get(job.id)!;
    seen.push(job.progress);
  }
  return job;
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N} ']/gu, '');

describe('speech to text', { skip, timeout: 600_000 }, () => {
  let transcriber: Transcriber;
  let talk: ReturnType<typeof compose>;
  const sentences = [
    'Hello everyone and welcome back to my channel.',
    'Today we are going to build a wooden bookshelf, um, from scratch.',
    'First, you need to measure the wall very carefully.',
    'Uh, I made a mistake here, so pay attention.',
    'Thanks for watching, and see you next week.',
  ];
  // 57 s: more than one window, with short, long and very long pauses
  const pauses = [1, 0.7, 3.5, 1.5, 6, 0.4, 0.6, 9, 0.5, 2];

  before(() => {
    mkdirSync(dir, { recursive: true });
    transcriber = createTranscriber();
    const spoken = sentences.map((s) => speak(s));
    talk = compose('talk.pcm', pauses.map((pause, i) => [pause, spoken[i % sentences.length]]));
  });

  after(async () => {
    await transcriber.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  test('a minute of speech: the text, the language and the word times', async () => {
    assert.ok(transcriber.available());
    const progress: number[] = [];
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
    }, 20);
    const job = await finished(transcriber, transcriber.start('talk', talk.file), progress);
    clearInterval(timer);

    assert.equal(job.status, 'done', job.error ?? '');
    assert.equal(job.language, 'en');
    assert.equal(job.progress, 1);
    for (let i = 1; i < progress.length; i++) assert.ok(progress[i] >= progress[i - 1], 'progress went down');
    assert.ok(new Set(progress).size >= 4, `progress steps: ${[...new Set(progress)]}`);
    assert.ok(longest < 500, `the server thread stood still for ${longest.toFixed(0)} ms`);

    const words = job.words!;
    for (let i = 0; i < words.length; i++) {
      assert.ok(words[i].end > words[i].start, `empty word ${words[i].text}`);
      if (i) assert.ok(words[i].start >= words[i - 1].end - 1e-6, `${words[i].text} overlaps`);
    }
    const heard = plain(words.map((w) => w.text).join(' '));
    for (const expected of ['welcome back to my channel', 'wooden bookshelf', 'measure the wall very carefully', 'made a mistake here', 'see you next week']) {
      assert.equal(heard.split(expected).length - 1, 2, `"${expected}" should be heard twice in: ${heard}`);
    }
    assert.match(heard, /\bum\b/);
    assert.match(heard, /\buh\b/);

    // every sentence starts and ends where its sound does
    talk.spans.forEach(([start, end], i) => {
      const inside = words.filter((w) => w.start < end - 0.05 && w.end > start + 0.05);
      assert.ok(inside.length >= 5, `sentence ${i} has ${inside.length} words`);
      assert.ok(Math.abs(inside[0].start - start) < 0.15, `sentence ${i} starts at ${inside[0].start}, sound at ${start.toFixed(2)}`);
      assert.ok(Math.abs(inside.at(-1)!.end - end) < 0.15, `sentence ${i} ends at ${inside.at(-1)!.end}, sound at ${end.toFixed(2)}`);
    });
    // and nothing was made up in the pauses
    for (const w of words) assert.ok(talk.spans.some(([a, b]) => w.start < b && w.end > a), `"${w.text}" at ${w.start} is in a pause`);
  });

  test('the same file and language is the same job', async () => {
    const first = transcriber.start('talk', talk.file);
    assert.equal(first.status, 'done');
    assert.equal(transcriber.start('talk', talk.file, 'en').id, first.id);
  });

  test('another language is detected', async () => {
    const voices = execFileSync('say', ['-v', '?']).toString();
    if (!/^Anna\s+de_DE/m.test(voices)) return;
    const german = compose('german.pcm', [[0.5, speak('Hallo zusammen und willkommen zurück auf meinem Kanal. Heute zeige ich euch meine Werkstatt.', 'Anna')]]);
    const job = await finished(transcriber, transcriber.start('german', german.file));
    assert.equal(job.status, 'done', job.error ?? '');
    assert.equal(job.language, 'de');
    assert.match(plain(job.words!.map((w) => w.text).join(' ')), /willkommen/);
  });

  test('silence gives no words', async () => {
    const silent = path.join(dir, 'silent.pcm');
    writeFileSync(silent, Buffer.alloc(48000 * 4 * 20));
    const job = await finished(transcriber, transcriber.start('silent', silent));
    assert.equal(job.status, 'done');
    assert.deepEqual(job.words, []);
  });

  // In a process of its own: ONNX Runtime aborts the whole process when it is torn
  // down in the middle of a computation, which is what these must avoid.
  for (const [name, leave] of [
    ['stop() in the middle of a run', 'await t.stop(); console.log(t.get(id).status);'],
    ['process.exit() in the middle of a run', 'console.log("failed"); process.exit(0);'],
  ]) {
    test(`${name} ends cleanly`, () => {
      const script = path.join(dir, 'leave.mjs');
      writeFileSync(script, `
        import { createTranscriber } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server/captions/transcriber.ts')).href)};
        const t = createTranscriber();
        const id = t.start('talk', ${JSON.stringify(talk.file)}, 'en').id;
        while (t.get(id).progress < 0.06) await new Promise((r) => setTimeout(r, 20));
        await new Promise((r) => setTimeout(r, 300));
        ${leave}
      `);
      const run = spawnSync(process.execPath, [script], { timeout: 180_000 });
      assert.equal(run.signal, null, run.stderr.toString());
      assert.equal(run.status, 0, run.stderr.toString());
      assert.equal(run.stdout.toString().trim(), 'failed');
    });
  }
});

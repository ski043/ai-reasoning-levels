import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const TMP = path.join(ROOT, '.test-tmp');
const FIXTURES = path.join(TMP, 'fixtures');
const DATA_DIR = path.join(TMP, 'data');

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(FIXTURES, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

async function generateFixtures() {
  console.log('Generating realistic test media fixtures with FFmpeg...');

  // 1. 4s 640x360 @ 30fps color-coded video WITH 440Hz tone (0-2s red, 2-4s blue)
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=2',
    '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map', '[v]', '-map', '2:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    path.join(FIXTURES, 'landscape_30fps.mp4'),
  ]);

  // 2. Rotated phone video: coded 640x360 with real Display Matrix 90deg rotation -> upright 360x640!
  const rawPhone = path.join(FIXTURES, 'phone_raw.mp4');
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=green:s=640x360:r=30:d=2.5',
    '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=2.5',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    rawPhone,
  ]);
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-display_rotation', '90',
    '-i', rawPhone,
    '-c', 'copy',
    path.join(FIXTURES, 'phone_rotated_90.mp4'),
  ]);

  // 3. Silent 24fps video (no audio track)
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=size=480x360:rate=24:duration=3',
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    path.join(FIXTURES, 'silent_24fps.mp4'),
  ]);

  // 4. Portrait PNG image (400x600)
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=yellow:s=400x600:d=1',
    '-frames:v', '1',
    path.join(FIXTURES, 'photo.png'),
  ]);

  // 5. Green-screen overlay image (320x180 green bg with white center box)
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x00ff00:s=320x180:d=1',
    '-vf', 'drawbox=x=80:y=40:w=160:h=100:color=white:t=fill',
    '-frames:v', '1',
    path.join(FIXTURES, 'greenscreen.png'),
  ]);

  // 6. MP3 WITH embedded cover art (attached_pic) -> must classify as AUDIO!
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=523:sample_rate=44100:duration=3.5',
    '-i', path.join(FIXTURES, 'photo.png'),
    '-map', '0:a', '-map', '1:v',
    '-c:a', 'libmp3lame', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic',
    path.join(FIXTURES, 'music_with_art.mp3'),
  ]);

  // 7. WAV SFX beep
  await execFileAsync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=1.5',
    path.join(FIXTURES, 'sfx_beep.wav'),
  ]);

  // 8. Corrupt & empty files
  fs.writeFileSync(path.join(FIXTURES, 'corrupt.mp4'), Buffer.from('not a real mp4 file at all 1234567890'));
  fs.writeFileSync(path.join(FIXTURES, 'empty.bin'), Buffer.alloc(0));
}

function startServer(port, dataDir) {
  const proc = spawn('./start.sh', [], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout.on('data', (d) => { logs += d.toString(); });
  proc.stderr.on('data', (d) => { logs += d.toString(); });
  return { proc, getLogs: () => logs };
}

async function waitForServer(baseUrl, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/media`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server at ${baseUrl} did not start within ${timeoutMs}ms`);
}

async function uploadFixture(baseUrl, filename) {
  const data = fs.readFileSync(path.join(FIXTURES, filename));
  const res = await fetch(`${baseUrl}/api/media?name=${encodeURIComponent(filename)}`, {
    method: 'POST',
    body: data,
  });
  const json = await res.json();
  return { status: res.status, body: json };
}

async function pollExport(baseUrl, exportId, timeoutMs = 60000) {
  const start = Date.now();
  let prevProgress = -1;
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${baseUrl}/api/exports/${exportId}`);
    assert.equal(res.status, 200);
    const job = await res.json();
    assert.ok(job.progress >= prevProgress, `Progress went backwards: ${prevProgress} -> ${job.progress}`);
    prevProgress = job.progress;
    if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') {
      return job;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Export ${exportId} timed out`);
}

async function probeRgbAt(mp4Path, timeSec) {
  const { stdout } = await execFileAsync('ffmpeg', [
    '-v', 'error',
    '-ss', String(timeSec),
    '-i', mp4Path,
    '-frames:v', '1',
    '-vf', 'scale=1:1',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgb24',
    'pipe:1',
  ], { encoding: 'buffer' });
  assert.ok(stdout.length >= 3, `Expected pixel data at t=${timeSec}s`);
  return [stdout[0], stdout[1], stdout[2]];
}

async function measureAudioRms(mp4Path, startSec, durSec) {
  const { stdout } = await execFileAsync('ffmpeg', [
    '-v', 'error',
    '-ss', String(startSec),
    '-t', String(durSec),
    '-i', mp4Path,
    '-vn', '-ac', '1', '-ar', '8000',
    '-f', 'f32le',
    'pipe:1',
  ], { encoding: 'buffer' });
  let sumSq = 0;
  const count = Math.floor(stdout.length / 4);
  for (let i = 0; i < count; i++) {
    const s = stdout.readFloatLE(i * 4);
    sumSq += s * s;
  }
  return count > 0 ? Math.sqrt(sumSq / count) : 0;
}

async function main() {
  await generateFixtures();
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let srv = startServer(port, DATA_DIR);

  try {
    await waitForServer(baseUrl);
    console.log(`Server started cleanly on ${baseUrl}`);

    // 1. Test SPA root & empty lists
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200);
    assert.ok((await rootRes.text()).includes('Cutline'));

    const initMedia = await (await fetch(`${baseUrl}/api/media`)).json();
    assert.deepEqual(initMedia, { media: [] });

    const initProjects = await (await fetch(`${baseUrl}/api/projects`)).json();
    assert.deepEqual(initProjects, { projects: [] });

    // 2. Test Media Uploads & Edge Cases
    console.log('Testing media uploads (video, rotated phone, silent, image, mp3+art, wav, corrupt, empty)...');
    const upCorrupt = await uploadFixture(baseUrl, 'corrupt.mp4');
    assert.equal(upCorrupt.status, 400);
    assert.equal(typeof upCorrupt.body.error, 'string');

    const upEmpty = await uploadFixture(baseUrl, 'empty.bin');
    assert.equal(upEmpty.status, 400);
    assert.equal(typeof upEmpty.body.error, 'string');

    const upLandscape = await uploadFixture(baseUrl, 'landscape_30fps.mp4');
    assert.equal(upLandscape.status, 201);
    const mLandscape = upLandscape.body;
    assert.equal(mLandscape.type, 'video');
    assert.equal(mLandscape.width, 640);
    assert.equal(mLandscape.height, 360);
    assert.equal(mLandscape.hasAudio, true);
    assert.ok(Math.abs(mLandscape.duration - 4.0) < 0.15);

    const upPhone = await uploadFixture(baseUrl, 'phone_rotated_90.mp4');
    assert.equal(upPhone.status, 201);
    const mPhone = upPhone.body;
    assert.equal(mPhone.type, 'video');
    assert.equal(mPhone.width, 360, `Expected rotated upright width=360, got ${mPhone.width}`);
    assert.equal(mPhone.height, 640, `Expected rotated upright height=640, got ${mPhone.height}`);
    assert.equal(mPhone.hasAudio, true);

    const upSilent = await uploadFixture(baseUrl, 'silent_24fps.mp4');
    assert.equal(upSilent.status, 201);
    const mSilent = upSilent.body;
    assert.equal(mSilent.type, 'video');
    assert.equal(mSilent.hasAudio, false);

    const upPhoto = await uploadFixture(baseUrl, 'photo.png');
    assert.equal(upPhoto.status, 201);
    const mPhoto = upPhoto.body;
    assert.equal(mPhoto.type, 'image');
    assert.equal(mPhoto.duration, null);
    assert.equal(mPhoto.width, 400);
    assert.equal(mPhoto.height, 600);
    assert.equal(mPhoto.hasAudio, false);

    const upGreen = await uploadFixture(baseUrl, 'greenscreen.png');
    assert.equal(upGreen.status, 201);
    const mGreen = upGreen.body;

    const upMp3 = await uploadFixture(baseUrl, 'music_with_art.mp3');
    assert.equal(upMp3.status, 201);
    const mMp3 = upMp3.body;
    assert.equal(mMp3.type, 'audio', `MP3 with album art must classify as audio, got ${mMp3.type}`);
    assert.equal(mMp3.width, null);
    assert.equal(mMp3.height, null);
    assert.equal(mMp3.hasAudio, true);

    const upWav = await uploadFixture(baseUrl, 'sfx_beep.wav');
    assert.equal(upWav.status, 201);
    const mWav = upWav.body;
    assert.equal(mWav.type, 'audio');

    // Oldest-first ordering on GET /api/media
    const allMedia = (await (await fetch(`${baseUrl}/api/media`)).json()).media;
    assert.equal(allMedia.length, 7);
    assert.equal(allMedia[0].id, mLandscape.id);
    assert.equal(allMedia[6].id, mWav.id);

    // Byte-for-byte original download + HTTP Range requests
    const origBytes = fs.readFileSync(path.join(FIXTURES, 'landscape_30fps.mp4'));
    const fullFileRes = await fetch(`${baseUrl}/api/media/${mLandscape.id}/file`);
    assert.equal(fullFileRes.status, 200);
    const dlBuf = Buffer.from(await fullFileRes.arrayBuffer());
    assert.ok(dlBuf.equals(origBytes), 'Downloaded media must match uploaded file byte-for-byte');

    const rangeRes = await fetch(`${baseUrl}/api/media/${mLandscape.id}/file`, {
      headers: { Range: 'bytes=100-599' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), `bytes 100-599/${origBytes.length}`);
    const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
    assert.ok(rangeBuf.equals(origBytes.subarray(100, 600)));

    const badRangeRes = await fetch(`${baseUrl}/api/media/${mLandscape.id}/file`, {
      headers: { Range: `bytes=${origBytes.length + 10}-${origBytes.length + 50}` },
    });
    assert.equal(badRangeRes.status, 416);

    // Editor helper assets: thumbnail, filmstrip, waveform
    assert.equal((await fetch(`${baseUrl}/api/media/${mLandscape.id}/thumbnail`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/media/${mLandscape.id}/filmstrip.json`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/media/${mLandscape.id}/filmstrip`)).status, 200);
    const wave = await (await fetch(`${baseUrl}/api/media/${mMp3.id}/waveform`)).json();
    assert.ok(Array.isArray(wave.peaks) && wave.peaks.length > 50);

    // 3. Test Projects CRUD, Validation, Concurrency, Media Reference Protection
    console.log('Testing projects CRUD, validation (400), optimistic locking (409), and media delete protection...');
    const createInvalid = async (body, desc) => {
      const res = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 400, `Expected 400 for ${desc}, got ${res.status}`);
      const json = await res.json();
      assert.equal(typeof json.error, 'string');
    };

    const baseValid = {
      name: 'Spec Compliance Cut',
      width: 640,
      height: 360,
      fps: 30,
      clips: [
        { id: 'c1', mediaId: mLandscape.id, start: 0, in: 0, out: 1.5, volume: 1, fadeIn: 0, fadeOut: 0 },
        // Gap from 1.5 to 2.5 (black + silent)
        { id: 'c2', mediaId: mPhone.id, start: 2.5, in: 0, out: 1.5, volume: 0.8, fadeIn: 0.2, fadeOut: 0.2 },
        { id: 'c3', mediaId: mPhoto.id, start: 4.0, in: 0, out: 1.5, volume: 1, fadeIn: 0, fadeOut: 0.3 },
      ],
      audio: [
        { id: 'a1', mediaId: mWav.id, start: 3.0, in: 0, out: 1.2, volume: 0.6, fadeIn: 0.1, fadeOut: 0.1 },
        { id: 'a2', mediaId: mMp3.id, start: 3.5, in: 0, out: 2.0, volume: 0.4, fadeIn: 0.2, fadeOut: 0.3 },
      ],
      titles: [
        { id: 't1', text: 'HELLO SPEC', start: 0.5, end: 2.0, x: 0.5, y: 0.5, size: 0.15, color: '#ffffff' },
      ],
    };

    await createInvalid({ ...baseValid, clips: [{ ...baseValid.clips[0], mediaId: 'nonexistent' }] }, 'missing media');
    await createInvalid({ ...baseValid, clips: [{ ...baseValid.clips[0], out: 999 }] }, 'out > duration');
    await createInvalid({
      ...baseValid,
      clips: [
        { id: 'c1', mediaId: mLandscape.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 },
        { id: 'c2', mediaId: mPhone.id, start: 1.5, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 },
      ],
    }, 'overlapping V1 clips');
    await createInvalid({ ...baseValid, clips: [{ id: 'c1', mediaId: mMp3.id, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 }] }, 'audio in clips');
    await createInvalid({ ...baseValid, audio: [{ id: 'a1', mediaId: mSilent.id, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0 }] }, 'silent video in audio');
    await createInvalid({ ...baseValid, clips: [{ id: 'c1', mediaId: mPhoto.id, start: 0, in: 0.5, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }] }, 'image with in != 0');
    await createInvalid({ ...baseValid, clips: [{ ...baseValid.clips[0], volume: 2.5 }] }, 'volume > 2');

    // Create valid SPEC project
    const p1Res = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(baseValid),
    });
    assert.equal(p1Res.status, 201);
    const p1 = await p1Res.json();
    assert.equal(p1.version, 1);
    assert.equal(p1.name, 'Spec Compliance Cut');

    // Deleting media referenced by project MUST return 409!
    const delUsed = await fetch(`${baseUrl}/api/media/${mLandscape.id}`, { method: 'DELETE' });
    assert.equal(delUsed.status, 409);

    // Concurrent optimistic locking test: 5 parallel PUTs with version=1 -> exactly 1 succeeds, 4 get 409
    const raceResults = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        fetch(`${baseUrl}/api/projects/${p1.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...p1, name: `Race ${n}` }),
        })
      )
    );
    const statuses = raceResults.map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409, 409, 409, 409], `Expected 1x200 + 4x409, got ${statuses}`);

    const currentP1 = await (await fetch(`${baseUrl}/api/projects/${p1.id}`)).json();
    assert.equal(currentP1.version, 2);

    // 4. Test Base SPEC Export + Pixel & Audio Verification!
    console.log('Testing SPEC export accuracy (H.264/AAC, exact W/H/FPS, cuts, black gap, audio, title)...');
    const exp1Start = await fetch(`${baseUrl}/api/projects/${p1.id}/exports`, { method: 'POST' });
    assert.equal(exp1Start.status, 202);
    const exp1Init = await exp1Start.json();
    assert.equal(exp1Init.projectId, p1.id);

    // Wait for completion
    const exp1Done = await pollExport(baseUrl, exp1Init.id);
    assert.equal(exp1Done.status, 'done', `Export failed: ${exp1Done.error}`);
    assert.equal(exp1Done.progress, 1);

    const mp4Res = await fetch(`${baseUrl}/api/exports/${exp1Init.id}/file`);
    assert.equal(mp4Res.status, 200);
    const mp4Path = path.join(TMP, 'export1.mp4');
    fs.writeFileSync(mp4Path, Buffer.from(await mp4Res.arrayBuffer()));

    // Probe output MP4
    const { stdout: probeRaw } = await execFileAsync('ffprobe', [
      '-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', mp4Path,
    ]);
    const expProbe = JSON.parse(probeRaw);
    const vStream = expProbe.streams.find((s) => s.codec_type === 'video');
    const aStream = expProbe.streams.find((s) => s.codec_type === 'audio');
    assert.equal(vStream.codec_name, 'h264');
    assert.equal(vStream.width, 640);
    assert.equal(vStream.height, 360);
    assert.equal(vStream.r_frame_rate, '30/1');
    assert.equal(aStream.codec_name, 'aac');
    const outDur = Number(expProbe.format.duration);
    assert.ok(Math.abs(outDur - 5.5) <= 0.08, `Expected ~5.5s duration, got ${outDur}s`);

    // Pixel check: t=0.2s is pure red clip1 (no title yet), t=2.2s is pure black gap, t=4.5s is yellow portrait centered on black
    const rgbClip1 = await probeRgbAt(mp4Path, 0.2);
    assert.ok(rgbClip1[0] > 180 && rgbClip1[1] < 40 && rgbClip1[2] < 40, `Expected red at 0.2s, got ${rgbClip1}`);

    const rgbGap = await probeRgbAt(mp4Path, 2.2);
    assert.ok(rgbGap[0] < 10 && rgbGap[1] < 10 && rgbGap[2] < 10, `Expected black gap at 2.2s, got ${rgbGap}`);

    // Title check at t=1.8s (during black gap 1.5..2.0, white text "HELLO SPEC" MUST make average brightness > 5!)
    const rgbTitleOnBlack = await probeRgbAt(mp4Path, 1.75);
    assert.ok(rgbTitleOnBlack[0] > 5, `Expected visible white title pixels at 1.75s, got ${rgbTitleOnBlack}`);

    // Audio RMS check: t=0.5s has 440Hz tone (loud), t=1.8s..2.3s is silent gap (near 0), t=3.2s has overlapping phone+wav audio (loud)
    const rmsClip1 = await measureAudioRms(mp4Path, 0.3, 0.6);
    const rmsGap = await measureAudioRms(mp4Path, 1.7, 0.6);
    const rmsOverlap = await measureAudioRms(mp4Path, 3.2, 0.6);
    assert.ok(rmsClip1 > 0.05, `Expected audible clip1 audio, got RMS=${rmsClip1}`);
    assert.ok(rmsGap < 0.005, `Expected silent gap audio, got RMS=${rmsGap}`);
    assert.ok(rmsOverlap > 0.05, `Expected audible mixed audio, got RMS=${rmsOverlap}`);
    console.log(`Export 1 verified! dur=${outDur.toFixed(3)}s, RGB(0.2s)=${rgbClip1}, RGB(1.75s title)=${rgbTitleOnBlack}, RGB(2.2s gap)=${rgbGap}, RMS(clip1=${rmsClip1.toFixed(3)}, gap=${rmsGap.toFixed(4)}, mix=${rmsOverlap.toFixed(3)})`);

    // 5. Test Rich Extensions Export (Transitions, V2 Overlay + Chroma Key, Ken Burns, Color Grading, Speed, Pop/Slide/Typewriter Titles, 3-Band EQ)
    console.log('Testing rich extension export (xfade, V2 chroma key, Ken Burns, color grade, animated titles, EQ)...');
    const richProjectRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Full Pro YouTube Edit',
        width: 640,
        height: 360,
        fps: 30,
        clips: [
          {
            id: 'rc1',
            mediaId: mLandscape.id,
            start: 0,
            in: 0,
            out: 2.0,
            volume: 1.0,
            fadeIn: 0.2,
            fadeOut: 0,
            speed: 1.0,
            color: { brightness: 0.04, contrast: 1.15, saturation: 1.2, temperature: 0.2, vignette: 0.25 },
          },
          {
            id: 'rc2',
            mediaId: mPhoto.id,
            start: 2.0,
            in: 0,
            out: 2.5,
            volume: 1.0,
            fadeIn: 0,
            fadeOut: 0.3,
            transitionIn: { type: 'crossfade', duration: 0.5 },
            kenBurns: { enabled: true, startScale: 1.0, endScale: 1.2, startX: 0, startY: 0, endX: 0, endY: 0 },
          },
          {
            id: 'rc3',
            mediaId: mSilent.id,
            start: 4.5,
            in: 0,
            out: 2.0,
            volume: 1.0,
            fadeIn: 0,
            fadeOut: 0.2,
            speed: 2.0, // 2s source at 2x = 1.0s timeline -> ends at 5.5s
            transitionIn: { type: 'wipeleft', duration: 0.4 },
          },
        ],
        overlays: [
          {
            id: 'ov1',
            mediaId: mGreen.id,
            start: 0.5,
            in: 0,
            out: 2.5,
            volume: 0,
            fadeIn: 0.2,
            fadeOut: 0.2,
            transform: { fit: 'contain', scale: 0.5, x: 0.2, y: -0.15, rotation: 5, opacity: 0.95 },
            chromaKey: { enabled: true, color: '#00ff00', similarity: 0.3, blend: 0.1 },
          },
        ],
        audio: [
          {
            id: 'ra1',
            mediaId: mMp3.id,
            start: 0,
            in: 0,
            out: 3.5,
            volume: 0.45,
            fadeIn: 0.2,
            fadeOut: 0.4,
            pan: -0.3,
            eq: { low: 3, mid: -2, high: 4 },
          },
        ],
        titles: [
          {
            id: 'rt1',
            text: 'POP HOOK!',
            start: 0.2,
            end: 1.8,
            x: 0.5,
            y: 0.3,
            size: 0.11,
            color: '#facc15',
            fontFamily: 'Montserrat',
            fontWeight: '900',
            strokeColor: '#000000',
            strokeWidth: 0.1,
            animation: 'pop',
            fadeOut: 0.2,
          },
          {
            id: 'rt2',
            text: 'Lower Third\nSlide Left',
            start: 1.5,
            end: 3.5,
            x: 0.28,
            y: 0.8,
            size: 0.06,
            color: '#ffffff',
            fontFamily: 'Inter',
            align: 'left',
            backgroundColor: '#f59e0b',
            backgroundOpacity: 0.9,
            animation: 'slideLeft',
          },
          {
            id: 'rt3',
            text: 'TYPING...',
            start: 3.5,
            end: 5.2,
            x: 0.5,
            y: 0.5,
            size: 0.08,
            color: '#34d399',
            fontFamily: 'JetBrains Mono',
            animation: 'typewriter',
          },
        ],
      }),
    });
    assert.equal(richProjectRes.status, 201);
    const richProj = await richProjectRes.json();

    // 6. Test Snapshot Isolation + Concurrent Exports + Deletion mid-export!
    console.log('Testing snapshot isolation (deleting project right after export start) & concurrent exports...');
    const [expRichRes, expConc1Res, expConc2Res] = await Promise.all([
      fetch(`${baseUrl}/api/projects/${richProj.id}/exports`, { method: 'POST' }),
      fetch(`${baseUrl}/api/projects/${p1.id}/exports`, { method: 'POST' }),
      fetch(`${baseUrl}/api/projects/${p1.id}/exports`, { method: 'POST' }),
    ]);
    assert.equal(expRichRes.status, 202);
    assert.equal(expConc1Res.status, 202);
    assert.equal(expConc2Res.status, 202);

    const expRich = await expRichRes.json();
    const expConc1 = await expConc1Res.json();
    const expConc2 = await expConc2Res.json();

    // Delete richProj immediately while its export is running/queued -> export MUST STILL COMPLETE!
    const delRichProj = await fetch(`${baseUrl}/api/projects/${richProj.id}`, { method: 'DELETE' });
    assert.equal(delRichProj.status, 204);
    // Also delete mGreen (now unreferenced by any project) -> export MUST STILL COMPLETE using its hardlinked snapshot!
    const delGreen = await fetch(`${baseUrl}/api/media/${mGreen.id}`, { method: 'DELETE' });
    assert.equal(delGreen.status, 204);

    const [richDone, conc1Done, conc2Done] = await Promise.all([
      pollExport(baseUrl, expRich.id, 90000),
      pollExport(baseUrl, expConc1.id, 90000),
      pollExport(baseUrl, expConc2.id, 90000),
    ]);
    assert.equal(richDone.status, 'done', `Rich export failed: ${richDone.error}`);
    assert.equal(conc1Done.status, 'done', `Concurrent export 1 failed: ${conc1Done.error}`);
    assert.equal(conc2Done.status, 'done', `Concurrent export 2 failed: ${conc2Done.error}`);

    // Verify cancellation returns 409 on finished export
    const cancelDoneRes = await fetch(`${baseUrl}/api/exports/${richDone.id}`, { method: 'DELETE' });
    assert.equal(cancelDoneRes.status, 409);

    // 7. Test Crash Recovery across abrupt SIGKILL + Restart with SAME DATA_DIR!
    console.log('Testing export crash recovery across SIGKILL + server restart...');
    // Create a slightly heavier 1080p project so export takes a couple seconds and we can SIGKILL mid-flight
    const crashProjRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Crash Recovery 1080p',
        width: 1920,
        height: 1080,
        fps: 30,
        clips: [
          { id: 'cc1', mediaId: mLandscape.id, start: 0, in: 0, out: 3.5, volume: 1, fadeIn: 0.3, fadeOut: 0.3 },
          { id: 'cc2', mediaId: mPhone.id, start: 3.5, in: 0, out: 2.5, volume: 1, fadeIn: 0.2, fadeOut: 0.2 },
          { id: 'cc3', mediaId: mPhoto.id, start: 6.0, in: 0, out: 3.0, volume: 1, fadeIn: 0.2, fadeOut: 0.2 },
        ],
        audio: [
          { id: 'ca1', mediaId: mMp3.id, start: 0, in: 0, out: 3.5, volume: 0.5, fadeIn: 0.2, fadeOut: 0.2 },
        ],
        titles: [
          { id: 'ct1', text: 'SURVIVED CRASH', start: 0.5, end: 8.5, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff' },
        ],
      }),
    });
    assert.equal(crashProjRes.status, 201);
    const crashProj = await crashProjRes.json();

    const expCrashRes = await fetch(`${baseUrl}/api/projects/${crashProj.id}/exports`, { method: 'POST' });
    assert.equal(expCrashRes.status, 202);
    const expCrash = await expCrashRes.json();

    // Also start another export just to test cancelling while queued/running
    const expCancelRes = await fetch(`${baseUrl}/api/projects/${crashProj.id}/exports`, { method: 'POST' });
    const expCancel = await expCancelRes.json();
    const cancelNowRes = await fetch(`${baseUrl}/api/exports/${expCancel.id}`, { method: 'DELETE' });
    assert.equal(cancelNowRes.status, 200);
    const cancelNowBody = await cancelNowRes.json();
    assert.equal(cancelNowBody.status, 'cancelled');

    // Wait briefly for expCrash to enter running, then SIGKILL the server!
    await new Promise((r) => setTimeout(r, 400));
    srv.proc.kill('SIGKILL');
    await new Promise((r) => srv.proc.once('exit', r));
    console.log('Killed server with SIGKILL mid-export; restarting with same DATA_DIR...');

    srv = startServer(port, DATA_DIR);
    await waitForServer(baseUrl);

    // Verify all data persisted & expCrash finishes automatically!
    const persistedMedia = (await (await fetch(`${baseUrl}/api/media`)).json()).media;
    assert.equal(persistedMedia.length, 6);
    const persistedProj = await (await fetch(`${baseUrl}/api/projects/${p1.id}`)).json();
    assert.equal(persistedProj.version, 2);

    const recoveredExport = await pollExport(baseUrl, expCrash.id, 90000);
    assert.equal(recoveredExport.status, 'done', `Recovered export failed: ${recoveredExport.error}`);
    const recoveredFile = await fetch(`${baseUrl}/api/exports/${expCrash.id}/file`);
    assert.equal(recoveredFile.status, 200);
    const recBytes = Buffer.from(await recoveredFile.arrayBuffer());
    assert.ok(recBytes.length > 10000, 'Recovered MP4 should have valid file size');

    console.log('\nALL SERVER + FFMPEG + CRASH RECOVERY E2E TESTS PASSED 100%!');
  } finally {
    if (srv?.proc && !srv.proc.killed) {
      srv.proc.kill('SIGTERM');
      await new Promise((r) => srv.proc.once('exit', r));
    }
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

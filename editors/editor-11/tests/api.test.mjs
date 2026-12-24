import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

const ff = (...args) =>
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-threads', '2', ...args], { maxBuffer: 25600000 })
const probe = (src) =>
  JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', src]))
test('Vela API and renderer', { timeout: 120000 }, async (t) => {
  fs.mkdirSync('.work', { recursive: true })
  const dir = fs.mkdtempSync(path.resolve('.work', 'verify-'))
  const f = (n) => path.join(dir, n)
  let child, url
  const start = async () => {
    child = spawn('./start.sh', {
      env: { ...process.env, DATA_DIR: f('.storage'), PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [msg] = await once(child.stdout, 'data')
    url = 'http://localhost:' + String(msg).trim().split(' ').at(-1) + '/api/'
  }
  const stop = async (signal = 'SIGTERM') => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, 'exit')
    child.kill(signal)
    await done
  }
  t.after(async () => {
    await stop()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  await start()
  const req = async (endpoint, method = 'GET', body, expect = 200) => {
    const binary = Buffer.isBuffer(body)
    const res = await fetch(url + endpoint, {
      method,
      headers: binary ? { 'Content-Type': 'application/octet-stream' } : { 'Content-Type': 'application/json' },
      body: binary ? body : JSON.stringify(body),
    })
    const result = res.status === 204 ? null : await res.json()
    assert.equal(
      res.status,
      expect,
      method + ' ' + endpoint + ' returned ' + res.status + ': ' + JSON.stringify(result),
    )
    if (expect >= 400) assert.equal(typeof result.error, 'string')
    return result
  }
  const upload = (n) => req('media?name=' + encodeURIComponent(n), 'POST', fs.readFileSync(f(n)), 201)
  const clip = (m, id, values = {}) => ({
    id,
    mediaId: m.id,
    start: 0,
    in: 0,
    out: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    ...values,
  })
  const create = (p) => req('projects', 'POST', p, 201)
  const launch = (p) => req('projects/' + p.id + '/exports', 'POST', undefined, 202)
  const finish = async (j) => {
    let last = 0
    for (let k = 0; k < 500; k++) {
      j = await req('exports/' + j.id)
      assert.ok(j.progress >= last && j.progress <= 1)
      last = j.progress
      if (!['queued', 'running'].includes(j.status)) break
      await wait(150)
    }
    assert.equal(j.status, 'done', j.error)
    assert.equal(j.progress, 1)
    const data = await fetch(url + 'exports/' + j.id + '/file')
    assert.equal(data.status, 200)
    const dst = f(j.id + '.mp4')
    fs.writeFileSync(dst, new Uint8Array(await data.arrayBuffer()))
    return dst
  }
  let video, image, sound, rotated, silent, project
  await t.test('fresh app, real uploads, bad media, ranges and previews', async () => {
    assert.deepEqual(await req('media'), { media: [] })
    assert.deepEqual(await req('projects'), { projects: [] })
    const home = await fetch(url.replace('api/', ''))
    assert.equal(home.status, 200)
    ff(
      '-f',
      'lavfi',
      '-i',
      'color=red:s=320x180:r=25:d=1',
      '-f',
      'lavfi',
      '-i',
      'color=blue:s=320x180:r=25:d=1',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2:sample_rate=44100',
      '-filter_complex',
      '[0:v][1:v]concat=n=2:v=1:a=0[v]',
      '-map',
      '[v]',
      '-map',
      '2:a',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      f('colors.mov'),
    )
    ff('-display_rotation:v:0', '90', '-i', f('colors.mov'), '-map', '0:v', '-c', 'copy', f('phone.mp4'))
    ff('-f', 'lavfi', '-i', 'color=lime:s=90x90', '-frames:v', '1', f('still.png'))
    ff('-f', 'lavfi', '-i', 'sine=frequency=880:duration=3', f('sound.wav'))
    ff('-i', f('colors.mov'), '-an', '-c:v', 'libvpx-vp9', '-threads', '2', '-r', '18', f('silent.webm'))
    await req('media?name=broken.mp4', 'POST', Buffer.from('broken'), 400)
    await req('media?name=empty.mp4', 'POST', Buffer.alloc(0), 400)
    await req('media?name=broken.mov', 'POST', fs.readFileSync(f('colors.mov')).subarray(0, 900), 400)
    video = await upload('colors.mov')
    ;[image, sound, rotated, silent] = await Promise.all(
      ['still.png', 'sound.wav', 'phone.mp4', 'silent.webm'].map(upload),
    )
    assert.deepEqual([video.type, video.duration, video.hasAudio], ['video', 2, true])
    assert.deepEqual([image.type, image.duration, image.width], ['image', null, 90])
    assert.deepEqual([sound.type, sound.width, sound.height, sound.duration], ['audio', null, null, 3])
    assert.deepEqual([rotated.width, rotated.height, rotated.hasAudio], [180, 320, false])
    assert.equal(silent.hasAudio, false)
    assert.equal((await req('media')).media[0].id, video.id)
    const res = await fetch(url + 'media/' + video.id + '/file', { headers: { Range: 'bytes=43-655' } })
    assert.equal(res.status, 206)
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), fs.readFileSync(f('colors.mov')).subarray(43, 656))
    for (const kind of ['poster', 'strip', 'peaks', 'preview']) {
      const r = await fetch(url + 'media/' + video.id + '/' + kind)
      assert.equal(r.status, 200)
      assert.ok((await r.arrayBuffer()).byteLength > 100)
    }
    await req('media/no-such/file', 'GET', undefined, 404)
  })
  if (!silent) return
  await t.test('microphone recordings without metadata and non-native video previews', async () => {
    ff('-f', 'lavfi', '-i', 'sine=duration=1', '-c:a', 'libopus', '-f', 'webm', '-live', '1', f('take.webm'))
    const m = await upload('take.webm')
    assert.ok(Math.abs(m.duration - 1) < 0.025)
    assert.equal(m.hasAudio, true)
    const proxy = await fetch(url + 'media/' + m.id + '/preview')
    assert.equal(proxy.status, 200)
    assert.ok((await proxy.arrayBuffer()).byteLength > 1000)
    await req('media/' + m.id, 'DELETE', undefined, 204)
    ff(
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=180x320:r=30:d=1',
      '-pix_fmt',
      'yuv420p10le',
      '-colorspace',
      'bt2020nc',
      '-color_primaries',
      'bt2020',
      '-color_trc',
      'smpte2084',
      '-c:v',
      'libx265',
      '-x265-params',
      'log-level=error:pools=2:frame-threads=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc',
      '-tag:v',
      'hvc1',
      f('HDR.mov'),
    )
    const hdr = await upload('HDR.mov')
    const res = await fetch(url + 'media/' + hdr.id + '/preview')
    assert.equal(res.status, 200)
    fs.writeFileSync(f('proxy.mp4'), new Uint8Array(await res.arrayBuffer()))
    assert.equal(probe(f('proxy.mp4')).streams[0].color_transfer, 'bt709')
    await req('media/' + hdr.id, 'DELETE', undefined, 204)
  })
  const base = {
    name: 'Cut test',
    width: 320,
    height: 180,
    fps: 30,
    clips: [
      clip(video, 'a', { start: 0.5, in: 0.5, out: 1.5, fadeIn: 0.2, fadeOut: 0.2 }),
      clip(image, 'b', { start: 1.5, out: 0.75 }),
      clip(rotated, 'c', { start: 2.5, out: 0.5 }),
    ],
    audio: [
      clip(sound, 's1', { start: 1.5, in: 0.5, out: 1.5, volume: 0.4 }),
      clip(video, 's2', { start: 1.75, volume: 0.3 }),
    ],
    titles: [
      {
        id: 'title',
        text: "It's 50%\nDONE!",
        start: 3,
        end: 3.5,
        x: 0.5,
        y: 0.5,
        color: '#ffffff',
        size: 0.14,
      },
    ],
  }
  await t.test('validation, concurrent conditional writes, project list', async () => {
    for (const patch of [
      { width: 0 },
      { fps: 0 },
      { name: '' },
      { clips: [clip(sound, 'a')] },
      { clips: [clip({ id: 'missing' }, 'a')] },
      { clips: [clip(video, 'a', { out: 6 })] },
      { audio: [clip(silent, 'a')] },
      { clips: [clip(video, 'a'), clip(image, 'b', { start: 0.45 })] },
      { clips: [clip(video, 'a', { volume: 2.02 })] },
      { clips: [clip(image, 'a', { in: 0.25 })] },
      { titles: [{ ...base.titles[0], x: -0.1 }] },
    ])
      await req('projects', 'POST', { ...base, ...patch }, 400)
    const p = await create(base)
    assert.equal(p.version, 1)
    assert.deepEqual((await req('projects')).projects, [p])
    await req('media/' + video.id, 'DELETE', undefined, 409)
    const results = await Promise.all(
      ['first', 'second', 'third'].map((name) =>
        fetch(url + 'projects/' + p.id, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...p, name }),
        }),
      ),
    )
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409])
    project = await req('projects/' + p.id)
    assert.equal(project.version, 2)
    await req('projects/' + p.id, 'PUT', p, 409)
    assert.deepEqual(await req('projects/' + p.id), project)
  })
  await t.test('render timing, rotation, fades, title and overlapping audio', async () => {
    const j = await launch(project)
    assert.equal(j.status, 'queued')
    await req('exports/' + j.id + '/file', 'GET', undefined, 409)
    const dst = await finish(j)
    await req('exports/' + j.id, 'DELETE', undefined, 409)
    const {
      streams: [v, a],
    } = probe(dst)
    assert.deepEqual(
      [v.width, v.height, v.r_frame_rate, v.nb_frames, v.codec_name, a.codec_name],
      [320, 180, '30/1', '105', 'h264', 'aac'],
    )
    const pixels = ff(
      '-i',
      dst,
      '-map',
      '0:v',
      '-vf',
      'scale=32:18',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    )
    const sample = (frame, x = 16, y = 9) => [
      ...pixels.subarray((frame * 576 + y * 32 + x) * 3, (frame * 576 + y * 32 + x) * 3 + 3),
    ]
    const black = (frame) =>
      assert.ok(Math.max(...sample(frame)) < 20, 'gap at frame ' + frame + ' ' + sample(frame))
    black(14)
    black(15)
    assert.ok(sample(18)[0] > 80 && sample(18)[0] < 175)
    assert.ok(sample(29)[0] > 205 && sample(30)[2] > 205, 'trimmed video should cut at frame 30')
    assert.ok(sample(44)[2] < 75)
    assert.ok(sample(45)[1] > 215 && Math.max(...sample(45, 1)) < 23)
    black(68)
    assert.ok(sample(78)[0] > 210 && Math.max(...sample(78, 4)) < 20)
    assert.ok(Math.max(...pixels.subarray(90 * 1728, 91 * 1728)) > 105)
    const pcm = ff('-i', dst, '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-')
    const rms = (t) => {
      let total = 0
      for (let j = 0; j < 400; j++) total += pcm.readInt16LE((Math.round(8000 * t) + j) * 2) ** 2
      return Math.sqrt(total / 400)
    }
    assert.ok(rms(0.25) < 20 && rms(0.85) > 1800 && rms(1.6) > 400 && rms(1.9) > rms(1.6) && rms(3.2) < 20)
  })
  await t.test(
    'custom fields, speed, motion, shapes, transforms, overlapping overlays and 29.97 fps',
    async () => {
      const p = await create({
        ...base,
        fps: 29.97,
        clips: [
          clip(video, 'fx', {
            speed: 0.5,
            saturation: 0,
            contrast: 1.2,
            brightness: 1.1,
            sepia: 0.45,
            rotation: -15,
            scale: 1.1,
            opacity: 0.7,
          }),
        ],
        overlays: [
          clip(image, 'pi', { scale: 0.45, x: 0.22, y: 0.6, rotation: 90, motion: 'rise', flipX: true }),
          clip(silent, 'pv', { speed: 1.5, scale: 0.4, x: 0.7, y: 0.25 }),
        ],
        titles: [{ ...base.titles[0], shape: 'star', color: '#ff00aa', start: 0.1, end: 1.75, fadeIn: 0.15 }],
        audio: [],
      })
      const file = await finish(await launch(p))
      const {
        streams: [v],
      } = probe(file)
      assert.equal(+v.nb_frames, 60)
      assert.ok(Math.abs(+v.duration - 2) < 0.04)
    },
  )
  await t.test('dissolve and push at adjacent cuts use real frame handles', async () => {
    const p = await create({
      ...base,
      clips: [
        clip(video, 'left', { out: 0.6 }),
        clip(image, 'still', { out: 1, start: 0.6, transition: 'dissolve', transitionTime: 0.4 }),
        clip(video, 'right', { start: 1.6, in: 1, out: 2, transition: 'push', transitionTime: 0.4 }),
      ],
      titles: [],
      audio: [],
    })
    const dst = await finish(await launch(p))
    const px = ff('-i', dst, '-map', '0:v', '-vf', 'scale=32:18', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-')
    const at = (time, x) => [
      ...px.subarray(
        (Math.round(time * 30) * 576 + 9 * 32 + x) * 3,
        (Math.round(time * 30) * 576 + 9 * 32 + x) * 3 + 3,
      ),
    ]
    const mid = at(0.8, 16)
    assert.ok(mid[0] > 100 && mid[1] > 100 && mid[2] < 30, mid.toString())
    assert.ok(at(1.8, 4)[1] > 195 && at(1.8, 27)[2] > 195, [at(1.8, 4), at(1.8, 27)].toString())
  })
  await t.test('audio-only and odd-size title-only projects export concurrently', async () => {
    const one = await create({
      ...base,
      clips: [],
      titles: [],
      audio: [clip(sound, 'song', { start: 0.12, out: 1.8, speed: 2 })],
    })
    const two = await create({
      ...base,
      width: 321,
      height: 181,
      clips: [],
      titles: [{ ...base.titles[0], start: 0, end: 1.12, shadow: true, outline: 0.035, rotation: -6 }],
      audio: [],
    })
    const jobs = await Promise.all([one, two].map(launch))
    const [a, b] = await Promise.all(jobs.map(finish))
    assert.equal(+probe(a).streams[0].nb_frames, 31)
    const v = probe(b).streams[0]
    assert.deepEqual([v.width, v.height, +v.nb_frames], [321, 181, 34])
  })
  await t.test('cropped media retains its framing and accurate colour', async () => {
    const p = await create({
      ...base,
      clips: [clip(video, 'crop', { cropLeft: 0.25, cropRight: 0.25 })],
      audio: [],
      titles: [],
    })
    const dst = await finish(await launch(p))
    const px = ff(
      '-i',
      dst,
      '-map',
      '0:v',
      '-frames:v',
      '1',
      '-vf',
      'scale=32:18',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '-',
    )
    assert.ok(px[(9 * 32 + 5) * 3] < 18 && px[(9 * 32 + 11) * 3] > 210)
  })
  await t.test('cancellation, crash recovery, immutable snapshots and deletion', async () => {
    const p = await create({
      ...base,
      width: 640,
      height: 360,
      clips: [clip(image, 'long', { out: 11 })],
      titles: [],
      audio: [],
    })
    const j = await launch(p),
      other = await launch(p)
    const result = await req('exports/' + other.id, 'DELETE')
    assert.equal(result.status, 'cancelled')
    await req('exports/' + other.id, 'DELETE', undefined, 409)
    await req('projects/' + p.id, 'PUT', { ...p, width: 420, clips: [] })
    for (const project of (await req('projects')).projects)
      await req('projects/' + project.id, 'DELETE', undefined, 204)
    await req('media/' + image.id, 'DELETE', undefined, 204)
    await req('media/' + image.id + '/file', 'GET', undefined, 404)
    await stop('SIGKILL')
    await start()
    const dst = await finish(j)
    const {
      streams: [v, a],
    } = probe(dst)
    assert.deepEqual([v.width, v.height, +v.nb_frames, a.codec_name], [640, 360, 330, 'aac'])
    assert.equal((await req('exports/' + other.id)).status, 'cancelled')
    await req('projects/' + p.id, 'GET', undefined, 404)
    assert.equal((await req('media')).media.length, 4)
  })
  await t.test('many short cuts at fractional frame rate', async () => {
    const p = await create({
      ...base,
      clips: Array.from({ length: 32 }, (_, i) =>
        clip(video, 'c' + i, { start: i * 0.15, in: i % 2, out: (i % 2) + 0.15 }),
      ),
      audio: [],
      titles: [],
      fps: 23.976,
    })
    const dst = await finish(await launch(p))
    const {
      streams: [v, a],
    } = probe(dst)
    assert.equal(+v.nb_frames, 116)
    assert.ok(Math.abs(+v.duration - +a.duration) < 0.05)
  })
})

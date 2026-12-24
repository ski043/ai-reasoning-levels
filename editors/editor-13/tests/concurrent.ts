import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fixtures, TestServer, toFile, probe, ffmpeg } from './fixture'
import { blank, duration, type Project, type Job } from '../src/shared/model'
import { setTimeout as delay } from 'node:timers/promises'
fixtures()
const s = await new TestServer().start()
try {
  const clients = Array.from({ length: 8 }, (_, n) => n)
  const raws = [
    'chart.mp4',
    'red.mp4',
    'phone.mov',
    'colorcuts.mp4',
    'blue.mp4',
    'vp9.webm',
    'portrait.mov',
    'vfr-hevc.mov',
  ]
  const upload = async (n: number) => {
    const src = await s.media(raws[n])
    const p = blank('Writer ' + n, 480, 270, 24)
    p.clips = [
      {
        id: 'shot',
        mediaId: src.id,
        start: 0,
        in: 0,
        out: Math.min(src.duration!, 1.95),
        volume: 1,
        fadeIn: 0.1,
        fadeOut: 0.2,
      },
    ]
    p.titles = [
      {
        id: 'slate',
        text: 'Chapter ' + n,
        start: 0.1,
        end: 1.8,
        x: 0.5,
        y: 0.69,
        size: 0.07,
        color: '#ffffff',
        animation: 'rise',
      },
    ]
    const project = await s.call<Project>('projects', 'POST', p, 201)
    return { src, project }
  }
  const owners = await Promise.all(clients.map(upload))
  // Each editor submits the current cut, then keeps writing and reading the
  // source while other uploads finish. Interrupt the server with work queued.
  const jobs = await Promise.all(owners.map(item => s.render(item.project.id)))
  assert.equal((await s.call<Job>('exports/' + jobs[7].id, 'DELETE')).status, 'cancelled')
  await Promise.all([
    ...owners.map(async ({ src, project }, n) => {
      let current = project
      for (let k = 1; k <= 12; k++) {
        const old = current
        current = await s.call<Project>('projects/' + current.id, 'PUT', {
          ...current,
          name: 'Changed ' + n + ' ' + k,
          titles: [],
        })
        assert.equal(current.version, k + 1)
        if (k % 3 === 0) await s.call('projects/' + old.id, 'PUT', old, 409)
        const res = await fetch(s.base + '/api/media/' + src.id + '/file', {
          headers: { range: 'bytes=16-58' },
        })
        assert.equal(res.status, 206)
        assert.ok(
          Buffer.from(await res.arrayBuffer()).equals(readFileSync(toFile(raws[n])).subarray(16, 59)),
        )
      }
    }),
    ...clients.map(n => s.media(n % 2 ? 'rainbow.jpg' : 'tone.wav')),
  ])
  await delay(60)
  const states = await Promise.all(jobs.map(j => s.call<Job>('exports/' + j.id)))
  console.log('Before crash', states.map(j => j.status).join(', '))
  await s.stop(true)
  await s.start()
  assert.equal((await s.call('media')).media.length, 16)
  assert.equal((await s.call('projects')).projects.length, 8)
  assert.equal((await s.call<Job>('exports/' + jobs[7].id)).status, 'cancelled')
  await Promise.all(jobs.slice(0, -1).map((job, n) => s.wait(job.id, states[n].progress)))
  for (const n of clients) {
    const { project } = owners[n]
    const now = await s.call<Project>('projects/' + project.id)
    assert.equal(now.name, 'Changed ' + n + ' 12')
    if (n < 7) {
      const path = s.output(jobs[n].id)
      const meta = probe(path)
      assert.equal(+meta.streams[0].nb_frames, Math.ceil(duration(project) * 24 - 1e-5))
      assert.equal(meta.streams[1].codec_name, 'aac')
      ffmpeg(['-xerror', '-i', path, '-map', '0:v', '-map', '0:a', '-f', 'null', '-'])
    }
  }
  console.log(
    '✓ 8 clients, 16 uploads, 96 range reads and saves, 32 rejected stale writes, 1 cancellation, crash restart, 7 complete MP4s decoded',
  )
} finally {
  await s.close()
}

// Stream a valid movie padded with an ISO BMFF free-space box. Neither the
// generator nor the receiver should need to hold a 2 GiB ArrayBuffer.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, statfsSync } from 'node:fs'
import { request } from 'node:http'
import { blank, type Media } from '../src/shared/model'
import { TestServer, fixtures, probe, toFile, work } from './fixture'

const bytes = Number(process.env.FILE_SIZE || 2 * 1024 ** 3)
const free = statfsSync(work)
assert.ok(
  free.bavail * free.bsize > bytes + 1024 ** 3,
  'Free space for this test must exceed the upload size by 1 GiB',
)
fixtures()
const s = await new TestServer().start()
try {
  const input = readFileSync(toFile('red.mp4'))
  const padding = Buffer.alloc(8)
  padding.writeUInt32BE(bytes - input.length, 0)
  padding.write('free', 4)
  const end = Buffer.from('cutroom-large-file-range-check')
  const chunk = Buffer.alloc(1024 ** 2)
  const req = request(s.base + '/api/media?name=large.mp4', {
    method: 'POST',
    headers: { 'Content-Length': bytes, 'Content-Type': 'video/mp4' },
  })
  const response = once(req, 'response')
  req.write(input)
  req.write(padding)
  let background: Promise<any> | undefined
  let left = bytes - input.length - padding.length - end.length
  while (left > 0) {
    const size = Math.min(left, chunk.byteLength)
    if (!req.write(chunk.subarray(0, size))) await once(req, 'drain')
    left -= size
    if (!background && left < bytes * 0.8)
      background = Promise.all([
        s.media('tone.wav'),
        s.call('projects', 'POST', blank('Still editing'), 201),
      ])
  }
  req.end(end)
  const [r] = await response
  let content = ''
  for await (const b of r) content += b.toString()
  assert.equal(r.statusCode, 201, content)
  const item = JSON.parse(content) as Media
  assert.deepEqual([item.type, item.duration, item.width, item.height], ['video', 3, 320, 180])
  const [audio, project] = await background!
  assert.equal(audio.type, 'audio')
  assert.equal(project.name, 'Still editing')
  const saved = await s.call('projects/' + project.id, 'PUT', {
    ...project,
    width: 320,
    height: 180,
    clips: [{ id: '1', mediaId: item.id, start: 0, in: 1, out: 2, volume: 1, fadeIn: 0, fadeOut: 0 }],
  })
  await s.stop(true)
  await s.start()
  const file = s.base + '/api/media/' + item.id + '/file'
  const tail = await fetch(file, { headers: { Range: 'bytes=-' + end.length } })
  assert.equal(tail.status, 206)
  assert.equal(
    tail.headers.get('content-range'),
    'bytes ' + (bytes - end.length) + '-' + (bytes - 1) + '/' + bytes,
  )
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), end)
  assert.equal((await s.call('projects/' + project.id)).version, saved.version)
  const job = await s.render(saved.id)
  await s.wait(job.id)
  assert.equal(probe(s.output(job.id)).streams[0].nb_frames, '30')
  console.log(
    '✓ Streamed',
    bytes,
    'bytes alongside a second upload and edit, read the last range after restart, and exported a one-second cut',
  )
} finally {
  await s.close()
}

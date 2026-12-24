// Optional full-size integration check. Streams a valid MP4 with a large ISO
// free-space box without allocating a 2 GiB request buffer or a second copy.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

fs.mkdirSync('.work', { recursive: true })
const dir = fs.mkdtempSync(path.resolve('.work', 'large-'))
const server = spawn('./start.sh', {
  env: { ...process.env, PORT: '0', DATA_DIR: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
try {
  const port = Number(
    String((await once(server.stdout, 'data'))[0])
      .trim()
      .split(' ')
      .at(-1),
  )
  const size = 2 * 1024 ** 3
  const video = fs.readFileSync('public/studio/Lookout.mp4')
  const header = Buffer.alloc(8)
  header.writeUInt32BE(size - video.length)
  header.write('free', 4)
  const block = Buffer.alloc(1024 ** 2, 0x35)
  function* body() {
    yield video
    yield header
    for (let left = size - video.length - 8; left > 0; left -= block.length)
      yield block.subarray(0, Math.min(left, block.length))
  }
  const req = http.request({
    hostname: 'localhost',
    port,
    path: '/api/media?name=full-size.mp4',
    method: 'POST',
    headers: { 'content-length': size },
  })
  const reply = once(req, 'response')
  await pipeline(Readable.from(body()), req)
  const [res] = await reply
  let raw = ''
  for await (const part of res) raw += part
  assert.equal(res.statusCode, 201, raw)
  const m = JSON.parse(raw)
  assert.equal(m.duration, 7)
  const media = 'http://localhost:' + port + '/api/media/' + m.id
  const tail = await fetch(media + '/file', { headers: { range: 'bytes=-64' } })
  assert.equal(tail.status, 206)
  assert.equal(tail.headers.get('content-range'), 'bytes ' + (size - 64) + '-' + (size - 1) + '/' + size)
  assert.deepEqual(Buffer.from(await tail.arrayBuffer()), block.subarray(0, 64))
  assert.equal((await fetch(media, { method: 'DELETE' })).status, 204)
  console.log('Verified upload, end-of-file range and deletion for ' + size + ' bytes.')
} finally {
  const done = once(server, 'close')
  server.kill()
  await done
  fs.rmSync(dir, { recursive: true, force: true })
}

// Optional test requiring at least 2 GiB of available disk space.
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import assert from 'node:assert/strict'
mkdirSync('.checks', { recursive: true })
const path = mkdtempSync(join(process.cwd(), '.checks', 'limit-'))
const server = spawn('./start.sh', [], {
  env: { ...process.env, DATA_DIR: path, PORT: 0 },
  stdio: ['ignore', 'pipe', 'inherit']
})
try {
  const [line] = await once(server.stdout, 'data')
  const url = line.toString().match(/http:\/\/localhost:\d+/)[0] + '/api/media'
  const size = 2 * 1024 ** 3
  const data = readFileSync('public/starter/Summit glow.mp4')
  // ISO BMFF free-space box expands this valid movie to exactly 2 GiB.
  const atom = Buffer.alloc(8)
  atom.writeUInt32BE(size - data.length)
  atom.write('free', 4)
  const blocks = Buffer.alloc(1024 * 512)
  const tail = Buffer.from('Tail of the upload')
  const req = request(url + '?name=boundary.mp4', {
    method: 'POST',
    headers: { 'content-type': 'video/mp4', 'content-length': size }
  })
  req.setTimeout(180000)
  const wait = once(req, 'response')
  req.write(data)
  req.write(atom)
  let left = size - data.length - atom.length - tail.length
  while (left > 0) {
    const n = Math.min(blocks.length, left)
    if (!req.write(blocks.subarray(0, n))) await once(req, 'drain')
    left -= n
  }
  req.end(tail)
  const [res] = await wait
  let text = ''
  for await (const b of res) text += b
  console.log('Upload', size, res.statusCode, text)
  assert.equal(res.statusCode, 201)
  const item = JSON.parse(text)
  const end = await fetch(url + '/' + item.id + '/file', { headers: { range: 'bytes=-' + tail.length } })
  console.log(end.status, end.headers.get('content-range'))
  assert.equal(end.status, 206)
  assert.equal(await end.text(), tail.toString())
  const deleted = await fetch(url + '/' + item.id, { method: 'DELETE' })
  assert.equal(deleted.status, 204)
} finally {
  const exit = once(server, 'exit')
  server.kill('SIGTERM')
  await exit
  rmSync(path, { recursive: true, force: true })
}

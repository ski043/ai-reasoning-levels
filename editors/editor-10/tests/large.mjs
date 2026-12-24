import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, rmSync, mkdtempSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
mkdirSync('.test', { recursive: true })
const dir = mkdtempSync(resolve('.test/large-'))
const server = spawn('./start.sh', {
  env: { ...process.env, PORT: 0, DATA_DIR: dir },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const [line] = await once(server.stdout, 'data')
const url = 'http://localhost:' + line.toString().trim().split(' ').at(-1) + '/api/media'
try {
  const size = 2 * 1024 ** 3
  const head = Buffer.alloc(44)
  head.write('RIFF')
  head.writeUInt32LE(size - 8, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(2, 22)
  head.writeUInt32LE(48000, 24)
  head.writeUInt32LE(192000, 28)
  head.writeUInt16LE(4, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(size - 44, 40)
  const chunk = Buffer.alloc(1024 * 1024)
  async function* wav() {
    yield head
    for (let i = 44; i < size; i += chunk.length)
      yield chunk.subarray(0, Math.min(chunk.length, size - i))
  }
  const res = await fetch(url + '?name=large.wav', {
    method: 'POST',
    body: wav(),
    duplex: 'half',
    headers: { 'Content-Length': String(size) },
  })
  const m = await res.json()
  console.log(res.status, m)
  assert.equal(res.status, 201)
  const range = await fetch(url + '/' + m.id + '/file', { headers: { Range: 'bytes=-32' } })
  assert.equal(range.status, 206)
  console.log(range.headers.get('content-range'))
  assert.equal((await range.arrayBuffer()).byteLength, 32)
  assert.equal((await fetch(url + '/' + m.id, { method: 'DELETE' })).status, 204)
} finally {
  server.kill('SIGTERM')
  await once(server, 'exit')
  rmSync(dir, { recursive: true })
}

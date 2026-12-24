import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import { type Contents, magic, prefixLength } from '../shared/backup'
import { projectMedia } from '../shared/model'
import { type Storage, original, publicMedia } from './storage'

export async function backup(db: Storage, id: string, res: ServerResponse, head: boolean) {
  const project = db.project(id)
  const media = projectMedia(project).map(key => {
    const m = db.media(key)
    return { ...publicMedia(m), bytes: m.bytes }
  })
  const contents: Contents = { project, media }
  const index = Buffer.from(JSON.stringify(contents))
  const prefix = Buffer.alloc(prefixLength)
  prefix.write(magic)
  prefix.writeUInt32LE(index.length, 8)
  const filename = project.name.replace(/[\x00-\x1f"<>:/\\|?*]/g, '_').slice(0, 160) + '.cutroom'
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'no-store',
    'Content-Length': prefixLength + index.length + media.reduce((size, m) => size + m.bytes, 0),
    'Content-Disposition':
      "attachment; filename*=UTF-8''" +
      encodeURIComponent(filename).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16)),
  }
  if (head) {
    res.writeHead(200, headers)
    res.end()
    return
  }
  const token = randomUUID()
  db.atomic(() => db.refs('backup', token, project))
  async function* stream() {
    yield prefix
    yield index
    for (const m of media) yield* createReadStream(original(m.id))
  }
  try {
    res.writeHead(200, headers)
    await pipeline(stream(), res)
  } finally {
    db.atomic(() => db.refs('backup', token))
    db.collect()
  }
}

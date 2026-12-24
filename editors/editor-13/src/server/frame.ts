import { fork, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream, rmSync, statSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { duration, frameCeil, mediaIds, type AssetMap } from '../shared/model'
import { HttpError, invalid } from '../shared/validation'
import { Pool } from './process'
import { scratch, type Storage } from './storage'

const stills = new Pool(1)
let active: ChildProcess | undefined
export function stopStills() {
  stills.stop()
  active?.kill('SIGTERM')
}
export async function frameGrab(
  db: Storage,
  projectId: string,
  n: number,
  version: number | undefined,
  res: ServerResponse,
) {
  const project = db.project(projectId)
  if (!Number.isInteger(n) || n < 0 || n >= frameCeil(duration(project), project.fps))
    throw invalid('Choose a frame inside this project.')
  if (version != null && version !== project.version)
    throw new HttpError(409, 'The project changed. Save the project and capture the frame again.')
  const assets: AssetMap = {}
  for (const key of mediaIds(project)) assets[key] = db.media(key)
  const id = randomUUID()
  const path = join(scratch, id + '.png')
  db.atomic(() => db.refs('still', id, project))
  try {
    await stills.run(async () => {
      if (res.destroyed) return
      const proc = (active = fork(fileURLToPath(new URL('./render.mjs', import.meta.url)), [], {
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      }))
      const stop = () => proc.kill('SIGTERM')
      const deadline = setTimeout(stop, 120000)
      res.once('close', stop)
      try {
        await new Promise<void>((resolve, reject) => {
          proc.once('error', reject)
          proc.once('close', code =>
            code === 0 ? resolve() : reject(Error('Still frame render stopped.')),
          )
          proc.send({ id, assets, project, still: n })
        })
      } finally {
        res.off('close', stop)
        clearTimeout(deadline)
        active = undefined
      }
    })
    if (res.destroyed) return
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': statSync(path).size,
      'Cache-Control': 'no-store',
    })
    await pipeline(createReadStream(path), res)
  } finally {
    rmSync(path, { force: true })
    db.atomic(() => db.refs('still', id))
    db.collect()
  }
}

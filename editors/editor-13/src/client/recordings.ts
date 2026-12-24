import { uid } from '../shared/model'

export type Channel = 'Screen' | 'Camera' | 'Microphone'
export type Source = { kind: Channel; stream: MediaStream }
export type Recording = {
  id: string
  projectId: string
  at: number
  sources: Channel[]
  created: number
}
export type RecordedFile = { kind: Channel; file: File }
export type Mode = 'Screen' | 'Camera' | 'Screen + camera'

export const releaseSources = (sources: Source[]) =>
  sources.forEach(s => s.stream.getTracks().forEach(t => t.stop()))
export async function connectSources(mode: Mode, mic: boolean, system: boolean, signal: AbortSignal) {
  const sources: Source[] = []
  const release = () => releaseSources(sources)
  signal.addEventListener('abort', release, { once: true })
  try {
    const devices = navigator.mediaDevices
    if (!window.MediaRecorder || !devices?.getUserMedia)
      throw Error('Recording needs camera access on localhost or HTTPS.')
    if (mode !== 'Camera') {
      if (!devices.getDisplayMedia) throw Error('Screen capture is unavailable in this browser.')
      const stream = await devices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: system,
      })
      sources.push({ kind: 'Screen', stream })
      signal.throwIfAborted()
    }
    const camera = mode !== 'Screen'
    if (camera || mic) {
      const stream = await devices.getUserMedia({
        video: camera
          ? { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
          : false,
        audio: mic ? { echoCancellation: true, noiseSuppression: true } : false,
      })
      if (stream.getVideoTracks().length)
        sources.push({ kind: 'Camera', stream: new MediaStream(stream.getVideoTracks()) })
      if (stream.getAudioTracks().length)
        sources.push({ kind: 'Microphone', stream: new MediaStream(stream.getAudioTracks()) })
      signal.throwIfAborted()
    }
    if (!sources.length || sources.some(s => s.stream.getTracks().some(t => t.readyState === 'ended')))
      throw Error('A source stopped during setup. Reconnect to try again.')
    return sources
  } catch (e) {
    release()
    throw e
  } finally {
    signal.removeEventListener('abort', release)
  }
}

// Keep unfinished takes in this browser until the media and project have both
// been saved. The journal stores Blobs by reference, one short chunk at a time.
let database: Promise<IDBDatabase> | undefined
function open() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('cutroom-recordings', 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('takes', { keyPath: 'id' })
      req.result.createObjectStore('chunks')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
  return database
}
async function transaction<T>(write: boolean, fn: (t: IDBObjectStore, c: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(['takes', 'chunks'], write ? 'readwrite' : 'readonly')
    const r = fn(tx.objectStore('takes'), tx.objectStore('chunks'))
    tx.oncomplete = () => resolve(r.result)
    tx.onabort = () => reject(tx.error)
  })
}
const lockName = (id: string) => 'cutroom.recording.' + id
export async function previousRecordings(projectId: string) {
  const takes: Recording[] = await transaction(false, t => t.getAll())
  const busy = await navigator.locks?.query()
  return takes
    .filter(r => r.projectId === projectId && !busy?.held?.some(l => l.name === lockName(r.id)))
    .sort((a, b) => b.created - a.created)
}
function saveChunk(r: Recording, index: number, part: number, blob: Blob) {
  return transaction(true, (takes, chunks) => {
    if (!part) takes.put(r)
    return chunks.put(blob, [r.id, index, part])
  })
}
export async function removeRecording(id: string) {
  await transaction(true, (takes, chunks) => {
    chunks.delete(IDBKeyRange.bound([id], [id, Infinity]))
    return takes.delete(id)
  })
}
function toFile(take: Recording, kind: Channel, chunks: Blob[]): RecordedFile {
  const type = chunks[0].type,
    ext = type.includes('mp4') ? (kind === 'Microphone' ? 'm4a' : 'mp4') : 'webm'
  const name =
    kind +
    ' ' +
    new Date(take.created).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-') +
    '.' +
    ext
  return { kind, file: new File(chunks, name, { type }) }
}
export async function recoverRecording(r: Recording) {
  const files: RecordedFile[] = []
  for (const [index, kind] of r.sources.entries()) {
    const chunks: Blob[] = await transaction(false, (_, c) =>
      c.getAll(IDBKeyRange.bound([r.id, index], [r.id, index, Infinity])),
    )
    if (chunks.length) files.push(toFile(r, kind, chunks))
  }
  return files
}
export class CaptureSession {
  take: Recording
  private channels: { recorder: MediaRecorder; chunks: Blob[]; bytes: number }[] = []
  private writing: Promise<unknown> = Promise.resolve()
  private unlock?: () => void
  private stopped = false
  private queue: Promise<void>[] = []
  private announced = false
  constructor(
    sources: Source[],
    projectId: string,
    at: number,
    stop: () => void,
    warn: (msg: string) => void,
  ) {
    this.take = { id: uid(), at, created: Date.now(), projectId, sources: sources.map(s => s.kind) }
    for (const { kind, stream } of sources) {
      const audio = kind === 'Microphone'
      const formats = audio
        ? ['audio/webm;codecs=opus', 'audio/mp4']
        : ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/mp4']
      const mimeType = formats.find(f => MediaRecorder.isTypeSupported(f))
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 160000,
        ...(audio ? {} : { videoBitsPerSecond: kind === 'Screen' ? 7500000 : 4000000 }),
      })
      const channel = { recorder, chunks: [] as Blob[], bytes: 0 },
        index = this.channels.length
      this.channels.push(channel)
      recorder.ondataavailable = e => {
        const blob = e.data
        if (!blob.size) return
        const n = channel.chunks.push(blob) - 1
        channel.bytes += blob.size
        this.writing = this.writing
          .then(() => saveChunk(this.take, index, n, blob))
          .catch(() => {
            if (!this.announced)
              warn(
                'Local recovery storage is full or unavailable. Keep this tab open until import finishes.',
              )
            this.announced = true
          })
        if (!this.stopped && channel.bytes > 1.94 * 1024 ** 3) {
          warn('Recording stopped near the 2 GB file limit.')
          stop()
        }
      }
      this.queue.push(
        new Promise<void>(resolve => {
          recorder.onstop = () => {
            resolve()
            if (!this.stopped) stop()
          }
        }),
      )
      recorder.onerror = () => {
        warn('A device stopped recording. Keeping the captured portion.')
        stop()
      }
    }
  }
  start() {
    const release = new Promise<void>(resolve => {
      this.unlock = resolve
    })
    void navigator.locks?.request(lockName(this.take.id), () => release).catch(() => {})
    try {
      for (const c of this.channels) c.recorder.start(1000)
    } catch (err) {
      this.stopped = true
      this.unlock?.()
      for (const c of this.channels) if (c.recorder.state !== 'inactive') c.recorder.stop()
      throw err
    }
  }
  pause(paused: boolean) {
    for (const c of this.channels) {
      if (paused && c.recorder.state === 'recording') c.recorder.pause()
      if (!paused && c.recorder.state === 'paused') c.recorder.resume()
    }
  }
  async finish() {
    if (this.stopped) return []
    this.stopped = true
    for (const c of this.channels) if (c.recorder.state !== 'inactive') c.recorder.stop()
    await Promise.all(this.queue)
    await this.writing
    this.unlock?.()
    return this.channels.flatMap(({ chunks }, n) =>
      chunks.length ? [toFile(this.take, this.take.sources[n], chunks)] : [],
    )
  }
}

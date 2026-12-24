import { spawn, type ChildProcess } from 'node:child_process'

export const children = new Set<ChildProcess>()
export function track<T extends ChildProcess>(proc: T): T {
  children.add(proc)
  proc.once('close', () => children.delete(proc))
  return proc
}
export function stopChildren() {
  for (const proc of children) proc.kill('SIGKILL')
}

// Local, self-contained files only. Playlists, devices and URL demuxers have no
// role in an upload and must not be able to open additional resources.
const formats = [
  'mov',
  'mp4',
  'm4a',
  '3gp',
  '3g2',
  'mj2',
  'matroska',
  'webm',
  'avi',
  'mpeg',
  'mpegts',
  'mpegvideo',
  'asf',
  'flv',
  'ogg',
  'dv',
  'mxf',
  'h264',
  'hevc',
  'ivf',
  'wav',
  'aiff',
  'mp3',
  'aac',
  'flac',
  'ac3',
  'ape',
  'wv',
  'caf',
  'opus',
  'amr',
  'au',
  'w64',
  'tta',
  'mpc',
  'mpc8',
  'dts',
  'mp2',
  'eac3',
  'aifc',
  'loas',
  'png_pipe',
  'jpeg_pipe',
  'bmp_pipe',
  'tiff_pipe',
  'webp_pipe',
  'jpegxl_pipe',
  'jpegxl_anim',
  'gif',
  'gif_pipe',
  'apng',
  'jpegls_pipe',
  'mjpeg',
  'qoi_pipe',
  'ppm_pipe',
  'pgm_pipe',
  'pam_pipe',
  'ico',
  'psd_pipe',
  'j2k_pipe',
  'exr_pipe',
  'dpx_pipe',
  'tga_pipe',
].join(',')
export const localInput = [
  '-protocol_whitelist',
  'file,pipe',
  '-format_whitelist',
  formats,
  '-threads',
  '2',
]
export const ff = [
  '-hide_banner',
  '-nostdin',
  '-v',
  'error',
  '-filter_threads',
  '2',
  '-filter_complex_threads',
  '2',
  '-y',
]
type Options = {
  timeout?: number
  onChunk?: (chunk: Buffer) => void
  allowErrors?: boolean
  maxOutput?: number
  signal?: AbortSignal
}
export function run(command: string, args: string[], opts: Options = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = track(spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], signal: opts.signal }))
    const chunks: Buffer[] = []
    let errors = '',
      bytes = 0
    let reason = ''
    const timer = setTimeout(() => {
      reason = 'Media processing timed out.'
      proc.kill('SIGKILL')
    }, opts.timeout ?? 120000)
    proc.stdout.on('data', (b: Buffer) => {
      if (opts.onChunk) {
        opts.onChunk(b)
        return
      }
      bytes += b.length
      if (bytes > (opts.maxOutput ?? 16 * 1024 * 1024)) {
        reason = 'Too much media metadata.'
        proc.kill('SIGKILL')
      } else chunks.push(b)
    })
    proc.stderr.on('data', (b: Buffer) => {
      errors = (errors + b.toString()).slice(-2000)
    })
    proc.once('error', e => {
      clearTimeout(timer)
      reject(e)
    })
    proc.once('close', code => {
      clearTimeout(timer)
      if (reason || (code !== 0 && !opts.allowErrors))
        reject(new Error(reason || errors.trim() || command + ' failed.'))
      else resolve(Buffer.concat(chunks))
    })
  })
}
export class Pool {
  queue: Array<() => void> = []
  active = 0
  stopped = false
  constructor(public limit: number) {}
  async run<T>(work: () => Promise<T>) {
    if (this.active >= this.limit) await new Promise<void>(r => this.queue.push(r))
    if (this.stopped) throw new Error('Server is stopping')
    this.active++
    try {
      return await work()
    } finally {
      this.active--
      this.queue.shift()?.()
    }
  }
  stop() {
    this.stopped = true
    this.queue.splice(0).forEach(fn => fn())
  }
}

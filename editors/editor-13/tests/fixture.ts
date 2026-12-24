import assert from 'node:assert/strict'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { type Job, type Media } from '../src/shared/model'

export const work = resolve('.work')
export const inputs = join(work, 'fixtures')
mkdirSync(inputs, { recursive: true })
export const toFile = (name: string) => join(inputs, name)
export function ffmpeg(args: string[], opts: { file?: string; input?: Buffer } = {}) {
  return execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-hide_banner',
      '-nostdin',
      '-filter_threads',
      '2',
      '-threads',
      '2',
      ...args,
      ...(opts.file ? [opts.file] : []),
    ],
    { maxBuffer: 128 * 1024 * 1024, timeout: 120000, input: opts.input },
  )
}
export function probe(path: string) {
  return JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], {
      timeout: 20000,
    }).toString(),
  )
}
function make(name: string, ...args: string[]) {
  if (existsSync(toFile(name))) return
  ffmpeg(args, { file: toFile(name) })
}
export function fixtures() {
  make(
    'red.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=320x180:duration=3:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=500:duration=3:sample_rate=48000',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-g',
    '12',
    '-preset',
    'ultrafast',
    '-threads',
    '2',
    '-c:a',
    'aac',
  )
  make(
    'long-sound.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=320x180:duration=1:rate=24',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=560:duration=4:sample_rate=48000',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-preset',
    'ultrafast',
    '-c:a',
    'aac',
  )
  make(
    'late-sound.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=blue:size=320x180:duration=3:rate=30',
    '-itsoffset',
    '0.6',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=310:duration=1:sample_rate=48000',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-preset',
    'ultrafast',
    '-c:a',
    'aac',
  )
  make('portrait.mov', '-display_rotation', '90', '-i', toFile('red.mp4'), '-c', 'copy')
  make(
    'blue.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=blue:size=180x320:duration=2:rate=60',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '30',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-threads',
    '2',
  )
  make(
    'stereo.wav',
    '-f',
    'lavfi',
    '-i',
    'aevalsrc=0.25*sin(2*PI*310*t)|0.18*sin(2*PI*800*t):s=44100:d=4',
    '-c:a',
    'pcm_s16le',
  )
  make(
    'tone.wav',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=200:sample_rate=48000:duration=4',
    '-c:a',
    'pcm_s16le',
  )
  make(
    'greenscreen.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=lime:size=320x180:duration=2:rate=30',
    '-vf',
    'drawbox=x=110:y=50:w=100:h=80:color=red:t=fill',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-g',
    '15',
    '-threads',
    '2',
    '-preset',
    'ultrafast',
  )
  make(
    'anamorphic.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=red:size=240x180:duration=1:rate=30',
    '-vf',
    'setsar=4/3',
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-preset',
    'ultrafast',
  )
  make('anamorphic-portrait.mov', '-display_rotation', '90', '-i', toFile('anamorphic.mp4'), '-c', 'copy')
  make(
    'prores-alpha.mov',
    '-f',
    'lavfi',
    '-i',
    'color=c=red@0.5:s=320x180:d=1:r=30,format=yuva444p10le',
    '-c:v',
    'prores_ks',
    '-profile:v',
    '4',
    '-threads',
    '2',
    '-pix_fmt',
    'yuva444p10le',
  )
  make(
    'alpha-vp9.webm',
    '-f',
    'lavfi',
    '-i',
    'color=c=red@0.5:s=320x180:d=1:r=30,format=yuva420p',
    '-c:v',
    'libvpx-vp9',
    '-threads',
    '2',
    '-auto-alt-ref',
    '0',
    '-cpu-used',
    '5',
    '-pix_fmt',
    'yuva420p',
  )
  make('green.png', '-f', 'lavfi', '-i', 'color=c=lime:s=120x120', '-frames:v', '1', '-threads', '1')
  make('rainbow.jpg', '-f', 'lavfi', '-i', 'testsrc=size=451x259', '-frames:v', '1', '-threads', '1')
  const jpeg = readFileSync(toFile('rainbow.jpg'))
  const orientation = Buffer.from(
    'ffe100224578696600004d4d002a00000008000101120003000000010006000000000000',
    'hex',
  )
  writeFileSync(toFile('rotated.jpg'), Buffer.concat([jpeg.subarray(0, 2), orientation, jpeg.subarray(2)]))
  make(
    'chart.mp4',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=480x270:rate=30000/1001:duration=4',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=620:duration=4',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'ultrafast',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-movflags',
    'faststart',
  )
  make(
    'colorcuts.mp4',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=320x180:d=1:r=30',
    '-f',
    'lavfi',
    '-i',
    'color=red:s=320x180:d=1:r=30',
    '-f',
    'lavfi',
    '-i',
    'color=lime:s=320x180:d=1:r=30',
    '-filter_complex',
    '[0][1][2]concat=n=3:v=1:a=0[out]',
    '-map',
    '[out]',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-threads',
    '2',
  )
  make(
    'vp9.webm',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x200:rate=25:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=380:duration=2',
    '-c:v',
    'libvpx-vp9',
    '-speed',
    '8',
    '-threads',
    '2',
    '-c:a',
    'libopus',
  )
  make(
    'phone.mov',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=480x270:duration=2:rate=24',
    '-c:v',
    'prores_ks',
    '-profile:v',
    '0',
    '-threads',
    '2',
  )
  make(
    'vfr-hevc.mov',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=480x270:duration=2:rate=30',
    '-vf',
    "select='if(lt(t,1),1,not(mod(n,2)))'",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx265',
    '-x265-params',
    'pools=1:frame-threads=1:log-level=error',
    '-preset',
    'ultrafast',
    '-tag:v',
    'hvc1',
    '-pix_fmt',
    'yuv420p10le',
  )
  for (const signal of ['arib-std-b67', 'smpte2084'])
    make(
      'hdr-' + signal + '.mov',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:duration=1:rate=24',
      '-pix_fmt',
      'yuv420p10le',
      '-threads',
      '2',
      '-c:v',
      'libx265',
      '-preset',
      'ultrafast',
      '-x265-params',
      'pools=1:frame-threads=1:log-level=error:colorprim=9:colormatrix=9:transfer=' +
        (signal === 'smpte2084' ? 16 : 18),
      '-tag:v',
      'hvc1',
    )
  make(
    'alpha.png',
    '-f',
    'lavfi',
    '-i',
    'color=white@0.5:size=240x160,format=rgba',
    '-frames:v',
    '1',
    '-threads',
    '1',
  )
  make(
    'pauses.wav',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=400:duration=6:sample_rate=16000',
    '-af',
    "volume=0:enable='lt(t,1)+between(t,2,3)+gt(t,5)'",
  )
  make('tone.mp3', '-i', toFile('tone.wav'), '-c:a', 'libmp3lame')
  make('compressed.flac', '-i', toFile('tone.wav'))
}
export class TestServer {
  dir = mkdtempSync(join(work, 'test-'))
  proc?: ChildProcess
  base = ''
  logs = ''
  async start() {
    const child = (this.proc = spawn('./start.sh', [], {
      env: { ...process.env, PORT: '0', DATA_DIR: this.dir },
      stdio: ['ignore', 'pipe', 'pipe'],
    }))
    this.logs = ''
    child.stderr.on('data', d => {
      this.logs += d
      if (process.env.TEST_LOG) process.stderr.write(d)
    })
    this.base = await new Promise<string>((success, fail) => {
      const timer = setTimeout(() => fail(new Error('Server timeout ' + this.logs)), 30000)
      child.once('exit', () => {
        clearTimeout(timer)
        fail(new Error(this.logs))
      })
      child.stdout.on('data', d => {
        const match = /http:\/\/localhost:(\d+)/.exec(String(d))
        if (match) {
          clearTimeout(timer)
          success(match[0])
        }
      })
    })
    return this
  }
  async stop(hard = false) {
    const prev = this.proc
    if (prev && prev.exitCode === null && prev.signalCode === null) {
      prev.kill(hard ? 'SIGKILL' : 'SIGTERM')
      await once(prev, 'exit')
    }
    this.proc = undefined
  }
  async close() {
    await this.stop()
    if (process.env.KEEP_TEST_DATA) console.log(this.dir)
    else rmSync(this.dir, { force: true, recursive: true })
  }
  async call<T = any>(path: string, method = 'GET', body?: unknown, status = 200): Promise<T> {
    const raw = Buffer.isBuffer(body)
    const response = await fetch(this.base + '/api/' + path, {
      method,
      headers: body && !raw ? { 'Content-Type': 'application/json' } : {},
      body: raw ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined,
    })
    const data = status === 204 && response.status === 204 ? undefined : await response.json()
    assert.equal(
      response.status,
      status,
      method +
        ' ' +
        path +
        ' got ' +
        response.status +
        ': ' +
        JSON.stringify(data)?.slice(0, 350) +
        '\n' +
        this.logs.slice(-400),
    )
    if (status >= 400) assert.ok(typeof data.error === 'string' && data.error.length > 4)
    return data
  }
  async media(name: string) {
    return this.call<Media>(
      'media?name=' + encodeURIComponent(name),
      'POST',
      readFileSync(toFile(name)),
      201,
    )
  }
  async render(id: string) {
    const job = await this.call<Job>('projects/' + id + '/exports', 'POST', undefined, 202)
    assert.equal(job.progress, 0)
    assert.equal(job.status, 'queued')
    return job
  }
  async wait(id: string, prev = 0, timeout = 180000) {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      const job = await this.call<Job>('exports/' + id)
      assert.ok(job.progress >= prev && job.progress <= 1)
      if (job.status === 'done') {
        assert.equal(job.progress, 1)
        return job
      }
      if (job.status === 'failed' || job.status === 'cancelled')
        throw Error(String(job.error) + '\n' + this.logs)
      prev = job.progress
      await delay(150)
    }
    throw Error('Timeout waiting for ' + id + '\n' + this.logs)
  }
  output(id: string) {
    return join(this.dir, 'exports', id + '.mp4')
  }
}

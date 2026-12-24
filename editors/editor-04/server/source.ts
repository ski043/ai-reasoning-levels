import fs from 'node:fs'
import path from 'node:path'
import { dirs } from './config.ts'
import type { MediaRow } from './db.ts'

export const mediaDir = (id: string) => path.join(dirs.media, id)
export const originalPath = (id: string) => path.join(mediaDir(id), 'original')
/** The file that pictures and sound are read from. */
export const sourcePath = (m: MediaRow) => path.join(mediaDir(m.id), m.internal.raster ? 'raster.png' : m.internal.work ?? 'original')
export const pcmPath = (id: string) => path.join(mediaDir(id), 'sound.pcm')

const indexes = new Map<string, Float64Array>()
/** Times of all frames of a video, in order. */
export function frameTimes(id: string): Float64Array {
  let x = indexes.get(id)
  if (!x) {
    try { const b = fs.readFileSync(path.join(mediaDir(id), 'frames.idx')); x = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) } catch { x = new Float64Array(0) }
    if (indexes.size > 200) indexes.clear()
    indexes.set(id, x)
  }
  return x
}
export const forgetTimes = (id: string) => indexes.delete(id)

/** The frame that is on screen at time t: the last one that starts at or before it. */
function shownFrame(times: Float64Array, t: number): number {
  let lo = 0, hi = times.length - 1
  if (hi < 0) return t
  if (t <= times[0]) return times[0]
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (times[mid] <= t) lo = mid; else hi = mid - 1 }
  return times[lo]
}

export const DEINTERLACE = 'bwdif=mode=send_frame:parity=auto:deint=interlaced,'

/**
 * ffmpeg input options and filters that give frames at a steady rate, where frame k shows
 * the file at t0 + k / rate. Works for files whose own frame rate changes all the time: the
 * search starts at the frame that is already on screen at t0, however long ago it began.
 */
export function steadyFrames(m: MediaRow, t0: number, rate: string, w: number, h: number, format: string): { input: string[]; filter: string } {
  const input: string[] = []
  const i = m.internal
  if (i.alphaDecoder) input.push('-c:v', i.alphaDecoder)
  const color = `scale=${w}:${h}:flags=bicubic+accurate_rnd+full_chroma_int:in_color_matrix=${i.matrix}${i.hdr ? ':out_primaries=bt709:out_transfer=bt709' : ''}`
  const same = matrixAfter(m) === i.matrix
  // "yuv" keeps the numbers of the file and only scales. The renderer turns them into RGB itself.
  const last = format === 'yuv' ? `${same ? `scale=${w}:${h}:flags=bicubic:in_color_matrix=${i.matrix}:out_color_matrix=${i.matrix}` : `${color}:out_color_matrix=bt709`}:out_range=tv,format=yuv420p` : format === 'rgba' ? `${color}:out_range=pc,format=rgba` : `${color}:out_color_matrix=bt709:out_range=tv,format=${format}`
  if (i.still) { input.push('-i', sourcePath(m)); return { input, filter: last } }
  let seek = 0
  if (t0 > 0.0005) {
    seek = Math.max(0, shownFrame(frameTimes(m.id), t0 + 0.0005) - 0.004)
    if (seek < 0.05) seek = 0
    if (seek > 0) input.push('-ss', seek.toFixed(6))
  }
  input.push('-i', sourcePath(m))
  const shift = t0 - seek
  // Some files count time in whole frames, so a finer clock comes first.
  // A frame counts from the tick at or after its own time. The small lead forgives rounding in the file.
  const lead = 0.002
  return { input, filter: `${i.interlaced ? DEINTERLACE : ''}settb=AVTB,setpts=PTS-${(shift + lead).toFixed(6)}/TB,fps=fps=${rate}:start_time=0:round=up,${last}` }
}

/** The colour matrix of "yuv" pictures from steadyFrames. */
export const matrixAfter = (m: MediaRow) => (m.internal.hdr || m.internal.matrix === 'auto' ? 'bt709' : m.internal.matrix)

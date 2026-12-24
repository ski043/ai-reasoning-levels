import { type AudioStats, type Shot } from '../shared/analysis'
import { coefficients, validEQ, type Equalizer } from '../shared/equalizer'
import { type Asset, round } from '../shared/model'
import { invalid } from '../shared/validation'
import { ff, localInput, Pool, run } from './process'
import { original } from './storage'

export const analysisPool = new Pool(2)
const results = new Map<string, AudioStats | Shot[]>()
export function soundFilters(m: Asset, speed: number, equalizer?: Equalizer) {
  const filters = ['aresample=48000:async=1:first_pts=0']
  if (m.channels === 1) filters.push('pan=stereo|c0=c0|c1=c0')
  let r = speed
  while (r > 2) {
    filters.push('atempo=2')
    r /= 2
  }
  while (r < 0.5) {
    filters.push('atempo=0.5')
    r *= 2
  }
  if (Math.abs(r - 1) > 1e-7) filters.push('atempo=' + r)
  for (const { a, b } of coefficients(equalizer)) {
    const taps = [...b.map((v, n) => 'b' + n + '=' + v), ...a.map((v, n) => 'a' + n + '=' + v)]
    filters.push('biquad=precision=f64:' + taps.join(':'))
  }
  return filters
}
type Scan = { in?: number; out?: number; speed?: number; equalizer?: Equalizer }
export async function analyze(m: Asset, kind: 'scenes' | 'loudness', body: Scan, signal: AbortSignal) {
  const video = kind === 'scenes'
  if (video ? m.type !== 'video' : !m.hasAudio)
    throw invalid(video ? 'Choose a video for scene detection.' : 'Choose a source with audio.')
  const start = body?.in ?? 0,
    end = body?.out ?? m.duration!,
    speed = body?.speed ?? 1
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    !Number.isFinite(end) ||
    end <= start ||
    end > m.duration! + 0.00001 ||
    !Number.isFinite(speed) ||
    speed < 0.1 ||
    speed > 16
  )
    throw invalid('Choose a valid source range and playback speed.')
  const eq = video ? undefined : body?.equalizer
  if (eq !== undefined && !validEQ(eq)) throw invalid('Check the equalizer frequencies and band gains.')
  const key = JSON.stringify([m.id, kind, start, end, speed, coefficients(eq)])
  return analysisPool.run(async () => {
    signal.throwIfAborted()
    if (results.has(key)) return results.get(key)
    const args = [
      ...ff,
      ...localInput,
      '-ss',
      String(start),
      '-t',
      String(end - start),
      '-i',
      original(m.id),
    ]
    if (video) {
      args.push(
        '-map',
        '0:' + m.videoIndex,
        '-an',
        '-vf',
        'scale=160:90:flags=fast_bilinear,format=rgb24,scdet=t=2:s=1,metadata=mode=print:file=-',
      )
    } else {
      const filters = [
        ...soundFilters(m, speed, eq),
        'aformat=channel_layouts=stereo',
        'apad=pad_dur=0.1',
        'ebur128=metadata=1:peak=true',
        'ametadata=mode=print:file=-',
      ]
      args.push('-map', '0:' + m.audioIndex, '-vn', '-af', filters.join(','))
    }
    args.push('-threads', '1', '-f', 'null', '-')
    let partial = '',
      score = 0,
      peak = 0,
      integrated = -70,
      overflow = false
    const shots: Shot[] = []
    // Reduce filter metadata as it arrives. An hour of audio produces tens
    // of thousands of measurement blocks and only the aggregate is needed.
    function parse(line: string) {
      if (line.startsWith('lavfi.scd.score=')) score = Number(line.split('=')[1])
      else if (line.startsWith('lavfi.scd.time=')) {
        const time = Number(line.split('=')[1])
        if (shots.length >= 60000) overflow = true
        else if (Number.isFinite(time) && Number.isFinite(score)) shots.push({ time, score })
      } else if (line.startsWith('lavfi.r128.I=')) integrated = Number(line.split('=')[1])
      else if (line.startsWith('lavfi.r128.true_peak='))
        peak = Math.max(peak, Number(line.split('=')[1]) || 0)
    }
    await run('ffmpeg', args, {
      signal,
      timeout: 4 * 3600_000,
      onChunk: buf => {
        const lines = (partial + buf.toString()).split('\n')
        partial = lines.pop() || ''
        lines.forEach(parse)
      },
    })
    if (partial) parse(partial)
    if (overflow)
      throw invalid('This source has many changes. Trim it into shorter sections and scan each separately.')
    const stats: AudioStats = {
      lufs: integrated > -70 ? round(integrated, 2) : null,
      peakDb: peak > 0 ? round(20 * Math.log10(peak), 2) : null,
    }
    if (results.size >= 24) results.delete(results.keys().next().value!)
    const data = video ? shots : stats
    results.set(key, data)
    return data
  })
}

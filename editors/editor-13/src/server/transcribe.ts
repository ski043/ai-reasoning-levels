import { randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type Asset, clamp } from '../shared/model'
import { type Cue, languages, maxSpeechWindow } from '../shared/transcript'
import { invalid } from '../shared/validation'
import { Pool, ff, localInput, run } from './process'
import { original, scratch } from './storage'

// One recognizer at a time leaves CPU and memory available to active encoders.
export const speechPool = new Pool(1)
const cache = new Map<string, Cue[]>()
export async function transcribe(
  m: Asset,
  body: { in?: number; out?: number; language?: string },
  signal: AbortSignal,
) {
  if (!m.hasAudio || m.audioIndex == null || !m.duration) throw invalid('Choose a clip with sound.')
  const start = body?.in ?? 0,
    end = body?.out ?? m.duration,
    language = body?.language ?? 'auto'
  if (typeof language !== 'string' || !Object.hasOwn(languages, language))
    throw invalid('Choose a supported language.')
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    end > m.duration + 0.001 ||
    end - start > maxSpeechWindow + 0.001
  )
    throw invalid('Choose a valid section of up to three minutes.')
  const key = JSON.stringify([m.id, start, end, language])
  return speechPool.run(async () => {
    signal.throwIfAborted()
    const saved = cache.get(key)
    if (saved) return saved
    const path = join(scratch, randomUUID() + '.pcm')
    try {
      await run(
        'ffmpeg',
        [
          ...ff,
          ...localInput,
          '-ss',
          String(start),
          '-i',
          original(m.id),
          '-t',
          String(end - start),
          '-map',
          '0:' + m.audioIndex,
          '-vn',
          '-af',
          'aresample=16000:async=1:first_pts=0',
          '-ar',
          '16000',
          '-ac',
          '1',
          '-f',
          'f32le',
          path,
        ],
        { signal },
      )
      signal.throwIfAborted()
      const data = await run(
        resolve('dist/speech'),
        [resolve('vendor/ggml-base-q5_1.bin'), language, path],
        { timeout: 20 * 60 * 1000, signal },
      )
      const captions: Cue[] = []
      let last = 0
      for (const line of data.toString('utf8').split('\n')) {
        const [a, b, raw] = line.split('\t')
        const text = raw?.trim()
        if (!text || /^\[(?:blank_audio|silence|music)\]$/i.test(text)) continue
        const from = clamp(Number(a) / 100, last, end - start)
        const to = clamp(Number(b) / 100, from, end - start)
        if (to > from) {
          captions.push({ text, start: from, end: to })
          last = to
        }
      }
      if (cache.size >= 64) cache.delete(cache.keys().next().value!)
      cache.set(key, captions)
      return captions
    } finally {
      rmSync(path, { force: true })
    }
  })
}

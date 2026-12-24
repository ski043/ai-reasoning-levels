// Turns speech into words with times. Runs Whisper on this computer, without the internet.
import fs from 'node:fs'
import { MODELS } from './config.ts'

const SR = 16000
let model: any = null

async function load() {
  if (model) return model
  const { pipeline, env } = await import('@huggingface/transformers')
  env.allowRemoteModels = false
  env.localModelPath = MODELS
  model = await pipeline('automatic-speech-recognition', 'whisper', { dtype: 'q8' })
  return model
}

/** Cuts the sound into parts of at most 28 s, at the quietest places. */
function parts(x: Float32Array): [number, number][] {
  const out: [number, number][] = [], max = 28 * SR, win = SR / 10
  let a = 0
  while (a < x.length) {
    if (x.length - a <= max) { out.push([a, x.length]); break }
    let best = a + max, low = Infinity
    for (let i = a + 16 * SR; i + win <= a + max; i += win / 2) { let e = 0; for (let j = 0; j < win; j += 2) e += x[i + j] ** 2; if (e < low) { low = e; best = i + win / 2 } }
    out.push([a, best])
    a = best
  }
  return out
}

process.on('message', async (m: { file: string; language: string }) => {
  try {
    const b = fs.readFileSync(m.file), x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))
    const asr = await load()
    const words: { t: number; d: number; w: string }[] = [], list = parts(x)
    for (let i = 0; i < list.length; i++) {
      const [p, q] = list[i], seg = x.subarray(p, q)
      let e = 0
      for (let j = 0; j < seg.length; j += 4) e += seg[j] ** 2
      if (Math.sqrt(e / (seg.length / 4)) > 0.0012 && seg.length > SR * 0.25) {
        const r = await asr(seg, { return_timestamps: 'word', language: m.language, task: 'transcribe' })
        for (const c of r.chunks ?? []) {
          const w = String(c.text).trim(), t0 = c.timestamp[0], t1 = c.timestamp[1] ?? t0 + 0.3
          if (!w || /^[[(♪].*[\])♪]$/.test(w) || !Number.isFinite(t0)) continue
          words.push({ t: Math.round((p / SR + t0) * 1000) / 1000, d: Math.max(0.05, Math.round((t1 - t0) * 1000) / 1000), w })
        }
      }
      process.send?.({ progress: (i + 1) / list.length })
    }
    process.send?.({ words })
  } catch (e) { process.send?.({ error: (e as Error).message }) }
})
process.on('disconnect', () => process.exit(0))

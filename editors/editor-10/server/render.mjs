import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { join, resolve } from 'node:path'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import {
  length,
  all,
  end,
  duration,
  rect,
  fonts,
  drawTitle,
  trackState,
  byLayer,
} from '../shared/model.js'
import { ff } from './media.mjs'
for (const [family, file] of Object.entries(fonts)) {
  GlobalFonts.registerFromPath(
    resolve('node_modules/@fontsource', file.replace('/', '/files/') + '.woff2'),
    family,
  )
}
const dec = (n) => Number(n.toFixed(8))
const ceil = (n) => Math.ceil(n - 1e-6)
function tint(c) {
  const result = []
  const { brightness: b = 1, contrast: k = 1, saturation: s = 1 } = c
  if (b !== 1 || k !== 1) {
    const exp = "'clip((clip(val*" + b + ',0,255)-127.5)*' + k + "+127.5,0,255)'"
    result.push('lutrgb=r=' + exp + ':g=' + exp + ':b=' + exp)
  }
  if (s !== 1) {
    const [r, g, b] = [0.213, 0.715, 0.072].map((n) => dec(n * (1 - s)))
    result.push('colorchannelmixer=' + [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s].join(':'))
  }
  return result
}
function fades(c, off, audio = false) {
  const out = []
  for (const [type, t, d] of [
    ['in', 0, c.fadeIn],
    ['out', duration(c) - (c.fadeOut || 0), c.fadeOut],
  ]) {
    if (!d || off >= t + d) continue
    if (off > t) {
      if (audio)
        out.push(
          "volume='" +
            (type === 'in'
              ? 'min(1,(t+' + dec(off - t) + ')/' + d + ')'
              : 'max(0,1-(t+' + dec(off - t) + ')/' + d + ')') +
            "':eval=frame",
        )
      else
        out.push(
          'setpts=PTS+' + dec(off - t) + '/TB',
          'fade=t=' + type + ':st=0:d=' + d + ':alpha=1',
          'setpts=PTS-STARTPTS',
        )
    } else
      out.push(
        (audio ? 'afade' : 'fade') +
          '=t=' +
          type +
          ':st=' +
          dec(t - off) +
          ':d=' +
          d +
          (audio ? '' : ':alpha=1'),
      )
  }
  return out
}
function tempo(speed) {
  const chain = []
  while (speed > 2) {
    chain.push('atempo=2')
    speed /= 2
  }
  while (speed < 0.5) {
    chain.push('atempo=0.5')
    speed *= 2
  }
  if (speed !== 1) chain.push('atempo=' + speed)
  return chain
}
export async function render(p, media, folder, output, signal, progress) {
  const { width: w, height: h, fps } = p
  const frames = Math.max(1, ceil(length(p) * fps))
  if (!length(p)) throw Error('Add a clip, title or sound before exporting.')
  const dir = output + '.work'
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir)
  const points = [0]
  // Limit simultaneous open sources and decoder memory on long timelines.
  const items = all(p).sort((a, b) => a.start - b.start)
  for (let i = 16; i < items.length; i += 16) {
    const at = ceil(items[i].start * fps)
    if (at > points.at(-1) && at < frames) points.push(at)
  }
  points.push(frames)
  const multiple = points.length > 2,
    parts = []
  try {
    for (let segment = 1; segment < points.length; segment++) {
      if (signal.aborted) throw Error('Cancelled')
      const first = points[segment - 1],
        last = points[segment],
        from = first / fps,
        to = last / fps
      const samples = Math.round(to * 48000) - Math.round(from * 48000)
      const dt = dec(to - from),
        inputs = [],
        audio = ['[silence]']
      const graph = [
        'color=c=black:s=' +
          w +
          'x' +
          h +
          ':r=' +
          fps +
          ',format=rgba,trim=end_frame=' +
          (last - first) +
          '[v0]',
        'anullsrc=r=48000:cl=stereo,atrim=end_sample=' + samples + '[silence]',
      ]
      let index = 0,
        layer = 0
      for (const k of ['clips', 'overlays', 'audio', 'titles']) {
        for (const c of [...(p[k] || [])].sort(byLayer)) {
          const state = trackState(p, k, c)
          if (end(c) <= from || c.start >= to || state.hidden) continue
          const title = k === 'titles',
            m = title ? null : media(c.mediaId)
          const sound = m?.hasAudio && !state.muted && !c.muted && c.volume > 0
          const begin = ceil(c.start * fps),
            finish = ceil(end(c) * fps)
          const picture = k !== 'audio' && finish > first && finish > begin
          if (!picture && !sound) continue
          const offset = Math.max(0, from - c.start),
            speed = c.speed ?? 1
          const len = dec(Math.min(to, end(c)) - Math.max(from, c.start))
          const id = index++
          inputs.push('-threads', '2')
          if (title) {
            const canvas = createCanvas(w, h)
            drawTitle(canvas.getContext('2d'), c, w, h)
            const file = join(dir, id + '.png')
            writeFileSync(file, await canvas.encode('png'))
            inputs.push('-framerate', String(fps), '-i', file)
          } else {
            if (m.type !== 'image')
              inputs.push(
                '-ss',
                String(dec(c.in + offset * speed)),
                '-t',
                String(dec(len * speed + 0.25)),
              )
            inputs.push('-i', join(folder, c.mediaId))
          }
          if (picture) {
            const filters = []
            let x = '0',
              y = '0'
            if (!title) {
              const box = rect(c, m, w, h)
              const src = box.src
              if (src.w !== m.width || src.h !== m.height)
                filters.push('crop=' + src.w + ':' + src.h + ':' + src.x + ':' + src.y + ':exact=1')
              filters.push(
                'scale=' + box.w + ':' + box.h + ':flags=bicubic',
                'setsar=1',
                'format=rgba',
                ...tint(c),
              )
              x = dec(box.x) + '-overlay_w/2'
              y = dec(box.y) + '-overlay_h/2'
              if (c.pan) {
                const fraction = '*clip((t+' + dec(from - c.start) + ')/' + dec(duration(c)) + ',0,1)'
                x = "'" + x + '+(' + dec((c.endX ?? c.x ?? 0.5) * w - box.x) + ')' + fraction + "'"
                y = "'" + y + '+(' + dec((c.endY ?? c.y ?? 0.5) * h - box.y) + ')' + fraction + "'"
              }
              if (c.flipX) filters.push('hflip')
              if (c.flipY) filters.push('vflip')
              if (c.rotation) {
                const a = dec((c.rotation * Math.PI) / 180)
                filters.push('rotate=' + a + ':ow=ceil(rotw(' + a + ')):oh=ceil(roth(' + a + ')):c=none')
              }
              if (c.opacity != null && c.opacity !== 1) filters.push('colorchannelmixer=aa=' + c.opacity)
            } else {
              filters.push('format=rgba')
              if (c.slide) y = "'max(0,1-(t+" + dec(from - c.start) + ')/0.4)*' + h * 0.06 + "'"
            }
            const start = Math.max(0, begin - first),
              stop = Math.min(last, finish) - first
            filters.push(
              'settb=AVTB',
              'setpts=(PTS-STARTPTS)/' + speed,
              'tpad=stop_mode=clone:stop_duration=' +
                (title || m?.type === 'image' ? dec(len + 0.2) : 1),
              'fps=' + fps + ':round=near',
              'trim=end_frame=' + Math.max(1, stop - start),
              ...fades(c, offset),
              'setpts=PTS-STARTPTS+' + start,
            )
            graph.push('[' + id + ':V:0]' + filters.join(',') + '[f' + id + ']')
            graph.push(
              '[v' +
                layer +
                '][f' +
                id +
                ']overlay=x=' +
                x +
                ':y=' +
                y +
                ":format=rgb:eof_action=repeat:enable='gte(n," +
                start +
                ')*lt(n,' +
                stop +
                ")'[v" +
                (layer + 1) +
                ']',
            )
            layer++
          }
          if (sound) {
            const filters = [
              'aresample=48000',
              'aformat=sample_fmts=fltp:channel_layouts=stereo',
              'asetpts=PTS-STARTPTS',
              ...tempo(speed),
              'atrim=end_sample=' + Math.round(len * 48000),
              'asetpts=PTS-STARTPTS',
              'volume=' + c.volume,
              ...fades(c.audioFadeOut != null ? { ...c, fadeOut: c.audioFadeOut } : c, offset, true),
              'adelay=' + Math.max(0, Math.round((c.start - from) * 48000)) + 'S:all=1',
            ]
            graph.push('[' + id + ':a:0]' + filters.join(',') + '[a' + id + ']')
            audio.push('[a' + id + ']')
          }
        }
      }
      const pix = w % 2 || h % 2 ? 'yuv444p' : 'yuv420p'
      graph.push(
        '[v' + layer + ']format=' + pix + '[video]',
        audio.join('') +
          'amix=inputs=' +
          audio.length +
          ':duration=first:normalize=0,atrim=end_sample=' +
          samples +
          '[audio]',
      )
      const part = multiple ? join(dir, segment + '.mov') : output
      const codec = multiple
        ? ['-c:a', 'pcm_s16le']
        : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']
      const script = join(dir, 'graph')
      writeFileSync(script, graph.join(';\n'))
      await ff(
        [
          '-filter_complex_threads',
          '3',
          ...inputs,
          '-/filter_complex',
          script,
          '-map',
          '[video]',
          '-map',
          '[audio]',
          '-c:v',
          'libx264',
          '-threads',
          '4',
          '-preset',
          'veryfast',
          '-crf',
          '17',
          '-pix_fmt',
          pix,
          '-r',
          String(fps),
          ...codec,
          '-progress',
          'pipe:1',
          '-nostats',
          part,
        ],
        {
          signal,
          onData: (buf) => {
            const us = /out_time_us=(\d+)/.exec(buf.toString())
            if (us) progress(0.97 * Math.min(1, (first + (Number(us[1]) * fps) / 1e6) / frames))
          },
        },
      )
      parts.push("file '" + segment + ".mov'\nduration " + dt)
      progress((0.97 * last) / frames)
    }
    if (multiple) {
      const file = join(dir, 'list.txt')
      writeFileSync(file, parts.join('\n'))
      await ff(
        [
          '-f',
          'concat',
          '-safe',
          '1',
          '-i',
          file,
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-movflags',
          '+faststart',
          output,
        ],
        { signal },
      )
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// Compile common, untransformed edits into a bounded FFmpeg graph. This path
// keeps source pixels in native buffers all the way through x264. Text is
// rasterized once by the same font/layout code used by the canvas compositor.
import { createCanvas } from '@napi-rs/canvas'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { endOf, frameCeil, pictureTime, rate } from '../shared/model'
import { type Scene, drawTitle, gradeFilter } from '../shared/scene'
import { localInput } from './process'
import { original, scratch } from './storage'

export function nativeSupported(s: Scene) {
  const { p, visual, titles, assets } = s
  if (p.width % 2 || p.height % 2 || (p.background && p.background.toLowerCase() !== '#000000'))
    return false
  // Bound concurrent demuxers, filter graph size and decoded frame memory.
  if (visual.length > 32 || titles.length > 12 || titles.length * p.width * p.height > 36_000_000)
    return false
  if (
    visual.reduce(
      (sum, { clip: c }) => sum + (assets[c.mediaId]?.width || 0) * (assets[c.mediaId]?.height || 0),
      0,
    ) > 70_000_000
  )
    return false
  if (
    titles.some(i => i.motion?.length || (i.animation && i.animation !== 'none') || i.fadeIn || i.fadeOut)
  )
    return false
  return visual.every(({ clip: c, track }) => {
    const m = assets[c.mediaId]
    return (
      m &&
      track.group === 'clips' &&
      !m.hdr &&
      !m.alpha &&
      !c.transition &&
      !c.motion?.length &&
      c.freeze == null &&
      !c.chroma &&
      !c.mask &&
      !c.backdrop &&
      !c.flipX &&
      !c.flipY &&
      !c.rotation &&
      !c.radius &&
      !c.crop &&
      (!c.mix || c.mix === 'source-over') &&
      (c.x ?? 0.5) === 0.5 &&
      (c.y ?? 0.5) === 0.5 &&
      (c.opacity ?? 1) === 1 &&
      (c.scale ?? 1) === 1 &&
      !c.vignette &&
      gradeFilter(c, p.height) === 'none' &&
      !c.fadeInRange &&
      !c.fadeOutRange &&
      c.fadeIn + c.fadeOut <= endOf(c) - c.start &&
      (c.fadeIn * p.fps) % 1 < 0.0001 &&
      (c.fadeOut * p.fps) % 1 < 0.0001
    )
  })
}
export function nativeGraph(s: Scene, id: string, count: number, chapters = false) {
  const { p, assets } = s
  const { width: w, height: h, fps } = p
  const args: string[] = []
  const graph: string[] = [],
    spans: string[] = []
  const temp: string[] = []
  let pos = 0,
    idx = chapters ? 2 : 1 // audio is input zero, optional chapter metadata follows
  const output = (filters: string, n: number) => {
    const label = '[s' + spans.length + ']'
    graph.push(filters + ',trim=end_frame=' + n + ',setsar=1,settb=1/(' + fps + '),setpts=N' + label)
    spans.push(label)
  }
  const gap = (n: number) => {
    if (n > 0) output('color=c=black:s=' + w + 'x' + h + ':r=' + fps + ',format=yuv420p', n)
  }
  for (const { clip: c } of s.visual) {
    const m = assets[c.mediaId]
    const first = frameCeil(c.start, fps),
      last = frameCeil(endOf(c), fps),
      n = last - first
    if (n <= 0) continue
    gap(first - pos)
    const offset = pictureTime(m, c.in + Math.max(0, first / fps - c.start) * rate(c))
    const seek = Math.max(0, offset - Math.max(0.35, 2 / (m.fps || 24)))
    args.push(...localInput)
    if (m.type !== 'image')
      args.push('-ss', seek.toFixed(8), '-t', Math.max(0.1, c.out - seek + 0.15).toFixed(8))
    args.push('-i', original(m.id))
    const source = '[' + idx++ + ':' + m.videoIndex + ']'
    const fit =
      c.fit === 'stretch'
        ? ''
        : ':force_original_aspect_ratio=' +
          (c.fit === 'cover' ? 'increase' : 'decrease') +
          ':force_divisible_by=2:reset_sar=1'
    const filters = [
      ...(m.type === 'image'
        ? ['trim=end_frame=1', 'settb=1/(' + fps + ')', 'setpts=N']
        : [
            'settb=AVTB',
            'setpts=(PTS-' + (offset - seek).toFixed(8) + '/TB)/' + rate(c),
            'fps=fps=' + fps + ':start_time=0:round=up:eof_action=pass',
          ]),
      'scale=' + w + ':' + h + fit + ':flags=bicubic:out_color_matrix=bt709:out_range=tv',
      'format=yuv420p',
      c.fit === 'cover' ? 'crop=' + w + ':' + h : 'pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2:black',
      'tpad=stop_mode=clone:stop=' + n,
    ]
    if (c.fadeIn) filters.push('fade=t=in:s=0:n=' + Math.max(1, Math.round(c.fadeIn * fps)))
    if (c.fadeOut)
      filters.push(
        'fade=t=out:s=' +
          Math.max(0, n - Math.round(c.fadeOut * fps)) +
          ':n=' +
          Math.max(1, Math.round(c.fadeOut * fps)),
      )
    output(source + filters.join(','), n)
    pos = last
  }
  gap(count - pos)
  graph.push(
    spans.join('') +
      (spans.length > 1 ? 'concat=n=' + spans.length + ':v=1:a=0,' : '') +
      'settb=1/(' +
      fps +
      '),setpts=N[cut]',
  )
  let base = '[cut]'
  for (const i of s.titles) {
    const first = frameCeil(i.start, fps),
      last = frameCeil(i.end, fps)
    if (first >= last) continue
    const canvas = createCanvas(w, h)
    const ctx = canvas.getContext('2d')
    drawTitle(ctx as unknown as CanvasRenderingContext2D, i, i.start, w, h)
    const file = join(scratch, id + '.' + temp.length + '.png')
    temp.push(file)
    writeFileSync(file, canvas.toBuffer('image/png'))
    args.push('-threads', '1', '-i', file)
    const prefix = '[t' + idx + ']',
      target = '[layer' + idx + ']'
    graph.push('[' + idx++ + ':v]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p' + prefix)
    graph.push(
      base +
        prefix +
        "overlay=0:0:format=yuv420:alpha=straight:enable='between(n," +
        first +
        ',' +
        (last - 1) +
        ")'" +
        target,
    )
    base = target
  }
  args.push(
    '-filter_complex',
    graph.join(';'),
    '-map',
    base,
    '-map',
    '0:a:0',
    '-r',
    String(fps),
    '-fps_mode',
    'cfr',
  )
  return { args, temp }
}

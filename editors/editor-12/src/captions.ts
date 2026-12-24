import { makeTitle, type Project, type Title } from './model.ts'

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  lrm: '\u200e',
  rlm: '\u200f'
}

function cueText(lines: string[]) {
  // Keep the words, explicit line breaks and Unicode text. Each cue becomes
  // a regular editable title, so styling is handled by the editor.
  return lines
    .join('\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|i|u|s|font|c|v|lang|ruby|rt)(?=[.\s>])[^>\n]*>|<[\d:]+[.,]\d+>/gi, '')
    .replace(/\{\\[^{}\n]+\}/g, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|lrm|rlm|#\d+|#x[\da-f]+);/gi, (entity, code: string) => {
      if (code[0] !== '#') return entities[code.toLowerCase()]
      const n = Number(code.slice(1).replace(/^x/i, '0x'))
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : entity
    })
    .trim()
}

function seconds(stamp: string) {
  const m = /^(?:(\d+):)?([0-5]?\d):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(stamp)
  if (!m) return NaN
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number('0.' + (m[4] ?? '0'))
}

export function parseCaptions(text: string): Title[] {
  const cues: Title[] = []
  const blocks = text
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n(?:[ \t]*\n)+/)
  for (const block of blocks) {
    const lines = block.split('\n')
    if (/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0].trim())) continue
    const index = lines.findIndex((line) => line.includes('-->'))
    if (index < 0) continue
    const timing = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)(?:\s.*)?$/.exec(lines[index])
    if (!timing) continue
    const start = seconds(timing[1]),
      end = seconds(timing[2])
    if (!(end > start && end <= 2147483647)) continue
    const words = cueText(lines.slice(index + 1))
    if (words)
      cues.push(
        makeTitle(start, {
          text: words,
          end,
          font: 'Inter',
          bold: true,
          shadow: true,
          size: 0.05,
          y: 0.86,
          background: '#111119db'
        })
      )
  }
  return cues.sort((a, b) => a.start - b.start)
}

function stamp(ms: number) {
  const parts = [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
  return parts.map((n) => String(n).padStart(2, '0')).join(':') + ',' + String(ms % 1000).padStart(3, '0')
}

export function downloadCaptions(project: Project): void {
  const srt = project.titles
    .filter((t) => t.text.trim())
    .sort((a, b) => a.start - b.start)
    .map((title, i) => {
      const start = Math.round(title.start * 1000),
        end = Math.max(start + 1, Math.round(title.end * 1000))
      const text = title.text
        .trim()
        .replace(/\r\n?|\n/g, '\n')
        .replace(/\n(?:[ \t]*\n)*/g, '\r\n')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
      return [i + 1, stamp(start) + ' --> ' + stamp(end), text, '', ''].join('\r\n')
    })
    .join('')
  const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download =
    (project.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/[. ]+$/, '') || 'captions') + '.srt'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

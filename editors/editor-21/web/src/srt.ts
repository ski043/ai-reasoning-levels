// Subtitle files.

import type { Caption } from '../../shared/model.ts';
import { newId } from '../../shared/ops.ts';

const stamp = (t: number) => {
  const ms = Math.round(t * 1000);
  const two = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${two(ms % 1000, 3)}`;
};

export function toSrt(items: Caption[]): string {
  return items.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');
}

export function parseSrt(text: string): Caption[] {
  const out: Caption[] = [];
  const time = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
  for (const block of text.replace(/\r/g, '').replace(/^\uFEFF/, '').split(/\n\n+/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split('-->').map((part) => {
      const m = time.exec(part);
      return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0')) / 1000 : null;
    });
    const body = lines.slice(at + 1).join(' ').replace(/<[^>]+>|\{[^}]+\}/g, '').trim();
    if (a === null || a === undefined || b === null || b === undefined || b <= a || !body) continue;
    out.push({ id: newId('k'), start: a, end: b, text: body });
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Group recognised words into short lines that are comfortable to read. */
export function toCaptions(words: { text: string; start: number; end: number }[], maxChars = 34, maxSeconds = 3.5): Caption[] {
  const out: Caption[] = [];
  let line: typeof words = [];
  const push = () => {
    if (!line.length) return;
    out.push({ id: newId('k'), start: line[0]!.start, end: Math.max(line[0]!.start + 0.3, line[line.length - 1]!.end), text: line.map((w) => w.text).join(' '), words: line.map((w) => ({ ...w })) });
    line = [];
  };
  for (const w of words) {
    const text = w.text.trim();
    if (!text) continue;
    const word = { ...w, text };
    const length = line.reduce((n, x) => n + x.text.length + 1, 0) + text.length;
    if (line.length && (length > maxChars || word.end - line[0]!.start > maxSeconds || word.start - line[line.length - 1]!.end > 0.6)) push();
    line.push(word);
    if (/[.!?]$/.test(text)) push();
  }
  push();
  // Let each line stay until the next one if the gap is small.
  for (let i = 0; i < out.length - 1; i++) {
    const gap = out[i + 1]!.start - out[i]!.end;
    if (gap < 0) out[i]!.end = out[i + 1]!.start;
    else if (gap < 0.4) out[i]!.end = out[i + 1]!.start;
  }
  return out;
}

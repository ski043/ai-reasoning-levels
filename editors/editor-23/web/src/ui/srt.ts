// SubRip files: the caption format video platforms understand.
import { uid } from '../state/ops.ts';
import { useEditor } from '../state/store.ts';
import type { Caption } from '../../../shared/types.ts';
import { liftLowTitles } from './library/titlePlace.ts';

const stamp = (t: number) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

export function toSrt(captions: Caption[]): string {
  return [...captions]
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\r\n${stamp(c.start)} --> ${stamp(c.end)}\r\n${c.text.trim()}\r\n`)
    .join('\r\n');
}

export function parseSrt(text: string): Caption[] {
  const out: Caption[] = [];
  const time = /(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/;
  for (const block of text.replace(/^﻿/, '').replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->').map((s) => {
      const m = time.exec(s);
      return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000 : NaN;
    });
    const body = lines.slice(at + 1).join(' ').replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    if (!body || !(b > a)) continue;
    out.push({ id: uid('s'), start: a, end: b, text: body });
  }
  return out.sort((x, y) => x.start - y.start);
}

export async function importSrtFile(file: File): Promise<void> {
  const { toast, apply, project } = useEditor.getState();
  if (!project) return;
  const captions = parseSrt(await file.text());
  if (!captions.length) return toast(`No captions found in ${file.name}.`, 'error');
  apply('Import captions', (d) => {
    d.captions = captions;
    liftLowTitles(d);
  });
  toast(`Imported ${captions.length} captions from ${file.name}.`, 'success');
}

export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const safeFileName = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'video';

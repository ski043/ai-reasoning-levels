/** Automatic captions: transcribe the speech of each file, then place the words on the timeline. */
import { api } from '../api.ts';
import { edit, commit, notify, store } from '../store/editor.ts';
import { uid } from '../store/ops.ts';
import { defaultCaptionStyle } from '../../../shared/text.ts';
import { endOf, mediaItems, speedOf } from '../../../shared/timeline.ts';
import type { Caption, Clip, ProjectData, Word } from '../../../shared/types.ts';

export async function transcribeAll(mediaIds: string[], language: string, onProgress: (p: number) => void): Promise<Map<string, Word[]>> {
  const out = new Map<string, Word[]>();
  for (let i = 0; i < mediaIds.length; i++) {
    const id = mediaIds[i]!;
    let t = await api.transcribe(id, language);
    while (t.status === 'running') {
      await new Promise((r) => setTimeout(r, 600));
      t = await api.transcript(id);
      onProgress((i + t.progress) / mediaIds.length);
    }
    if (t.status !== 'done') throw new Error(t.error ?? 'Speech recognition failed');
    out.set(id, t.words ?? []);
    onProgress((i + 1) / mediaIds.length);
  }
  return out;
}

/** The sounding items whose speech gets captions. */
export function speechItems(p: ProjectData): Clip[] {
  return mediaItems(p).filter((c) => {
    const m = store.state.media[c.mediaId];
    return m?.hasAudio && !c.muted && !c.reverse && !(c as { duck?: boolean }).duck && !(m.type === 'audio' && /\((lo-fi|upbeat|ambient|tech|warm)\)/.test(m.name));
  }) as Clip[];
}

/** Move word times from files onto the timeline, keeping only what is actually used. */
export function timelineWords(p: ProjectData, words: Map<string, Word[]>): Word[] {
  const out: Word[] = [];
  for (const item of speechItems(p)) {
    const speed = speedOf(item);
    for (const w of words.get(item.mediaId) ?? []) {
      const mid = (w.start + w.end) / 2;
      if (mid < item.in || mid >= item.out) continue;
      const start = item.start + Math.max(0, w.start - item.in) / speed;
      const end = Math.min(endOf(item), item.start + (w.end - item.in) / speed);
      if (end > start) out.push({ text: w.text, start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Group words into short, readable captions. */
export function groupCaptions(words: Word[], maxWords: number): Caption[] {
  const out: Caption[] = [];
  let group: Word[] = [];
  const close = () => {
    if (!group.length) return;
    out.push({ id: uid('c'), start: group[0]!.start, end: group[group.length - 1]!.end, text: group.map((w) => w.text).join(' '), words: group });
    group = [];
  };
  for (const w of words) {
    const last = group[group.length - 1];
    if (last && (w.start - last.end > 0.7 || group.length >= maxWords || group.reduce((n, x) => n + x.text.length + 1, 0) + w.text.length > maxWords * 8 || /[.!?…]$/.test(last.text))) close();
    group.push({ ...w });
  }
  close();
  // Hold each caption until the next one when the pause is short.
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    out[i]!.end = next && next.start - out[i]!.end < 0.5 ? next.start : Math.min(out[i]!.end + 0.25, next?.start ?? Infinity);
  }
  return out;
}

export async function generateCaptions(language: string, maxWords: number, onProgress: (p: number) => void): Promise<number> {
  const p = store.state.project!;
  const ids = [...new Set(speechItems(p).map((c) => c.mediaId))];
  if (!ids.length) throw new Error('Put a video or a voice recording on the timeline first');
  const words = await transcribeAll(ids, language, onProgress);
  const now = store.state.project!;
  const captions = groupCaptions(timelineWords(now, words), maxWords);
  if (!captions.length) throw new Error('No speech was found');
  edit((d) => ({ ...d, captions, captionStyle: d.captionStyle ?? defaultCaptionStyle() }));
  commit();
  notify(`${captions.length} captions added`);
  return captions.length;
}

// ------------------------------------------------------------ SRT

const stamp = (t: number) => {
  const ms = Math.round(t * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`;
};

export const toSrt = (captions: Caption[]) =>
  [...captions].sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');

export function parseSrt(text: string): Caption[] {
  const time = (s: string) => {
    const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]!.padEnd(3, '0').slice(0, 3)) / 1000 : NaN;
  };
  const out: Caption[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at]!.split('-->');
    const start = time(a!);
    const end = time(b!);
    const body = lines.slice(at + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (body && end > start) out.push({ id: uid('c'), start, end, text: body });
  }
  return out;
}

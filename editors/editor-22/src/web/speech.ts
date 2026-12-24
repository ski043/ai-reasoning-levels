// Speech on the timeline: which clips speak, their transcripts, the words at
// their places in the edit, captions and SRT files.
import type { AudioClip, CaptionWord, Clip, MediaItem, ProjectData, Title } from '../shared/model.ts';
import { speedOf } from '../shared/time.ts';
import { newId } from '../shared/ops.ts';
import { CAPTION_PRESETS } from '../shared/presets.ts';
import { api, type Transcript } from './api.ts';

export interface Word {
  start: number;
  end: number;
  text: string;
  /** The clip the word is heard in. */
  clipId: string;
}

export type Words = { start: number; end: number; text: string }[];

/** Clips that can carry speech: unmuted video and sound that is not music. */
export function speechClips(data: ProjectData, media: Record<string, MediaItem>): (Clip | AudioClip)[] {
  return [...data.clips, ...(data.overlays ?? []), ...data.audio].filter(
    (c) => media[c.mediaId]?.hasAudio && media[c.mediaId].type !== 'image' && !c.muted && c.volume > 0 && !c.reversed && c.tag !== 'music' && c.tag !== 'sfx',
  );
}

const cache = new Map<string, Words>();
const keyOf = (mediaId: string, language: string) => `${mediaId}|${language}`;

export const cachedWords = (mediaId: string, language: string): Words | undefined => cache.get(keyOf(mediaId, language));

/** Fetches transcripts that already exist, without starting recognition. */
export async function loadTranscripts(mediaIds: string[], language: string): Promise<boolean> {
  let changed = false;
  await Promise.all(
    mediaIds
      .filter((id) => !cache.has(keyOf(id, language)))
      .map(async (id) => {
        const t = await api.transcript(id, language).catch(() => null);
        if (t?.status === 'done' && t.words) {
          cache.set(keyOf(id, language), t.words);
          changed = true;
        }
      }),
  );
  return changed;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Recognises the speech of each file, one after the other. */
export async function transcribe(mediaIds: string[], language: string, onProgress: (fraction: number, mediaId: string) => void): Promise<void> {
  const todo = [...new Set(mediaIds)];
  for (let i = 0; i < todo.length; i++) {
    const id = todo[i];
    if (cache.has(keyOf(id, language))) continue;
    onProgress(i / todo.length, id);
    let t: Transcript = await api.transcribe(id, language);
    let misses = 0;
    while (t.status !== 'done') {
      if (t.status === 'failed') throw new Error(t.error ?? 'Speech recognition failed.');
      onProgress((i + (t.progress ?? 0)) / todo.length, id);
      await wait(700);
      try {
        t = await api.transcript(id, language);
        misses = 0;
        // The server restarted: ask again.
        if (t.status === 'none') t = await api.transcribe(id, language);
      } catch (err) {
        if (++misses > 20) throw err;
      }
    }
    cache.set(keyOf(id, language), t.words ?? []);
  }
  onProgress(1, '');
}

/** The words as they are heard in the edit, in timeline order. */
export function timelineWords(data: ProjectData, media: Record<string, MediaItem>, language: string): Word[] {
  const out: Word[] = [];
  for (const c of speechClips(data, media)) {
    const words = cachedWords(c.mediaId, language);
    if (!words) continue;
    const speed = speedOf(c);
    for (const w of words) {
      const mid = (w.start + w.end) / 2;
      if (mid < c.in || mid >= c.out) continue;
      const start = c.start + (Math.max(w.start, c.in) - c.in) / speed;
      const end = c.start + (Math.min(w.end, c.out) - c.in) / speed;
      out.push({ start, end: Math.max(end, start + 0.02), text: w.text, clipId: c.id });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export const isFiller = (word: string) => /^(u+m+|u+h+m*|e+r+m+|h+m+|m+h+m+|a+h+|ä+h+m*|ö+h+m*|eh+m+)[.,!?…]*$/i.test(word.trim());

// ---------------------------------------------------------------- captions

const sentenceEnd = /[.?!…]["'”)]?$/;

export interface Cue {
  start: number;
  end: number;
  words: Word[];
}

export function groupWords(words: Word[], maxWords: number): Cue[] {
  const groups: Word[][] = [];
  let group: Word[] = [];
  let chars = 0;
  for (const w of words) {
    const prev = group[group.length - 1];
    if (prev && (group.length >= maxWords || w.start - prev.end > 0.6 || w.clipId !== prev.clipId || sentenceEnd.test(prev.text) || chars + w.text.length > maxWords * 8)) {
      groups.push(group);
      group = [];
      chars = 0;
    }
    group.push(w);
    chars += w.text.length + 1;
  }
  if (group.length) groups.push(group);
  return groups.map((g, i) => {
    const start = g[0].start;
    const next = groups[i + 1]?.[0].start ?? Infinity;
    const end = Math.min(next, Math.max(g[g.length - 1].end + 0.3, start + 0.5));
    return { start, end: Math.max(end, start + 0.1), words: g };
  });
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function captionTitle(cue: Cue, presetId: string, track: number, fps: number): Title {
  const preset = CAPTION_PRESETS.find((p) => p.id === presetId) ?? CAPTION_PRESETS[0];
  const start = Math.round(cue.start * fps) / fps;
  const end = Math.max(start + 1 / fps, Math.round(cue.end * fps) / fps);
  const words: CaptionWord[] = cue.words.map((w) => ({ t: r3(Math.max(0, w.start - start)), d: r3(w.end - w.start), text: w.text }));
  return {
    x: 0.5,
    y: 0.8,
    size: 0.06,
    color: '#ffffff',
    align: 'center',
    ...preset.style,
    id: newId('t'),
    text: cue.words.map((w) => w.text).join(' '),
    start,
    end,
    track,
    caption: true,
    words,
  };
}

/** The title lane captions go on: above all other titles. */
export function captionTrack(data: ProjectData): number {
  const others = data.titles.filter((t) => !t.caption);
  return others.length ? Math.max(...others.map((t) => t.track ?? 0)) + 1 : 0;
}

export const captionsOf = (data: ProjectData) => data.titles.filter((t) => t.caption).sort((a, b) => a.start - b.start);

/** Applies a caption style to existing captions, keeping words and timing. */
export function restyle(t: Title, presetId: string): Title {
  const preset = CAPTION_PRESETS.find((p) => p.id === presetId) ?? CAPTION_PRESETS[0];
  return {
    id: t.id,
    text: t.text,
    start: t.start,
    end: t.end,
    track: t.track,
    caption: true,
    words: t.words,
    x: 0.5,
    y: 0.8,
    size: 0.06,
    color: '#ffffff',
    align: 'center',
    ...preset.style,
  };
}

// ---------------------------------------------------------------- SRT

function stamp(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

export function toSrt(captions: Title[]): string {
  return captions.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.trim()}\n`).join('\n');
}

export function parseSrt(text: string): { start: number; end: number; text: string }[] {
  const time = (s: string) => {
    const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000 : NaN;
  };
  const out: { start: number; end: number; text: string }[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = time(a);
    const end = time(b ?? '');
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>|\{[^}]*\}/g, '').trim();
    if (body && Number.isFinite(start) && end > start) out.push({ start, end, text: body });
  }
  return out;
}

/** Words spread over a caption by their length, for highlighting. */
export function spreadWords(text: string, duration: number): CaptionWord[] {
  const parts = text.split(/\s+/).filter(Boolean);
  const chars = parts.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = 0;
  return parts.map((word) => {
    const d = (duration * (word.length + 1)) / chars;
    const out = { t: r3(at), d: r3(d), text: word };
    at += d;
    return out;
  });
}

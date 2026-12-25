// Removing spoken parts and pauses from the video without disturbing caption timing.
import { cutList, rippleDeleteRanges, snapFrame, spokenWords, splitItem } from '../state/ops.ts';
import type { MediaById } from '../state/ops.ts';
import { spokenClips } from './library/captionText.ts';
import { soundSourceId } from '../../../shared/audio/items.ts';
import { clipEnd } from '../../../shared/timeline.ts';
import type { Caption, ProjectData, TimedSound } from '../../../shared/types.ts';

export interface Range {
  start: number;
  end: number;
}

/**
 * Everything somebody speaks on that a cut through the video goes through: pictures with
 * speech (a webcam on top of a screen recording), detached sound and voice-overs. Where one
 * of them talks there is no pause, however quiet the clip under it is.
 */
export function voicesOf(p: ProjectData, media: MediaById): TimedSound[] {
  const shown = (key: string) => !p.tracks?.[key]?.muted;
  const pictures = [...(shown('main') ? p.clips : []), ...(p.overlays ?? []).filter((c) => shown(`overlay-${c.track}`))];
  return [
    ...spokenClips(pictures, media).filter((c) => c.id.includes('+') || media[soundSourceId(c)]?.speech),
    ...p.audio.filter((a) => a.role === 'voice' && !a.muted && a.volume > 0 && shown(`audio-${a.track ?? 0}`)),
  ].filter((c) => media[soundSourceId(c)]?.hasAudio);
}

/** `ranges` without the stretches in `keep` */
export function withoutRanges(ranges: Range[], keep: Range[]): Range[] {
  let out = ranges;
  for (const k of keep) {
    out = out.flatMap((r) => {
      if (k.end <= r.start || k.start >= r.end) return [r];
      return [{ start: r.start, end: k.start }, { start: k.end, end: r.end }].filter((x) => x.end - x.start > 0.05);
    });
  }
  return out;
}

/**
 * Snapped to frames, sorted and merged, exactly as rippleDeleteRanges treats them. `words`
 * are spoken words that a cut must not take along just because little is left around them.
 */
export function normalizeRanges(p: ProjectData, ranges: Range[], words: Range[] = spokenWords(p)): Range[] {
  return cutList(p, ranges.map((r) => ({ start: Math.max(0, r.start), end: r.end })), words);
}

/** a blink of picture left between two cuts, with nothing said in it, is cut as well */
export function swallowSlivers(p: ProjectData, ranges: Range[], words: Range[], sliver = 0.25): Range[] {
  const quiet = (a: number, b: number) => !words.some((w) => w.end > a + 0.02 && w.start < b - 0.02);
  const edges = p.clips.flatMap((c) => [c.start, clipEnd(c)]);
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    let { start, end } = r;
    for (const e of edges) {
      if (e < start && start - e < sliver && quiet(e, start)) start = e;
      if (e > end && e - end < sliver && quiet(end, e)) end = e;
    }
    const last = out.at(-1);
    if (last && start - last.end < sliver && quiet(last.end, start)) last.end = Math.max(last.end, end);
    else out.push({ start, end });
  }
  return out;
}

/**
 * A short piece of footage that the cuts would leave standing on its own, with no word in it
 * and nothing to hear, is only a flash on screen: it goes with them.
 */
export function swallowQuiet(p: ProjectData, cuts: Range[], words: Range[], quiet: (a: number, b: number) => boolean, shortest = 0.5): Range[] {
  if (!cuts.length) return cuts;
  // stretches of footage that play on without a jump, however often they were split
  const runs: { start: number; end: number; media: string; source: number }[] = [];
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    const last = runs.at(-1);
    if (last && last.media === c.mediaId && Math.abs(last.end - c.start) < 0.01 && Math.abs(last.source - c.in) < 0.05) {
      last.end = clipEnd(c);
      last.source = c.out;
    } else runs.push({ start: c.start, end: clipEnd(c), media: c.mediaId, source: c.out });
  }
  const sorted = [...cuts].sort((a, b) => a.start - b.start);
  const extra: Range[] = [];
  for (const run of runs) {
    let at = run.start;
    let afterCut = false;
    for (const r of [...sorted, { start: run.end, end: run.end }]) {
      if (r.end <= at && r.start < run.end) continue;
      const end = Math.min(r.start, run.end);
      const beforeCut = r.start < run.end - 0.01;
      // only what a cut borders on is a leftover of the cutting
      if ((afterCut || beforeCut) && end - at > 0.01 && end - at < shortest
        && !words.some((w) => w.end > at + 0.02 && w.start < end - 0.02) && quiet(at, end)) extra.push({ start: at, end });
      if (r.start >= run.end) break;
      afterCut = r.end > run.start;
      at = Math.max(at, r.end);
      if (at >= run.end - 0.01) break;
    }
  }
  return extra.length ? [...sorted, ...extra].sort((a, b) => a.start - b.start) : cuts;
}

export const rangesLength = (ranges: Range[]) => ranges.reduce((s, r) => s + (r.end - r.start), 0);

/** where time t ends up once the ranges are gone */
function mapTime(ranges: Range[], t: number): number {
  let shift = 0;
  for (const r of ranges) {
    if (r.end <= t) shift += r.end - r.start;
    else if (r.start < t) shift += t - r.start;
  }
  return Math.round((t - shift) * 1e6) / 1e6;
}

function remapCaptions(captions: Caption[], ranges: Range[]): Caption[] {
  const gone = (t: number) => ranges.some((r) => t >= r.start - 1e-4 && t < r.end - 1e-4);
  const out: Caption[] = [];
  for (const c of captions) {
    const words = c.words?.filter((w) => !gone((w.start + w.end) / 2));
    if (c.words?.length && !words!.length) continue;
    const start = mapTime(ranges, c.start);
    const end = mapTime(ranges, c.end);
    if (!c.words?.length) {
      if (end - start > 0.05) out.push({ ...c, start, end });
      continue;
    }
    const mapped = words!.map((w) => ({ text: w.text, start: mapTime(ranges, w.start), end: Math.max(mapTime(ranges, w.start) + 0.01, mapTime(ranges, w.end)) }));
    const from = Math.min(start, mapped[0].start);
    out.push({
      ...c,
      start: from,
      end: Math.max(end, mapped[mapped.length - 1].end, from + 0.1),
      text: words!.length === c.words.length ? c.text : mapped.map((w) => w.text).join(' '),
      words: mapped,
    });
  }
  return out;
}

/** Cut time ranges out of the whole video and close the gaps. */
export function cutRanges(p: ProjectData, media: MediaById, ranges: Range[], words: Range[] = spokenWords(p)): void {
  const cuts = normalizeRanges(p, ranges, words);
  if (!cuts.length) return;
  const captions = p.captions ? remapCaptions(p.captions, cuts) : undefined;
  // speech that was detached onto an audio track has to be cut at the same places
  for (const r of cuts) {
    for (const at of [r.end, r.start]) {
      for (const a of [...p.audio]) {
        if (a.role === 'voice' && at > a.start + 1e-4 && at < clipEnd(a) - 1e-4) splitItem(p, media, a.id, at);
      }
    }
  }
  p.captions = [];
  rippleDeleteRanges(p, media, cuts, words);
  if (captions) p.captions = captions;
  else delete p.captions;
}

/**
 * Cut silences out of sounds only: split them, drop the quiet pieces and move the rest
 * of the same sound together. The video stays as it is.
 */
export function tightenSounds(p: ProjectData, media: MediaById, perSound: { id: string; ranges: Range[] }[]): void {
  for (const { id, ranges } of perSound) {
    const sound = p.audio.find((a) => a.id === id);
    if (!sound) continue;
    const cuts = normalizeRanges(p, ranges);
    const pieces = new Set([id]);
    for (const r of [...cuts].reverse()) {
      for (const at of [r.end, r.start]) {
        for (const pid of [...pieces]) {
          const second = splitItem(p, media, pid, at);
          if (second) pieces.add(second);
        }
      }
    }
    const inside = (a: { start: number; in: number; out: number; speed?: number }) =>
      cuts.some((r) => a.start >= r.start - 1e-4 && clipEnd(a) <= r.end + 1e-4);
    p.audio = p.audio.filter((a) => !(pieces.has(a.id) && inside(a)));
    let at = sound.start;
    for (const a of p.audio.filter((x) => pieces.has(x.id)).sort((x, y) => x.start - y.start)) {
      a.start = snapFrame(p, at);
      at = clipEnd(a);
    }
  }
}

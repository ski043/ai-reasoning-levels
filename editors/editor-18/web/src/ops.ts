/** Editing operations on the timeline. */
import type { AudioItem, Caption, Clip, Effect, EffectType, ProjectData, Title, TransitionType } from '../../shared/types.ts';
import { clamp, itemDuration, itemEnd, itemSpeed, projectDuration, sourceTime } from '../../shared/timeline.ts';
import { PEAKS_PER_SECOND, variantKey } from '../../shared/audio.ts';
import { edit, emit, findItem, listOf, mediaOf, set, state, toast, uid, type Kind, type Ref } from './store.ts';
import { player } from './engine/player.ts';

export const startOf = (it: any): number => it.start;
export const endOf = (kind: Kind, it: any): number => (kind === 'clip' || kind === 'overlay' || kind === 'audio' ? itemEnd(it) : it.end);
export const isMediaKind = (k: Kind) => k === 'clip' || k === 'overlay' || k === 'audio';

export function select(refs: Ref[]) { set({ selection: refs }); }
export const selected = () => (state.project ? state.selection.map((r) => ({ ref: r, item: findItem(state.project!, r) })).filter((x) => x.item) : []);

/**
 * Moves everything at or after `at` by `delta`. This is what keeps titles,
 * overlays and short sounds attached to their picture when clips ripple.
 */
export function ripple(p: ProjectData, at: number, delta: number, skip: Set<any> = new Set()) {
  if (Math.abs(delta) < 1e-7) return;
  const move = (t: number) => (t >= at - 1e-4 ? t + delta : delta < 0 && t > at + delta ? at + delta : t);
  for (const c of p.clips) if (!skip.has(c)) c.start = move(c.start);
  for (const c of p.overlays ?? []) if (!skip.has(c)) c.start = move(c.start);
  for (const a of p.audio) {
    if (skip.has(a)) continue;
    // long beds such as music stay where they are
    if (a.start < 0.001 && itemDuration(a) > Math.abs(delta) * 2) continue;
    a.start = move(a.start);
  }
  for (const list of [p.titles, p.captions ?? [], p.effects ?? [], (p.markers ?? []) as any[]] as any[][]) {
    for (const t of list) {
      if (skip.has(t)) continue;
      if (t.t !== undefined) { t.t = move(t.t); continue; }
      const len = t.end - t.start;
      t.start = move(t.start);
      t.end = t.start + len;
    }
  }
}

export const newClip = (mediaId: string, start: number, length: number): Clip => ({
  id: uid(), mediaId, start, in: 0, out: length, volume: 1, fadeIn: 0, fadeOut: 0,
});

export function mediaLength(mediaId: string): number {
  const m = mediaOf(mediaId);
  return m?.type === 'image' ? 4 : (m?.duration ?? 4);
}

/** Puts a main clip at `at`, making room for it. Returns the start actually used. */
export function insertMain(p: ProjectData, clip: Clip, at: number): number {
  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const len = itemDuration(clip);
  const inside = sorted.find((c) => at > c.start + 1e-4 && at < itemEnd(c) - 1e-4);
  if (inside) at = at - inside.start < itemDuration(inside) / 2 ? inside.start : itemEnd(inside);
  const next = sorted.find((c) => c.start >= at - 1e-4);
  const room = next ? next.start - at : Infinity;
  if (room < len - 1e-4) ripple(p, at, len - Math.max(0, room), new Set([clip]));
  clip.start = at;
  p.clips.push(clip);
  return at;
}

/** A lane without anything in [start, end). */
export function freeLane(items: { start: number; lane?: number }[], start: number, end: number, first: number, kind: Kind, skip?: any): number {
  for (let lane = first; ; lane++) {
    if (!items.some((o: any) => o !== skip && (o.lane ?? first) === lane && o.start < end - 1e-4 && endOf(kind, o) > start + 1e-4)) return lane;
  }
}

export interface Target { kind: 'main' | 'overlay' | 'audio'; lane?: number; at?: number }

export function addMedia(mediaId: string, target?: Target) {
  const m = mediaOf(mediaId);
  if (!m) return;
  const kind = m.type === 'audio' ? 'audio' : target?.kind ?? 'main';
  if (kind === 'audio' && !m.hasAudio) return toast('This file has no sound.', true);
  const len = mediaLength(mediaId);
  let ref!: Ref;
  edit((p) => {
    const item = newClip(mediaId, 0, len);
    if (kind === 'main') {
      const end = p.clips.reduce((e, c) => Math.max(e, itemEnd(c)), 0);
      // the first clip decides the shape of the video, unless a size was picked
      if (!p.sizeChosen && !p.clips.length && !(p.overlays?.length) && m.width && m.height) {
        const portrait = m.height > m.width;
        if (portrait !== p.height > p.width && Math.abs(m.height - m.width) > 2) [p.width, p.height] = [p.height, p.width];
      }
      insertMain(p, item, target?.at ?? end);
      ref = { kind: 'clip', id: item.id };
    } else if (kind === 'overlay') {
      const at = target?.at ?? player.time;
      const list = listOf(p, 'overlay') as Clip[];
      item.start = at;
      item.lane = freeLane(list, at, at + len, target?.lane ?? 1, 'overlay');
      Object.assign(item, { scale: 0.4, x: 0.26, y: -0.24 });
      list.push(item);
      ref = { kind: 'overlay', id: item.id };
    } else {
      const at = target?.at ?? player.time;
      item.start = at;
      item.lane = freeLane(p.audio, at, at + len, target?.lane ?? 0, 'audio');
      if ((m.duration ?? 0) > 45) { item.volume = 0.3; item.fadeOut = 2; (item as AudioItem).duck = true; }
      p.audio.push(item);
      ref = { kind: 'audio', id: item.id };
    }
  });
  select([ref]);
  if (kind === 'main') queueMicrotask(() => player.ensureVisible());
}

export function splitAt(t: number, only?: Ref[]) {
  const p = state.project;
  if (!p) return;
  // With nothing selected, split the main clip under the playhead. Music and overlays
  // are only cut when there is no main clip there.
  const under = (kind: Kind): Ref[] => ((p as any)[kind === 'clip' ? 'clips' : kind === 'overlay' ? 'overlays' : 'audio'] ?? [])
    .filter((x: any) => t > x.start + 0.02 && t < endOf(kind, x) - 0.02)
    .map((x: any) => ({ kind, id: x.id }));
  let cand: Ref[] = only?.length ? only : under('clip');
  if (!cand.length) cand = [...under('overlay'), ...under('audio')];
  const made: Ref[] = [];
  let count = 0;
  edit((d) => {
    for (const r of cand) {
      const it = findItem(d, r);
      if (!it || d.tracks?.[trackKey(r.kind, it)]?.locked) continue;
      if (t <= it.start + 0.02 || t >= endOf(r.kind, it) - 0.02) continue;
      const b = structuredClone(it);
      b.id = uid();
      if (isMediaKind(r.kind)) {
        const cut = it.freezeAt != null || mediaOf(it.mediaId)?.type === 'image' ? it.in + (t - it.start) : it.in + (t - it.start) * itemSpeed(it);
        b.in = cut; b.start = t; it.out = cut;
        it.fadeOut = 0; b.fadeIn = 0;
        delete b.transition;
        for (const [k, list] of Object.entries(b.keyframes ?? {})) b.keyframes[k] = (list as any[]).map((q) => ({ t: q.t - (t - it.start), v: q.v }));
      } else {
        b.start = t; it.end = t;
        it.animOut = 'none'; b.animIn = 'none';
      }
      listOf(d, r.kind).push(b);
      made.push({ kind: r.kind, id: b.id });
      count++;
    }
  });
  if (count) select(made);
  else toast('Move the playhead over a clip to split it.');
}

export function trackKey(kind: Kind, it: any): string {
  return kind === 'clip' ? 'v1' : kind === 'overlay' ? `v${(it.lane ?? 1) + 1}` : kind === 'audio' ? `a${(it.lane ?? 0) + 1}` : kind === 'title' ? 'titles' : kind === 'caption' ? 'captions' : 'fx';
}

export function remove(refs: Ref[] = state.selection, closeGap = state.magnetic) {
  if (!refs.length) return;
  edit((p) => {
    const gone: [number, number][] = [];
    for (const r of refs) {
      const it = findItem(p, r);
      if (!it || p.tracks?.[trackKey(r.kind, it)]?.locked) continue;
      if (r.kind === 'clip') gone.push([it.start, itemDuration(it)]);
      const list = listOf(p, r.kind);
      list.splice(list.indexOf(it), 1);
    }
    if (closeGap) for (const [start, len] of gone.sort((a, b) => b[0] - a[0])) ripple(p, start + len, -len);
  });
  select([]);
}

let clipboard: { ref: Ref; item: any }[] = [];
export function copy() {
  clipboard = selected().map((s) => ({ ref: s.ref, item: structuredClone(s.item) }));
  if (clipboard.length) toast(clipboard.length === 1 ? 'Copied' : `Copied ${clipboard.length} items`);
}
export function cut() { copy(); remove(); }
export function paste(at = player.time) {
  if (!clipboard.length) return;
  const first = Math.min(...clipboard.map((c) => c.item.start));
  const made: Ref[] = [];
  edit((p) => {
    let mainAt = at;
    for (const { ref, item } of [...clipboard].sort((a, b) => a.item.start - b.item.start)) {
      if (item.mediaId && !mediaOf(item.mediaId)) continue;
      const it = structuredClone(item);
      it.id = uid();
      const offset = item.start - first;
      if (ref.kind === 'clip') { delete it.transition; mainAt = insertMain(p, it, mainAt) + itemDuration(it); }
      else {
        const list = listOf(p, ref.kind);
        const len = endOf(ref.kind, item) - item.start;
        it.start = at + offset;
        if (it.end !== undefined) it.end = it.start + len;
        if (isMediaKind(ref.kind)) it.lane = freeLane(list, it.start, it.start + len, it.lane ?? (ref.kind === 'overlay' ? 1 : 0), ref.kind);
        list.push(it);
      }
      made.push({ kind: ref.kind, id: it.id });
    }
  });
  select(made);
}
export function duplicate() {
  const s = selected();
  if (!s.length) return;
  const keep = clipboard;
  clipboard = s.map((x) => ({ ref: x.ref, item: structuredClone(x.item) }));
  paste(Math.max(...s.map((x) => endOf(x.ref.kind, x.item))));
  clipboard = keep;
}

/** Cuts off the part before (or after) the playhead. */
export function trimToPlayhead(side: 'start' | 'end') {
  const t = player.time;
  const p = state.project!;
  let targets = selected().filter((s) => t > s.item.start + 0.02 && t < endOf(s.ref.kind, s.item) - 0.02);
  if (!targets.length) targets = p.clips.filter((c) => t > c.start + 0.02 && t < itemEnd(c) - 0.02).map((c) => ({ ref: { kind: 'clip' as Kind, id: c.id }, item: c }));
  if (!targets.length) return;
  let newTime = t;
  edit((d) => {
    for (const { ref } of targets) {
      const it = findItem(d, ref);
      const isImg = it.mediaId && (mediaOf(it.mediaId)?.type === 'image' || it.freezeAt != null);
      const speed = it.mediaId ? (isImg ? 1 : itemSpeed(it)) : 1;
      const end = endOf(ref.kind, it);
      if (side === 'start') {
        const removed = t - it.start;
        if (it.mediaId) it.in += removed * speed; else it.start = t;
        if (ref.kind === 'clip' && state.magnetic) { ripple(d, end, -removed, new Set([it])); newTime = it.start; }
        else if (it.mediaId) it.start = t;
      } else {
        const removed = end - t;
        if (it.mediaId) it.out -= removed * speed; else it.end = t;
        if (ref.kind === 'clip' && state.magnetic) ripple(d, end, -removed, new Set([it]));
      }
    }
  });
  player.seek(newTime);
}

export function detachAudio(ref: Ref) {
  let made: Ref | null = null;
  edit((p) => {
    const c = findItem(p, ref) as Clip;
    if (!c || !mediaOf(c.mediaId)?.hasAudio) return;
    const a: AudioItem = {
      id: uid(), mediaId: c.mediaId, start: c.start, in: c.in, out: c.out, volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
    };
    if (c.speed) a.speed = c.speed;
    if (c.denoise) a.denoise = true;
    if (c.enhance) a.enhance = true;
    a.lane = freeLane(p.audio, a.start, itemEnd(a), 0, 'audio');
    c.muted = true;
    p.audio.push(a);
    made = { kind: 'audio', id: a.id };
  });
  if (made) select([made]);
  else toast('This clip has no sound.');
}

/** Holds the picture under the playhead for two seconds. */
export function freezeFrame() {
  const t = player.time;
  const p = state.project!;
  const c = p.clips.find((c) => t >= c.start - 1e-4 && t < itemEnd(c) - 1e-4);
  if (!c || mediaOf(c.mediaId)?.type !== 'video') return toast('Move the playhead over a video clip first.');
  const at = c.freezeAt ?? Math.max(0, sourceTime(c, t));
  let id = '';
  edit((d) => {
    const clip = d.clips.find((x) => x.id === c.id)!;
    const still: Clip = { ...structuredClone(clip), id: uid(), in: 0, out: 2, freezeAt: at, fadeIn: 0, fadeOut: 0, start: t };
    delete still.transition; delete still.speed; delete still.keyframes; delete still.motion;
    id = still.id;
    const offset = t - clip.start;
    if (offset > 0.05 && offset < itemDuration(clip) - 0.05) {
      const rest = structuredClone(clip);
      rest.id = uid();
      rest.in = clip.in + offset * itemSpeed(clip);
      rest.start = t;
      delete rest.transition; rest.fadeIn = 0;
      clip.out = rest.in; clip.fadeOut = 0;
      ripple(d, t, 2);
      d.clips.push(rest);
      rest.start = t + 2;
    } else ripple(d, t, 2);
    d.clips.push(still);
  });
  select([{ kind: 'clip', id }]);
}

/** Cuts the silent parts out of a clip, using its waveform. */
export async function removeSilences(ref: Ref, opts: { threshold: number; minSilence: number; padding: number }) {
  const c = findItem(state.project!, ref) as Clip;
  if (!c || ref.kind !== 'clip') return;
  const m = mediaOf(c.mediaId);
  if (!m?.hasAudio) return toast('This clip has no sound.', true);
  const res = await fetch(`/api/media/${c.mediaId}/peaks?v=${variantKey({ ...c, speed: 1 })}`);
  if (!res.ok) return toast('The sound is still being prepared.', true);
  const peaks = new Uint8Array(await res.arrayBuffer());
  const loud: [number, number][] = [];
  const limit = opts.threshold * 255;
  const from = Math.floor(c.in * PEAKS_PER_SECOND), to = Math.min(peaks.length, Math.ceil(c.out * PEAKS_PER_SECOND));
  for (let i = from; i < to; i++) {
    if (peaks[i] <= limit) continue;
    const s = i / PEAKS_PER_SECOND, e = (i + 1) / PEAKS_PER_SECOND;
    const last = loud[loud.length - 1];
    if (last && s - last[1] < opts.minSilence) last[1] = e;
    else loud.push([s, e]);
  }
  const parts: [number, number][] = [];
  for (const [s, e] of loud) {
    const a = Math.max(c.in, s - opts.padding), b = Math.min(c.out, e + opts.padding);
    const last = parts[parts.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else parts.push([a, b]);
  }
  if (!parts.length) return toast('Everything is below the threshold. Lower it and try again.', true);
  const kept = parts.reduce((n, [a, b]) => n + b - a, 0);
  if (kept > c.out - c.in - 0.1) return toast('No silent parts found.');
  edit((d) => {
    const i = d.clips.findIndex((x) => x.id === c.id);
    const orig = d.clips[i];
    const oldLen = itemDuration(orig), speed = itemSpeed(orig);
    let at = orig.start;
    const pieces = parts.map(([a, b], n) => {
      const piece: Clip = { ...structuredClone(orig), id: n === 0 ? orig.id : uid(), in: a, out: b, start: at, fadeIn: n === 0 ? orig.fadeIn : 0, fadeOut: n === parts.length - 1 ? orig.fadeOut : 0 };
      if (n > 0) delete piece.transition;
      delete piece.keyframes;
      at += (b - a) / speed;
      return piece;
    });
    d.clips.splice(i, 1);
    ripple(d, orig.start + oldLen, at - orig.start - oldLen);
    d.clips.push(...pieces);
  });
  toast(`Removed ${((c.out - c.in - kept) / itemSpeed(c)).toFixed(1)} s of silence in ${parts.length} pieces.`);
}

export function addTitle(preset: Partial<Title> = {}, at = player.time) {
  const t: Title = {
    id: uid(), text: 'Your title', start: at, end: at + 3, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff',
    ...structuredClone(preset),
  } as Title;
  t.start = at; t.end = at + 3; t.id = uid();
  edit((p) => { p.titles.push(t); });
  select([{ kind: 'title', id: t.id }]);
  // Park the playhead after the entrance animation, so the new title can be seen and dragged.
  if (!player.playing) player.seek(at + Math.min(1.6, t.animIn === 'typewriter' ? 1.6 : (t.animDur ?? 0.4) + 0.1));
}

export function addEffect(type: EffectType, at = player.time) {
  const base: Effect = { id: uid(), type, start: at, end: at + 3, x: 0.5, y: 0.5, w: 0.3, h: 0.3, amount: 0.6 };
  if (type === 'zoom') Object.assign(base, { w: 0.55, h: 0.55 });
  if (type === 'arrow') Object.assign(base, { w: 0.22, h: 0.12, color: '#ffd02e', x: 0.4 });
  if (type === 'rect' || type === 'ellipse') Object.assign(base, { color: '#ff4d4d', amount: 0.6 });
  if (type === 'highlight') Object.assign(base, { color: '#ffe838', w: 0.4, h: 0.08 });
  if (type === 'progress') Object.assign(base, { x: 0.5, y: 0.985, w: 1, h: 0.015, color: '#ff3b30', start: 0, end: Math.max(3, projectDuration(state.project!)) });
  edit((p) => { listOf(p, 'effect').push(base); });
  select([{ kind: 'effect', id: base.id }]);
}

export function setTransition(clipId: string | null, type: TransitionType | null, duration = 0.6) {
  const p = state.project!;
  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const joined = sorted.filter((c, i) => i > 0 && Math.abs(itemEnd(sorted[i - 1]) - c.start) < 0.002);
  let target = clipId ? joined.find((c) => c.id === clipId) : undefined;
  if (!target) {
    const sel = state.selection.find((r) => r.kind === 'clip');
    target = joined.find((c) => c.id === sel?.id) ?? [...joined].sort((a, b) => Math.abs(a.start - player.time) - Math.abs(b.start - player.time))[0];
  }
  if (!target) return toast('A transition needs two clips that touch each other.');
  const id = target.id;
  edit((d) => {
    const c = d.clips.find((x) => x.id === id)!;
    if (type) c.transition = { type, duration: c.transition?.duration ?? duration };
    else delete c.transition;
  });
  select([{ kind: 'clip', id }]);
  if (type) player.seek(Math.max(0, target.start - 0.8));
}

export function addCaption(at = player.time) {
  const p = state.project!;
  const next = (p.captions ?? []).find((c) => c.start > at + 0.05);
  const c: Caption = { id: uid(), start: at, end: Math.min(at + 2, next?.start ?? at + 2), text: 'Caption' };
  edit((d) => { listOf(d, 'caption').push(c); });
  select([{ kind: 'caption', id: c.id }]);
}

export function parseSrt(text: string): Caption[] {
  const time = (s: string) => {
    const m = /(?:(\d+):)?(\d+):(\d+)[,.](\d+)/.exec(s);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4]}`) : NaN;
  };
  const out: Caption[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n').filter(Boolean);
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->').map(time);
    const body = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (body && b > a) out.push({ id: uid(), start: a, end: b, text: body });
  }
  return out;
}

export function toSrt(captions: Caption[]): string {
  const f = (t: number) => {
    const ms = Math.round(t * 1000);
    const p = (n: number, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  return captions.map((c, i) => `${i + 1}\n${f(c.start)} --> ${f(c.end)}\n${c.text}\n`).join('\n');
}

/** Splits a script into captions spread over the video (or from the playhead). */
export function captionsFromScript(script: string, from: number, to: number) {
  const words = script.split(/\s+/).filter(Boolean);
  if (!words.length || to - from < 0.5) return;
  const chunks: string[] = [];
  let cur: string[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.join(' ').length >= 32 || /[.!?]$/.test(w)) { chunks.push(cur.join(' ')); cur = []; }
  }
  if (cur.length) chunks.push(cur.join(' '));
  const total = chunks.reduce((n, c) => n + c.length + 6, 0);
  let at = from;
  const made = chunks.map((text) => {
    const len = ((to - from) * (text.length + 6)) / total;
    const c = { id: uid(), start: at, end: at + len, text };
    at += len;
    return c;
  });
  edit((p) => {
    p.captions = [...(p.captions ?? []).filter((c) => c.end <= from || c.start >= to), ...made];
  });
}

export function addMarker(t = player.time) {
  edit((p) => {
    p.markers ??= [];
    const near = p.markers.find((m) => Math.abs(m.t - t) < 0.5 / p.fps);
    if (near) p.markers.splice(p.markers.indexOf(near), 1);
    else p.markers.push({ id: uid(), t });
  });
}

/** Changes the speed of clips and keeps the main track tidy. */
export function setSpeed(refs: Ref[], speed: number) {
  speed = clamp(speed, 0.1, 16);
  edit((p) => {
    for (const r of refs) {
      const c = findItem(p, r);
      if (!c || !isMediaKind(r.kind) || mediaOf(c.mediaId)?.type === 'image' || c.freezeAt != null) continue;
      const before = itemDuration(c), end = itemEnd(c);
      c.speed = speed === 1 ? undefined : speed;
      if (r.kind === 'clip' && state.magnetic) ripple(p, end, itemDuration(c) - before, new Set([c]));
    }
  }, 'speed');
}

export function boundaries(): number[] {
  const p = state.project!;
  const set = new Set<number>([0]);
  for (const c of [...p.clips, ...(p.overlays ?? []), ...p.audio]) { set.add(c.start); set.add(itemEnd(c)); }
  for (const t of [...p.titles, ...(p.captions ?? []), ...(p.effects ?? [])]) { set.add(t.start); set.add(t.end); }
  for (const m of p.markers ?? []) set.add(m.t);
  return [...set].sort((a, b) => a - b);
}
export { emit };

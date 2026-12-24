// The sound of a clip: putting it on a track of its own, and back into the clip.
import { evalKeyframes, fadeAt } from '@shared/timing';
import type { AudioItem, Clip, Keyframe, Keyframes, Overlay, Project } from '@shared/types';
import { endOf, isMedia, newId, Work, type Ctx, type Edit, type Node } from './work';

const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const heard = (k: Keyframes | undefined): Keyframes | undefined => (k?.volume || k?.pan ? defined({ volume: k.volume, pan: k.pan }) : undefined);

/** Puts the sound of clips on a sound track of its own, linked to the picture. */
export function detachAudio(p: Project, ctx: Ctx, ids: string[]): Edit {
  const w = new Work(p, ctx), select: string[] = [];
  for (const n of w.pick(ids)) {
    const it = n.it as Clip;
    if (!isMedia(n) || !w.mediaOf(n)?.hasAudio || it.muted) continue;
    const group = it.group ?? newId();
    const { volume, fadeIn, fadeOut, keyframes } = it;
    const sound: AudioItem = { id: newId(), mediaId: it.mediaId, start: it.start, in: it.in, out: it.out, volume, fadeIn, fadeOut, group };
    Object.assign(sound, defined({
      pan: it.pan, audioFx: it.audioFx, speed: it.speed, speedCurve: it.speedCurve, reverse: it.reverse, keepPitch: it.keepPitch, name: it.name, beats: it.beats, duck: it.duck,
      pinned: (it as Partial<Overlay>).pinned,
    }));
    const curves = heard(keyframes), before = it.beforeSpeed;
    if (curves) sound.keyframes = curves;
    // Picture and sound have to come to the same length at every speed.
    if (before) sound.beforeSpeed = defined({ ...before, keyframes: heard(before.keyframes), animIn: undefined, animOut: undefined, over: undefined });
    n.it = { ...it, group, muted: true };
    w.add('audio', sound, n.a, n.n, w.usableTrack('a', 1));
    select.push(sound.id);
  }
  return { project: w.finish(), select };
}

/** Puts detached sound back into its clip. It sounds as it does now; what lies outside of the clip is lost, and that is said. */
export function reattachAudio(p: Project, ctx: Ctx, ids: string[]): Project {
  const w = new Work(p, ctx);
  const picked = new Set(w.pick(ids).flatMap((n) => [n, ...w.partners(n)]));
  let longer = false, mixed = false;
  for (const n of picked) {
    if (n.gone || !isMedia(n) || !(n.it as Clip).muted) continue;
    // A separate recording that was lined up with the clip is no part of its file.
    const sounds = w.partners(n).filter((x) => x.kind === 'audio' && (x.it as AudioItem).mediaId === (n.it as Clip).mediaId).sort((a, b) => a.a - b.a);
    if (!sounds.length) continue;
    const heard = sounds.filter((s) => !(s.it as AudioItem).muted && !s.it.disabled);
    const { muted: _m, group, volume: _v, pan: _p, audioFx: _a, keepPitch: _k, keyframes, ...it } = n.it as Clip;
    const { volume: _o, pan: _q, ...moves } = keyframes ?? {};
    for (const s of sounds) w.remove(s);
    const linked = w.nodes.some((x) => x !== n && !x.gone && x.it.group === group);
    const sound = heard.length ? soundWithin(w, n, heard) : { volume: 1, muted: true };
    const curves = { ...moves, ...('keyframes' in sound ? sound.keyframes : {}) };
    n.it = { ...it, ...sound, ...(linked && group ? { group } : {}), keyframes: curves } as Clip;
    if (!Object.keys(curves).length) delete (n.it as Clip).keyframes;
    w.clampTimes(n);
    longer ||= heard.some((s) => s.a < n.a || endOf(s) > endOf(n));
    mixed ||= heard.some((s) => settings(s) !== settings(heard[0]));
  }
  if (longer) ctx.tell?.('The sound went on longer than its picture. That part is no longer there.');
  if (mixed) ctx.tell?.('The pieces of sound had different effects. The clip now has those of the longest piece.');
  return w.finish();
}

const settings = (s: Node) => { const { audioFx, pan, keepPitch } = s.it as AudioItem; return JSON.stringify([audioFx, pan, keepPitch]); };

/** How these sounds are heard within the clip `n`, as properties of the clip. */
function soundWithin(w: Work, n: Node, sounds: Node[]): Partial<Clip> {
  const longest = sounds.reduce((a, b) => (b.n > a.n ? b : a)).it as AudioItem, only = sounds.length === 1 ? sounds[0] : null;
  const offset = only ? w.time(only.a - n.a) : 0, shifted = (list?: Keyframe[]) => list?.map((k) => ({ ...k, t: k.t + offset }));
  const base = defined({ volume: longest.volume, pan: longest.pan, audioFx: longest.audioFx, keepPitch: longest.keepPitch, beats: longest.beats, duck: only ? longest.duck : undefined });
  const clip = n.it as Clip, own = only?.it as AudioItem | undefined;
  // The fades of the clip are those of its picture, too, so other ones of the sound go into its volume.
  const simple = only && own && only.a <= n.a && endOf(only) >= endOf(n) && fades(own) === fades(clip) && (fades(own) === '0 0' || (only.a === n.a && only.n === n.n));
  const volume = simple ? shifted(own.keyframes?.volume) : volumeCurve(w, n, sounds), pan = shifted((own ?? longest).keyframes?.pan);
  return { ...base, keyframes: defined({ volume: volume && !isFlat(volume, longest.volume) ? volume : undefined, pan }) };
}
const fades = (it: { fadeIn: number; fadeOut: number }) => `${it.fadeIn} ${it.fadeOut}`;
const isFlat = (list: Keyframe[], v: number) => list.every((k) => k.v === v);

/** The volume of several pieces of sound one behind the other: nothing in between, and their fades where the clip has none. */
function volumeCurve(w: Work, n: Node, sounds: Node[]): Keyframe[] {
  const len = w.time(n.n), frame = w.time(1), out: Keyframe[] = [], clip = n.it as Clip;
  const add = (t: number, v: number) => { if (!out.length || t > out[out.length - 1].t + 1e-6) out.push({ t, v: Math.round(v * 1e4) / 1e4 }); };
  let end = 0;
  for (const s of sounds) {
    const it = s.it as AudioItem, start = w.time(s.a - n.a), from = Math.max(end, start), to = Math.min(len, w.time(endOf(s) - n.a));
    if (to - from < 2.5 * frame) continue;
    const list = it.keyframes?.volume, long = w.time(s.n), fadeIn = clip.fadeIn && start <= 0 ? 0 : it.fadeIn, fadeOut = clip.fadeOut && to >= len ? 0 : it.fadeOut;
    const loud = (t: number) => (list?.length ? evalKeyframes(list, t - start) : it.volume) * fadeAt(t - start, long, fadeIn, fadeOut);
    // One frame at each edge is the way up from silence and down to it.
    const a = from > end + 1e-6 ? from + frame : from, b = to < len - 1e-6 ? to - frame : to;
    if (a > from) { add(end, 0); add(from, 0); }
    const knots = [a, ...(list ?? []).map((k) => k.t + start), start + fadeIn, start + long - fadeOut, b].filter((t) => t >= a && t <= b).sort((x, y) => x - y);
    add(a, loud(a));
    for (let i = 1; i < knots.length; i++) for (const t of between(loud, knots[i - 1], knots[i])) add(t, loud(t));
    if (b < to) add(to, 0);
    end = to;
  }
  if (end < len - 1e-6 && out.length) add(len, 0);
  return out;
}

/** Times up to `b` at which a straight line from one to the next is close to `fn`. */
function between(fn: (t: number) => number, a: number, b: number, depth = 0): number[] {
  const off = [0.25, 0.5, 0.75].some((x) => Math.abs(fn(a + (b - a) * x) - (fn(a) + (fn(b) - fn(a)) * x)) > 0.01);
  if (!off || depth > 5) return [b];
  const m = (a + b) / 2;
  return [...between(fn, a, m, depth + 1), ...between(fn, m, b, depth + 1)];
}

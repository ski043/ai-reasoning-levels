// "Lower while people speak" stays true: whenever a step changes where people speak or where the music lies, the volume
// curve is made anew within that step. A curve that somebody changed by hand is left alone.
import { mergeRanges, type Range } from '@shared/audio';
import { evalKeyframes } from '@shared/timing';
import type { AudioItem, Clip, Project } from '@shared/types';
import { sharing, type Merged } from '../../edit/merge';
import { alike } from '../../edit/merge/values';
import { allItems, itemDuration, setKeyframes } from '../../edit/ops';
import { completeMerges, type Versions } from '../../state/history';
import { lookThrough, useSpeech as useTranscripts } from '../../speech/state';
import { completePresent, completeSteps, useEditor } from '../../state/store';
import { loadWaveform, waveformOf, type Waveform } from '../../timeline/peaks';
import { curveFor, heard, isStale, saidIn, sourcesOf, spokenRanges, type Media } from './speech';

// ---------------------------------------------------------------- where people speak

const spoken = new Map<string, { wave: Waveform; said: Range[] | undefined; ranges: Range[] }>();

/** Seconds after its start in which somebody speaks in an item. undefined: its sound is not known yet. */
function spokenIn(it: Clip, media: Media, byLevel: boolean): Range[] | undefined {
  const state = media[it.mediaId]?.derived.audio, wave = state === 'ready' ? waveformOf(it.mediaId) : null;
  if (!wave) return state === 'ready' || state === 'pending' ? undefined : [];
  const key = JSON.stringify([it.mediaId, it.in, it.out, it.speed, it.speedCurve, it.reverse, byLevel]), known = spoken.get(key), said = saidIn(it.mediaId);
  if (known?.wave === wave && known.said === said) return known.ranges;
  const ranges = spokenRanges(it, 0, wave, byLevel);
  if (spoken.size > 4000) spoken.clear();
  spoken.set(key, { wave, said, ranges });
  return ranges;
}
interface Voice { id: string; track: string; ranges: Range[] | undefined }
/** What was found in one state of the project. Every step asks for it many times. */
const voices = [true, false].map(() => new WeakMap<Project, { media: Media; words: unknown; list: Voice[] }>());
function voicesIn(p: Project, media: Media, byLevel: boolean): Voice[] {
  const cache = voices[Number(byLevel)], known = cache.get(p), words = useTranscripts.getState();
  if (known?.media === media && known.words === words) return known.list;
  const list = heard(p, media, []).map((x) => ({ id: x.id, track: x.track, ranges: spokenIn(x.item as Clip, media, byLevel)?.map((r) => ({ start: x.start + r.start, end: x.start + r.end })) }));
  if (list.every((v) => v.ranges)) cache.set(p, { media, words, list });
  return list;
}
/** Stretches of the timeline where these tracks speak. undefined: some of it is not known yet. `byLevel`: see spokenRanges(). */
export function speechOn(p: Project, media: Media, music: readonly string[], tracks: readonly string[], byLevel = false): Range[] | undefined {
  const on = voicesIn(p, media, byLevel).filter((v) => tracks.includes(v.track) && !music.includes(v.id));
  return on.every((v) => v.ranges) ? mergeRanges(on.flatMap((v) => v.ranges!)) : undefined;
}
const filesFor = (p: Project, media: Media): string[] => [...new Set(heard(p, media, []).map((x) => (x.item as Clip).mediaId))];
/** Waits for the sound of everything that music could listen to, and for the words said in it. */
export const loadVoices = async (p: Project, media: Media): Promise<void> => { const files = filesFor(p, media); await Promise.all([lookThrough(files), ...files.map(loadWaveform)]); };

// ---------------------------------------------------------------- which tracks a curve was made from

/** What people chose under "Listens to", until the page closes. A project does not say it, because tracks can be moved. */
const listens = new Map<string, readonly string[]>();
export const chooseTracks = (ids: readonly string[], tracks: readonly string[]): void => { for (const id of ids) listens.set(id, tracks); };

/** Tracks that music listens to unless people say otherwise. */
export function likelyTracks(p: Project, media: Media, music: readonly string[]): string[] {
  const all = sourcesOf(p, media, music), likely = all.filter((s) => s.likely);
  return (likely.length ? likely : all).map((s) => s.key);
}

/** A curve from before there was a transcript, when all loud sound was taken for speech, is not made by hand either. */
function fits(p: Project, media: Media, item: AudioItem, tracks: readonly string[]): boolean | undefined {
  const speech = speechOn(p, media, [item.id], tracks);
  return speech && (!isStale(item, speech) || !isStale(item, speechOn(p, media, [item.id], tracks, true) ?? speech));
}
const SOME = 5;
function subsets(keys: string[]): string[][] {
  if (keys.length > SOME) return keys.map((k) => [k]);
  return Array.from({ length: 2 ** keys.length - 1 }, (_, i) => keys.filter((_k, bit) => (i + 1) & (1 << bit)));
}
/** The tracks whose speech gives exactly the curve that this music has. null: it was changed by hand. undefined: not known yet. */
export function followedTracks(p: Project, media: Media, item: AudioItem): readonly string[] | null | undefined {
  const own = listens.get(item.id), tries = [...(own ? [own] : []), likelyTracks(p, media, [item.id]), ...subsets(sourcesOf(p, media, [item.id]).map((s) => s.key))];
  for (const tracks of tries) {
    const is = fits(p, media, item, tracks);
    if (is !== false) return is && tracks;
  }
  return null;
}

/** The tracks that this music listens to: those of its curve, or what people chose, or the likely ones. */
export function tracksFor(p: Project, media: Media, music: readonly string[]): readonly string[] {
  const item = p.audio.find((a) => a.id === music[0]), found = item?.duck && followedTracks(p, media, item);
  if (found) return found;
  const own = listens.get(music[0]);
  // A track that was chosen may have moved or gone since.
  return own && sourcesOf(p, media, music).some((s) => own.includes(s.key)) ? own : likelyTracks(p, media, music);
}

/** The same choice in a later state: the default stays the default, and chosen voices are followed to another track. */
function tracksIn(before: Project, after: Project, media: Media, id: string, tracks: readonly string[]): readonly string[] {
  const likely = likelyTracks(before, media, [id]);
  if (likely.length === tracks.length && likely.every((t) => tracks.includes(t))) return likelyTracks(after, media, [id]);
  const heardBefore = new Set(heard(before, media, [id]).filter((x) => tracks.includes(x.track)).map((x) => x.id));
  const now = [...new Set(allItems(after).filter((x) => heardBefore.has(x.id)).map((x) => x.track))];
  return now.length ? now : tracks;
}

// ---------------------------------------------------------------- keeping it so

const withDuck = (p: Project) => p.audio.filter((a) => a.duck);
const renewed = (p: Project, media: Media, id: string, tracks: readonly string[]): Project => {
  const item = p.audio.find((a) => a.id === id), speech = item?.duck && speechOn(p, media, [id], tracks);
  return item && speech ? setKeyframes(p, id, 'volume', curveFor(item, speech, item.duck!)) : p;
};
/** Everything but the curve is as it was, so whoever made this step changed the curve itself. */
const onlyCurve = (a: AudioItem, b: AudioItem) => a.keyframes?.volume !== b.keyframes?.volume && a.volume === b.volume && a.duck === b.duck && a.start === b.start && a.in === b.in && a.out === b.out && a.speed === b.speed;

/** Music whose curve waits for the sound of a new file, with the tracks it listens to. */
const waiting = new Map<string, readonly string[]>();

/** Completes a step: all music that followed the speech before still does. */
export function followSpeech(before: Project, after: Project): Project {
  const music = withDuck(after);
  if (!music.length || (before.clips === after.clips && before.overlays === after.overlays && before.audio === after.audio && before.tracks === after.tracks)) return after;
  const { media } = useEditor.getState();
  let out = after;
  for (const item of music) {
    const same = before.audio.find((a) => a.id === item.id), was = same ?? before.audio.find((a) => a.duck && a.mediaId === item.mediaId);
    // Pieces and copies go on as what they come from. Music that was not lowered yet has nothing to lose.
    const from = was?.duck ? followedTracks(before, media, was) ?? waiting.get(was.id) : undefined;
    if (was?.duck && !from) continue;
    const tracks = from ? tracksIn(before, after, media, was!.id, from) : listens.get(item.id) ?? likelyTracks(after, media, [item.id]);
    const own = listens.get(item.id), right = fits(after, media, item, tracks);
    if (right || (own && fits(after, media, item, own))) { waiting.delete(item.id); continue; }
    // Another frame rate moves the points of the curve onto its frames.
    if (same && before.fps === after.fps && onlyCurve(same, item)) { waiting.delete(item.id); continue; }
    if (right === undefined) waiting.set(item.id, tracks); else { waiting.delete(item.id); out = renewed(out, media, item.id, tracks); }
  }
  return out;
}

/** What music listens to in one version. 'drawn': its curve was changed by hand. undefined: it is not lowered. null: not known yet. */
type Follows = readonly string[] | 'drawn' | undefined | null;
/**
 * Completes a merge. Each version has its curves from the speech it had, so keyframe by keyframe they make no sense together:
 * music that followed the speech gets its curve from what comes out. A curve that somebody changed by hand stays that.
 */
export function followMerge(versions: Versions, merge: (versions: Versions) => Merged): Merged {
  const [, mine, theirs] = versions, { media } = useEditor.getState();
  const followsIn = (p: Project, { id, mediaId }: AudioItem): Follows => {
    // A piece or copy that only the other one has listens to what the same music does here.
    const own = p.audio.find((a) => a.id === id), lowered = (own ? [own] : p.audio.filter((a) => a.mediaId === mediaId)).filter((a) => a.duck);
    const all = lowered.map((a) => { const tracks = followedTracks(p, media, a); return tracks === null ? 'drawn' : tracks ?? waiting.get(a.id) ?? null; });
    return all.find((x) => x === null || x === 'drawn') ?? all[0];
  };
  const made = versions.map(() => new Set<string>()), listening = new Map<string, { from: Project; tracks: readonly string[] }>();
  for (const item of new Map([...withDuck(mine), ...withDuck(theirs)].map((a) => [a.id, a])).values()) {
    const all = versions.map((p) => followsIn(p, item)), [was, a, b] = all, [from, now] = alike(a, was) ? [theirs, b] : [mine, a];
    if (all.includes(null)) continue;
    if (Array.isArray(now)) listening.set(item.id, { from, tracks: now });
    all.forEach((x, i) => { if (Array.isArray(x) || Array.isArray(now)) made[i].add(item.id); });
  }
  if (made.every((ids) => !ids.size)) return merge(versions);
  const [base, ...both] = versions.map((p, i) => withDuck(p).reduce((q, a) => (made[i].has(a.id) ? setKeyframes(q, a.id, 'volume', []) : q), p));
  const merged = merge([base, both[0], both[1]]);
  let out = merged.project;
  for (const { id } of withDuck(out)) {
    const { from, tracks } = listening.get(id) ?? {};
    if (!from || !tracks) continue;
    const now = tracksIn(from, out, media, id, tracks);
    if (speechOn(out, media, [id], now)) { out = renewed(out, media, id, now); continue; }
    waiting.set(id, now);
    out = setKeyframes(out, id, 'volume', from.audio.find((a) => a.id === id)?.keyframes?.volume ?? []);
  }
  return { ...merged, project: sharing(mine, out) };
}

/** Once a new file has been analysed, the step that brought it in gets its curves. */
function catchUp(): void {
  const { project: p, gesture, media } = useEditor.getState();
  if (!p || gesture || !waiting.size) return;
  const late: [string, readonly string[]][] = [];
  for (const [id, tracks] of waiting) {
    const item = p.audio.find((a) => a.id === id && a.duck), right = !item || fits(p, media, item, tracks);
    if (right !== undefined) waiting.delete(id);
    if (right === false) late.push([id, tracks]);
  }
  if (late.length) completePresent((now) => late.reduce((q, [id, tracks]) => renewed(q, media, id, tracks), now));
}

/** Starts it, and has the sound and the words of all voices at hand while there is music that listens to them. */
export function startFollowing(): () => void {
  completeSteps(followSpeech);
  completeMerges({ ready: async (...all) => { if (all.some((p) => withDuck(p).length)) await Promise.all(all.map((p) => loadVoices(p, useEditor.getState().media))); }, merge: followMerge });
  const asked = new Set<string>();
  const prepare = () => {
    const { project: p, media } = useEditor.getState();
    if (!p || !withDuck(p).length) return;
    for (const id of filesFor(p, media)) {
      if (asked.has(id) || media[id]?.derived.audio !== 'ready') continue;
      asked.add(id);
      void lookThrough([id]);
      void loadWaveform(id).then((wave) => { if (!wave) asked.delete(id); catchUp(); });
    }
  };
  const stop = useEditor.subscribe((s, before) => { if ((s.project !== before.project && !s.gesture) || s.media !== before.media || (before.gesture && !s.gesture)) { prepare(); catchUp(); } });
  prepare();
  return () => { stop(); completeSteps(null); completeMerges(null); };
}

// ---------------------------------------------------------------- before the export

/** Louder than this times what the settings ask for, for this many seconds: people will notice. */
const TOO_LOUD = 1.4, LEAST = 1;

/** Seconds of speech over which this music is clearly louder than its settings ask for. */
function loudFor(item: AudioItem, speech: Range[]): number {
  const wanted = curveFor(item, speech, item.duck!), now = item.keyframes?.volume ?? [], length = itemDuration(item), step = 0.1;
  let n = 0;
  for (const r of speech) {
    for (let t = Math.max(0, r.start - item.start); t < Math.min(length, r.end - item.start); t += step) {
      if ((now.length ? evalKeyframes(now, t) : item.volume) > TOO_LOUD * evalKeyframes(wanted, t) + 0.005) n++;
    }
  }
  return n * step;
}

/**
 * Ids of music with "Lower while people speak" that is nevertheless loud where somebody speaks: its curve was changed by
 * hand, or comes from before Rushes renewed it by itself. Loads the waveforms it needs. Give the result to renewLowering().
 */
export async function musicOverSpeech(p: Project, media: Media): Promise<string[]> {
  const music = withDuck(p).filter((a) => !a.muted && !a.disabled && !p.tracks?.[`a${a.track ?? 1}`]?.muted);
  if (!music.length) return [];
  await loadVoices(p, media);
  return music.filter((a) => { const speech = speechOn(p, media, [a.id], tracksFor(p, media, [a.id])); return !!speech && loudFor(a, speech) >= LEAST; }).map((a) => a.id);
}
/** Makes the curves of this music anew, for commit(). */
export function renewLowering(p: Project, ids: readonly string[]): Project {
  const { media } = useEditor.getState();
  return ids.reduce((q, id) => { const item = q.audio.find((a) => a.id === id && a.duck); return item ? renewed(q, media, id, tracksFor(q, media, [id])) : q; }, p);
}

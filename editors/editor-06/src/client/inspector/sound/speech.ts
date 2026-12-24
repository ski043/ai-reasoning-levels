// Where people speak on the timeline, for music that gets out of their way.
import { useEffect, useMemo, useState } from 'react';
import { duckKeyframes, mergeRanges, speechThreshold, suggestThreshold, timelineActivity, type Range } from '@shared/audio';
import type { SpokenWord } from '@shared/speech';
import type { AudioItem, Clip, Keyframe, MediaItem, Project } from '@shared/types';
import { allItems, findItem, fixedValue, itemDuration, setKeyframes, setProps, trackRows, type Placed } from '../../edit/ops';
import { lookThrough, useSpeech as useTranscripts } from '../../speech/state';
import { useEditor } from '../../state/store';
import { rowName } from '../../timeline/layout';
import { loadWaveform, type Waveform } from '../../timeline/peaks';

export type Duck = NonNullable<AudioItem['duck']>;
export const DUCK: Duck = { amount: 12, attack: 0.3, release: 0.8 };

export type Media = Record<string, MediaItem>;
/** Items that can be heard and are not the music itself. */
export const heard = (p: Project, media: Media, music: readonly string[]): Placed[] => allItems(p).filter((x) => {
  const it = x.item as AudioItem;
  return !!it.mediaId && !!media[it.mediaId]?.hasAudio && !it.muted && !it.disabled && !it.duck && it.volume > 0 && !p.tracks?.[x.track]?.muted && !music.includes(x.id);
});

export interface Source { key: string; name: string; /** Taken for speech unless people say otherwise. */ likely: boolean }
/** Tracks with sound. Voices are most likely in the videos, in their detached sound and in recordings; other sounds are music or effects. */
export function sourcesOf(p: Project, media: Media, music: readonly string[]): Source[] {
  const all = heard(p, media, music), withClip = new Set(p.clips.map((c) => c.group).filter(Boolean));
  return trackRows(p).flatMap((row) => {
    const on = all.filter((x) => x.track === row.key);
    if (!on.length) return [];
    const spoken = on.some((x) => (x.item.group && withClip.has(x.item.group)) || /voice|record|narrat|interview/i.test(media[(x.item as AudioItem).mediaId].name));
    return [{ key: row.key, name: rowName(row), likely: row.lane !== 'a' || spoken }];
  });
}

/** Seconds around a word that can still be speech: times are not exact, and an "um" is not always written down. */
const AROUND = 0.75;
const around = new WeakMap<readonly SpokenWord[], Range[]>();
/** Where in a file words are said, or undefined without a finished transcript. */
export function saidIn(mediaId: string): Range[] | undefined {
  const { known, words } = useTranscripts.getState(), said = known[mediaId]?.status === 'done' ? words[mediaId] : undefined;
  if (said && !around.has(said)) around.set(said, mergeRanges(said.map((w) => ({ start: w.start - AROUND, end: w.end + AROUND }))));
  return said && around.get(said);
}
const thresholds = new WeakMap<Waveform, { speech: number; any: number }>();
/**
 * Where somebody speaks in an item that starts at `start`: where its sound is loud enough and, once the file has a
 * transcript, words are near. Without one even noise is told from speech by its level. `byLevel`: everything that is loud
 * enough, as curves were made before.
 */
export function spokenRanges(it: Pick<Clip, 'mediaId' | 'in' | 'out' | 'speed' | 'speedCurve' | 'reverse'>, start: number, wave: Waveform, byLevel = false): Range[] {
  if (!thresholds.has(wave)) thresholds.set(wave, { speech: speechThreshold(wave.raw), any: suggestThreshold(wave.raw) });
  const { speech, any } = thresholds.get(wave)!, within = byLevel ? undefined : saidIn(it.mediaId);
  const part = { in: it.in, out: it.out, speed: it.speed, speedCurve: it.speedCurve, reverse: it.reverse, start, peaks: wave.raw, within };
  return timelineActivity([part], { threshold: byLevel || within ? any : speech });
}

/** Stretches of the timeline where these tracks speak. null while the waveforms and transcripts are loading. */
export function useSpeech(music: readonly string[], tracks: readonly string[]): Range[] | null {
  const project = useEditor((s) => s.gesture?.start ?? s.project), media = useEditor((s) => s.media);
  const parts = useMemo(() => (project ? heard(project, media, music).filter((x) => tracks.includes(x.track)).map((x) => {
    const it = x.item as Clip;
    return { mediaId: it.mediaId, start: it.start, in: it.in, out: it.out, speed: it.speed, speedCurve: it.speedCurve, reverse: it.reverse };
  }) : []), [project, media, music, tracks]);
  const heardOut = useTranscripts((s) => parts.map((x) => (s.known[x.mediaId]?.status === 'done' ? s.words[x.mediaId]?.length : '')).join());
  const key = JSON.stringify([parts, heardOut]), [found, setFound] = useState<{ key: string; ranges: Range[] } | null>(null);
  useEffect(() => {
    let gone = false;
    void lookThrough([...new Set(parts.map((x) => x.mediaId))]).then(() => Promise.all(parts.map(async (part) => {
      const wave = await loadWaveform(part.mediaId);
      return wave ? spokenRanges(part, part.start, wave) : [];
    }))).then((lists) => { if (!gone) setFound({ key, ranges: mergeRanges(lists.flat()) }); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return found?.key === key ? found.ranges : null;
}

/** The volume that these settings give. */
export const curveFor = (item: AudioItem, speech: Range[], d: Duck): Keyframe[] => duckKeyframes(speech, { ...d, start: item.start, length: itemDuration(item), volume: fixedValue(item, 'volume') });

/** Whether anybody speaks while this music plays. */
export const isSpokenOver = (item: AudioItem, speech: Range[]) => speech.some((r) => r.end > item.start && r.start < item.start + itemDuration(item));

export function applyDuck(p: Project, music: readonly string[], speech: Range[], d: Duck): Project {
  return music.reduce((q, id) => {
    const item = findItem(q, id)?.item as AudioItem | undefined;
    return item ? setKeyframes(setProps(q, [id], { duck: d }), id, 'volume', curveFor(item, speech, d)) : q;
  }, p);
}
export const removeDuck = (p: Project, music: readonly string[]): Project => music.reduce((q, id) => setKeyframes(setProps(q, [id], { duck: undefined }), id, 'volume', []), p);

/** The curve is not the one these settings give: somebody changed it by hand, or chose other tracks. It is rounded to thousandths and always comes out the same. */
export function isStale(item: AudioItem, speech: Range[]): boolean {
  if (!item.duck) return false;
  const now = item.keyframes?.volume ?? [], wanted = curveFor(item, speech, item.duck);
  return now.length !== wanted.length || now.some((k, i) => Math.abs(k.t - wanted[i].t) > 0.0015 || Math.abs(k.v - wanted[i].v) > 0.0015);
}

/** Another normal volume for lowered music: the whole curve goes along. */
export const scaleVolume = (item: AudioItem, volume: number) => {
  const by = volume / Math.max(1e-3, item.volume), list = item.keyframes?.volume;
  return { volume, ...(list ? { keyframes: { ...item.keyframes, volume: list.map((k) => ({ ...k, v: Math.min(2, k.v * by) })) } } : {}) };
};

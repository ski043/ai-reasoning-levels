// Where somebody speaks on the timeline, from the waveforms of the clips there. Cuts and speed are taken into account.
import { mergeRanges, speechThreshold, timelineActivity, type Range } from '@shared/audio';
import type { AudioItem, Clip, MediaItem, Project } from '@shared/types';
import * as ops from '../../edit/ops';
import { rowName } from '../../timeline/layout';
import { peaksOf } from '../common/peaks';

export interface SpeechSource { track: string; label: string; detail: string; /** Most likely somebody talks here, rather than music. */ likely: boolean }
export type Lookup = (id: string) => Pick<MediaItem, 'name' | 'type' | 'hasAudio' | 'derived'> | undefined;

const VOICE = /voice|speech|talk|interview|narrat|comment|podcast|mic\b|take\b|sprach|stimme/i;
type Heard = Clip | AudioItem;
const isHeard = (x: ops.Placed, media: Lookup) => {
  const it = x.item as Clip, m = it.mediaId ? media(it.mediaId) : undefined;
  return !!m?.hasAudio && !it.disabled && !(it as { muted?: boolean }).muted && it.volume > 0;
};
/** The items of a track that can be heard, from left to right. */
export const heardOn = (p: Project, track: string, media: Lookup) => (p.tracks?.[track]?.muted ? [] : ops.itemsOn(p, track).filter((x) => isHeard(x, media)));

/** The tracks that have sound, with a guess where the speech is. */
export function speechSources(p: Project, media: Lookup): SpeechSource[] {
  const found = ops.trackRows(p).map((row) => ({ row, items: heardOn(p, row.key, media) })).filter((x) => x.items.length > 0);
  const main = found.some((x) => x.row.lane === 'main');
  const named = (items: ops.Placed[]) => items.some((x) => VOICE.test(media((x.item as Heard).mediaId)!.name));
  const order = { main: 0, a: 1, v: 2 } as const;
  const list = found.sort((a, b) => order[a.row.lane] - order[b.row.lane] || a.row.number - b.row.number).map(({ row, items }): SpeechSource => {
    const names = [...new Set(items.map((x) => media((x.item as Heard).mediaId)!.name))];
    return {
      track: row.key,
      label: rowName(row),
      detail: names.length > 1 ? `${names[0]} and ${names.length - 1} more` : names[0],
      likely: row.lane === 'main' || (row.lane === 'a' && named(items)),
    };
  });
  // Without sound in the clips the first sound track is the best guess.
  if (!main && !list.some((s) => s.likely) && list[0]) list[0].likely = true;
  return list;
}

/** Parts of the timeline in which there is speech on one of the tracks. `within`: only look there. */
export async function speechOn(p: Project, tracks: readonly string[], media: Lookup, within?: Range | null): Promise<Range[]> {
  const items = tracks.flatMap((t) => heardOn(p, t, media)), found: Range[] = [];
  for (const x of items) {
    const it = x.item as Heard, peaks = await peaksOf(it.mediaId);
    // Every recording has its own background noise.
    found.push(...timelineActivity([{ peaks, start: x.start, in: it.in, out: it.out, speed: it.speed, speedCurve: it.speedCurve, reverse: it.reverse }], { threshold: speechThreshold(peaks) }));
  }
  const all = mergeRanges(found);
  return within ? all.map((r) => ({ start: Math.max(r.start, within.start), end: Math.min(r.end, within.end) })).filter((r) => r.end - r.start > 0.05) : all;
}

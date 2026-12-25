// Which items of a project can be heard, and which file each one's sound comes from.
import type { MediaMap } from '../plan.ts';
import type { Clip, MediaInfo, ProjectData, TimedSound } from '../types.ts';

export type SoundKind = 'main' | 'overlay' | 'audio';

export interface SoundItem {
  item: TimedSound;
  kind: SoundKind;
  role?: string;
  /** the file the sound is read from: the item's own, or the one named by `soundFrom` */
  sourceId: string;
  /** source time s of the item sounds like time s + offset of that file */
  offset: number;
  /** set on a further sound track: the clip it belongs to (`item` then only says how to play it) */
  clip?: TimedSound;
}

export function lookup(media: MediaMap, id: string): MediaInfo | undefined {
  return media instanceof Map ? media.get(id) : media[id];
}

/** the file an item's sound is read from */
export function soundSourceId(item: TimedSound): string {
  return item.soundFrom?.mediaId ?? item.mediaId;
}

/** every file an item needs: its own, the recording heard instead and its further sound tracks */
export function filesOf(item: TimedSound): string[] {
  return [item.mediaId, ...(item.soundFrom ? [item.soundFrom.mediaId] : []), ...((item as Clip).extraSound ?? []).map((x) => x.mediaId)];
}

/** every item that can be heard, with its track */
export function soundItems(project: ProjectData, media: MediaMap): SoundItem[] {
  const tracks = project.tracks ?? {};
  const out: SoundItem[] = [];
  const add = (item: TimedSound, kind: SoundKind, track: string, role?: string) => {
    if (item.muted || tracks[track]?.muted) return;
    const own = lookup(media, item.mediaId);
    if (!own || own.type === 'image') return;
    const sourceId = soundSourceId(item);
    const offset = item.soundFrom?.offset ?? 0;
    if (lookup(media, sourceId)?.hasAudio) out.push({ item, kind, role, sourceId, offset: Number.isFinite(offset) ? offset : 0 });
    for (const x of (item as Clip).extraSound ?? []) {
      if (!lookup(media, x.mediaId)?.hasAudio) continue;
      // the same stretch of time at its own level; clean-up and volume changes are the first track's
      const { soundFrom: _from, audioFx: _fx, keyframes: _keys, ...rest } = item as Clip;
      const sound = { ...rest, id: `${item.id}+${x.mediaId}`, volume: x.volume };
      // only speech counts for ducking: a game playing must not keep the music down
      out.push({ item: sound, kind: 'audio', role: x.voice ? 'voice' : 'sfx', sourceId: x.mediaId, offset: 0, clip: item });
    }
  };
  for (const c of project.clips ?? []) add(c, 'main', 'main');
  for (const c of project.overlays ?? []) add(c, 'overlay', `overlay-${c.track}`);
  for (const a of project.audio ?? []) add(a, 'audio', `audio-${a.track ?? 0}`, a.role);
  return out;
}

// What the tiles of the inspector show: the picture of the selected item near the playhead.
import { useEffect, useState } from 'react';
import { loadFonts } from '@shared/render';
import type { AnyItem, Clip, Overlay, Project } from '@shared/types';
import { playhead } from '../../edit/actions';
import { clipAt, itemDuration } from '../../edit/ops';
import { player } from '../../engine/player';
import { useEditor } from '../../state/store';
import { pictureFor, usePictureId, type PictureId } from './pictures';

const SETTLE = 250;

/** The playhead once it has come to rest, so tiles do not load a picture for every moment on the way. */
function useRestingPlayhead(): number {
  const [time, setTime] = useState(playhead);
  useEffect(() => {
    let timer = 0;
    const off = player.subscribe((s) => {
      window.clearTimeout(timer);
      if (!s.playing) timer = window.setTimeout(() => setTime(playhead()), SETTLE);
    });
    return () => { off(); window.clearTimeout(timer); };
  }, []);
  return time;
}

/** The picture of an item near the playhead. Adjustment layers and hidden areas show the clip below them. */
export function useItemPicture(p: Project | null, item: AnyItem | undefined): PictureId | null {
  const resting = useRestingPlayhead();
  // With the playhead elsewhere the item is shown a little after its start, where there is something to see.
  const now = item && (resting < item.start || resting >= item.start + itemDuration(item)) ? item.start + itemDuration(item) * 0.3 : resting;
  const o = item as Overlay | undefined;
  const source = o?.kind === 'adjust' || o?.kind === 'blur' ? (p ? clipAt(p, now)?.item : undefined) : item;
  const media = useEditor((s) => s.media[(source as Clip | undefined)?.mediaId ?? '']);
  return usePictureId(source ? pictureFor(source, media, now) : null);
}

/** The project without the changes of a running drag, for tiles that would be too slow to follow it. */
export const useCalmProject = (): Project | null => useEditor((s) => s.gesture?.start ?? s.project);

/** Loads fonts, and says when they are there: until then text is measured with a stand-in. */
export function useFonts(ids: readonly string[]): boolean {
  const [ready, setReady] = useState(false), key = [...new Set(ids)].join();
  useEffect(() => {
    let gone = false;
    setReady(false);
    // Without a font its tiles show the stand-in, like the picture does.
    loadFonts(key.split(',')).catch(() => {}).finally(() => { if (!gone) setReady(true); });
    return () => { gone = true; };
  }, [key]);
  return ready;
}

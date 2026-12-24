// Pictures of the footage people are working on, for the tiles of looks, effects and transitions.
import { useEffect, useState } from 'react';
import { frameToTime, itemLength, sourceTimeAt } from '@shared/timing';
import { STRIP_FRAMES } from '@shared/segments';
import type { Clip, MediaItem, Overlay } from '@shared/types';
import { targets } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { player } from '../../engine/player';
import { urls } from '../../state/api';
import { getMedia, getProject, useEditor } from '../../state/store';
import { cutFor } from '../add';
import { hasPicture, registerPicture, SAMPLE_A, SAMPLE_B } from './draw';

const WIDTH = 480;

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

/** The part of a file's picture at `t` seconds, small. */
async function grab(m: MediaItem, t: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas'), ratio = (m.height ?? 9) / (m.width ?? 16);
  canvas.width = WIDTH;
  canvas.height = Math.max(2, Math.round(WIDTH * ratio));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  if (m.type === 'image') { ctx.drawImage(await loadImage(urls.image(m.id)), 0, 0, canvas.width, canvas.height); return canvas; }
  const second = Math.floor(Math.min(t, (m.duration ?? 0) - 0.01)), strip = await loadImage(urls.strip(m.id, Math.floor(second / STRIP_FRAMES)));
  const w = strip.naturalWidth / STRIP_FRAMES;
  ctx.drawImage(strip, (second % STRIP_FRAMES) * w, 0, w, strip.naturalHeight, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const loading = new Map<string, Promise<string>>();
/** Makes a frame available for tiles and gives its id. */
export function shotOf(mediaId: string, t: number): Promise<string> {
  const m = getMedia(mediaId), second = m?.type === 'video' ? Math.floor(t) : 0, id = `shot:${mediaId}@${second}`;
  if (!m || m.type === 'audio') return Promise.reject(new Error('no picture'));
  if (hasPicture(id)) return Promise.resolve(id);
  let run = loading.get(id);
  if (!run) {
    run = grab(m, t).then((c) => { registerPicture(id, { image: c, width: c.width, height: c.height }); return id; }).finally(() => loading.delete(id));
    loading.set(id, run);
  }
  return run;
}

const sourceAt = (item: Clip | Overlay, local: number) => { const m = getMedia(item.mediaId!); return sourceTimeAt(item, Math.min(Math.max(0, local), itemLength(item)), m?.fps ?? null, m?.duration ?? null); };

/** The frame effects will go onto: of the selected clip or the one under the playhead, or else any footage there is. */
async function currentShot(): Promise<string> {
  const p = getProject();
  if (!p) return SAMPLE_A;
  const now = frameToTime(player.state.frame, p.fps);
  const usable = (x: ops.Placed | undefined) => (x && (x.kind === 'clip' || x.kind === 'overlay') && (x.item as Overlay).mediaId ? x : undefined);
  const x = targets().map(usable).find(Boolean) ?? usable(ops.itemsOn(p, 'main')[0]);
  if (x) return shotOf((x.item as Clip).mediaId, sourceAt(x.item as Clip, now - x.start));
  const { media, mediaOrder } = useEditor.getState(), file = mediaOrder.map((id) => media[id]).find((m) => m && m.type !== 'audio');
  return file ? shotOf(file.id, Math.min(1, (file.duration ?? 0) / 2)) : SAMPLE_A;
}

/** The two frames at the cut a transition will go to. */
async function currentCut(): Promise<[string, string]> {
  const p = getProject(), id = p && cutFor(p), main = p ? ops.itemsOn(p, 'main') : [];
  const at = main.findIndex((x) => x.id === id), to = main[at]?.item as Clip | undefined, from = main[at - 1]?.item as Clip | undefined;
  if (!to || !from) return [SAMPLE_A, SAMPLE_B];
  const pair = await Promise.all([shotOf(from.mediaId, sourceAt(from, itemLength(from) - 0.1)), shotOf(to.mediaId, sourceAt(to, 0.1))]);
  // Two frames of the same second look the same; the transition would not be visible.
  return pair[0] === pair[1] ? [pair[0], SAMPLE_B] : (pair as [string, string]);
}

const SETTLE = 350;
/** Asks again shortly after the project, the selection or the playhead changed, but not while playing or dragging. */
function useStage<T>(initial: T, ask: () => Promise<T>, same: (a: T, b: T) => boolean): T {
  const [shown, setShown] = useState(initial);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, gone = false;
    const look = () => {
      if (player.state.playing || useEditor.getState().gesture) return;
      void ask().then((next) => { if (!gone) setShown((before) => (same(before, next) ? before : next)); }, () => { /* the picture is not there yet: what is shown stays */ });
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(look, SETTLE); };
    let frame = -1, playing = false;
    const off = [
      useEditor.subscribe((s, before) => { if (s.project !== before.project || s.selection !== before.selection || s.mediaOrder !== before.mediaOrder) later(); }),
      player.subscribe((s) => { if (s.frame !== frame || s.playing !== playing) { ({ frame, playing } = s); if (!playing) later(); } }),
    ];
    look();
    return () => { gone = true; clearTimeout(timer); off.forEach((f) => f()); };
  }, []);
  return shown;
}

export const useCurrentShot = (): string => useStage(SAMPLE_A, currentShot, (a, b) => a === b);
export const useCutShots = (): [string, string] => useStage<[string, string]>([SAMPLE_A, SAMPLE_B], currentCut, (a, b) => a[0] === b[0] && a[1] === b[1]);

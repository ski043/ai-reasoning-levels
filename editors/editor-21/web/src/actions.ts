// Things the user can do, used by buttons, menus, keys and drag and drop alike.

import type { AudioClip, Clip, MediaItem, OverlayClip, Project, Shape, ShapeType, Title, TransitionType } from '../../shared/model.ts';
import { durationOf, endOf, sourceTimeAt, speedOf } from '../../shared/model.ts';
import * as ops from '../../shared/ops.ts';
import { TITLE_PRESETS, type TitlePreset } from '../../shared/presets.ts';
import { editOptions, useEditor } from './state/editor.ts';
import { uploadFiles } from './state/media.ts';
import { toast } from './state/toasts.ts';
import { useTransport } from './state/transport.ts';

const editor = () => useEditor.getState();
const now = () => useTransport.getState().time;

export const IMAGE_SECONDS = 4;

export function mediaById(id: string): MediaItem | undefined {
  return editor().media.find((m) => m.id === id);
}

function baseItem(media: MediaItem, range?: [number, number]) {
  const length = media.type === 'image' ? IMAGE_SECONDS : (media.duration ?? IMAGE_SECONDS);
  let [a, b] = range ?? [0, length];
  if (media.type === 'image') (b = range ? b - a : length), (a = 0);
  else if (media.fps) {
    // Whole frames, so that clips butt together exactly.
    const fps = editor().project?.fps ?? 30;
    b = a + Math.max(1, Math.floor((b - a) * fps + 1e-3)) / fps;
  }
  return { id: ops.newId('c'), mediaId: media.id, start: 0, in: ops.tidy(a), out: ops.tidy(b), volume: 1, fadeIn: 0, fadeOut: 0 };
}

/** The first footage decides the shape of an untouched project, like any phone editor does. */
function matchFormat(draft: Project, media: MediaItem): void {
  if (draft.clips.length || (draft.overlays?.length ?? 0) || draft.titles.length || !media.width || !media.height || media.type !== 'video') return;
  const ratio = media.width / media.height;
  const short = Math.min(1080, Math.round(Math.min(media.width, media.height) / 2) * 2);
  const even = (n: number) => Math.round(n / 2) * 2;
  const next = ratio >= 1 ? { width: even(short * ratio), height: short } : { width: short, height: even(short / ratio) };
  const known = [
    [16, 9],
    [9, 16],
    [1, 1],
    [4, 3],
    [3, 4],
    [4, 5],
  ].find(([w, h]) => Math.abs(ratio - w! / h!) < 0.02);
  if (known) {
    if (ratio >= 1) next.width = even((short * known[0]!) / known[1]!);
    else next.height = even((short * known[1]!) / known[0]!);
  }
  if (short < 480) return;
  const rate = media.fps ? media.fps[0] / media.fps[1] : 30;
  const fps = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60].reduce((best, f) => (Math.abs(f - rate) < Math.abs(best - rate) ? f : best), 30);
  if (next.width !== draft.width || next.height !== draft.height || fps !== draft.fps) {
    draft.width = next.width;
    draft.height = next.height;
    draft.fps = fps;
    toast(`Project set to ${next.width} × ${next.height} at ${fps} fps to match your footage.`, 'info', 4000);
  }
}

export interface Placement {
  time?: number;
  /** 'main', an overlay track or an audio track. */
  where?: { kind: 'main' } | { kind: 'overlay'; track: number } | { kind: 'audio'; track: number };
  range?: [number, number];
  extra?: Partial<AudioClip>;
}

export function addMedia(mediaId: string, placement: Placement = {}): ops.Ref | null {
  const media = mediaById(mediaId);
  if (!media || !editor().project) return null;
  const time = placement.time ?? now();
  const where = placement.where ?? (media.type === 'audio' ? { kind: 'audio' as const, track: 1 } : { kind: 'main' as const });
  const item = baseItem(media, placement.range);
  const ref = editor().edit(`Add ${media.name}`, (draft) => {
    if (media.type === 'audio' || where.kind === 'audio') {
      if (!media.hasAudio) return null;
      const audio: AudioClip = { ...item, track: where.kind === 'audio' ? where.track : 1, start: ops.tidy(ops.snapFrame(time, draft.fps)), ...placement.extra };
      ops.addAudio(draft, audio);
      return { kind: 'audio' as const, id: item.id };
    }
    matchFormat(draft, media);
    if (where.kind === 'overlay') {
      const overlay: OverlayClip = { ...item, track: where.track, start: ops.snapFrame(time, draft.fps), transform: { scale: 0.45, x: 0.24, y: -0.22 } };
      ops.addOverlay(draft, overlay);
      return { kind: 'overlay' as const, id: item.id };
    }
    ops.insertClips(draft, [item as Clip], time, editOptions());
    return { kind: 'clip' as const, id: item.id };
  });
  if (ref) editor().select([ref]);
  return ref ?? null;
}

/** Files from the desktop: upload them, and optionally put them on the timeline as they arrive. */
export function importFiles(files: File[], place?: Placement): void {
  const jobs = uploadFiles(files.map((f) => ({ blob: f, name: f.name })));
  if (!place) return;
  void (async () => {
    let time = place.time;
    for (const job of jobs) {
      const item = await job.done;
      if (!item) continue;
      const ref = addMedia(item.id, { ...place, time, where: item.type === 'audio' ? undefined : place.where });
      const added = ref && ops.findItem(editor().project!, ref);
      if (added && time !== undefined) time = ops.finishOf(added);
    }
  })();
}

export function pickFiles(onFiles: (files: File[]) => void, accept = 'video/*,audio/*,image/*,.mkv,.mov,.mp4,.m4a,.wav,.mp3,.heic'): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = accept;
  input.onchange = () => input.files?.length && onFiles([...input.files]);
  input.click();
}

export function addTitle(preset: TitlePreset | string = 'plain', time = now()): void {
  const found = typeof preset === 'string' ? (TITLE_PRESETS.find((p) => p.id === preset) ?? TITLE_PRESETS[0]!) : null;
  const template = found ? found.title : (preset as TitlePreset);
  const seconds = found?.seconds ?? 3;
  const id = ops.newId('t');
  editor().edit('Add title', (draft) => {
    const start = ops.snapFrame(time, draft.fps);
    const title: Title = { ...structuredClone(template), id, start, end: ops.tidy(start + ops.snapFrame(seconds, draft.fps)) };
    draft.titles.push(title);
  });
  editor().select([{ kind: 'title', id }]);
  showWhatWasAdded(time, template.animIn ? (template.animDuration ?? 0.45) : 0, seconds);
}

/** An entrance animation starts invisible. Move on to where the new thing can be seen and grabbed. */
function showWhatWasAdded(start: number, entrance: number, length: number): void {
  const transport = useTransport.getState();
  if (transport.playing || !entrance) return;
  const fps = editor().project!.fps;
  const settled = start + Math.min(entrance, length / 2);
  if (transport.time < settled) transport.seek(ops.snapFrame(settled, fps) + 1 / fps);
}

export function addShape(type: ShapeType, time = now()): void {
  const id = ops.newId('s');
  editor().edit('Add element', (draft) => {
    const start = ops.snapFrame(time, draft.fps);
    const aspect = draft.width / draft.height;
    const shape: Shape = { id, type, start, end: ops.tidy(start + 3), x: 0.5, y: 0.5, w: 0.3, h: 0.25, color: '#ff7a45', filled: false, stroke: 0.008, radius: 0.012, opacity: 1, animIn: 'fade', animOut: 'fade' };
    if (type === 'ellipse') shape.w = 0.25 / aspect;
    if (type === 'arrow') Object.assign(shape, { w: 0.22, h: 0.06, stroke: 0.012, animIn: 'draw' });
    if (type === 'line') Object.assign(shape, { w: 0.4, h: 0.02, filled: true, animIn: 'draw' });
    if (type === 'blur' || type === 'pixelate') Object.assign(shape, { w: 0.18, h: 0.2, strength: 0.6, ellipse: type === 'blur', animIn: null, animOut: null });
    if (type === 'spotlight') Object.assign(shape, { w: 0.3, h: 0.4, strength: 0.7, ellipse: true, color: '#000000' });
    if (type === 'progress') Object.assign(shape, { x: 0.5, y: 0.97, w: 0.94, h: 0.012, filled: true, start: 0, end: Math.max(3, ops.tidy(ops.mainEnd(draft))), animIn: null, animOut: null });
    (draft.shapes ??= []).push(shape);
  });
  editor().select([{ kind: 'shape', id }]);
  if (type !== 'progress' && type !== 'blur' && type !== 'pixelate') showWhatWasAdded(time, 0.5, 3);
}

/** Put a transition on the cut nearest to the playhead (or before the selected clip). */
export function applyTransition(type: TransitionType | null, clipId?: string): void {
  const p = editor().project;
  if (!p) return;
  const clips = ops.sortedClips(p);
  if (!clips.length) return void toast('Add a clip first; transitions sit between clips.');
  const selected = clipId ?? editor().selection.find((r) => r.kind === 'clip')?.id;
  let target = clips.find((c) => c.id === selected);
  if (!target) {
    const t = now();
    target = clips.reduce((best, c) => (Math.abs(c.start - t) < Math.abs(best.start - t) ? c : best));
  }
  editor().edit(type ? 'Add transition' : 'Remove transition', (draft) => {
    const c = draft.clips.find((x) => x.id === target!.id)!;
    c.transition = type ? { type, duration: c.transition?.duration ?? Math.min(0.6, ops.snapFrame(durationOf(c) / 2, draft.fps)) } : null;
  });
  editor().select([{ kind: 'clip', id: target.id }]);
}

export function applyToAllCuts(type: TransitionType | null): void {
  editor().edit(type ? 'Transitions on every cut' : 'Remove all transitions', (draft) => {
    ops.sortClips(draft);
    draft.clips.forEach((c, i) => {
      c.transition = type && i > 0 ? { type, duration: Math.min(0.5, durationOf(c) / 2, durationOf(draft.clips[i - 1]!) / 2) } : null;
    });
  });
}

/** Selected visual clips, or the one under the playhead. */
export function targetClips(): ops.Ref[] {
  const p = editor().project;
  if (!p) return [];
  const chosen = editor().selection.filter((r) => r.kind === 'clip' || r.kind === 'overlay');
  if (chosen.length) return chosen;
  const under = ops.clipAt(p, now());
  return under ? [{ kind: 'clip', id: under.id }] : [];
}

export function editClips(label: string, refs: ops.Ref[], change: (c: Clip) => void, key?: string): void {
  editor().edit(
    label,
    (draft) => {
      for (const r of refs) {
        const c = ops.findItem(draft, r) as Clip | undefined;
        if (c) change(c);
      }
    },
    key,
  );
}

export function applyLook(id: string | null, everything = false): void {
  const p = editor().project;
  if (!p) return;
  const refs = everything ? [...p.clips.map((c) => ({ kind: 'clip' as const, id: c.id })), ...(p.overlays ?? []).map((c) => ({ kind: 'overlay' as const, id: c.id }))] : targetClips();
  if (!refs.length) return void toast('Select a clip to give it a look.');
  editClips('Change look', refs, (c) => {
    c.look = id ? { id, amount: c.look?.amount ?? 1 } : null;
  });
}

/** Turn the frame under the playhead into a still and insert it: a freeze frame. */
export async function freezeFrame(): Promise<void> {
  const p = editor().project;
  if (!p) return;
  const t = now();
  const clip = ops.clipAt(p, t);
  const media = clip && mediaById(clip.mediaId);
  if (!clip || media?.type !== 'video') return void toast('Put the playhead on a video clip to freeze a frame.');
  const at = sourceTimeAt(clip, t);
  const res = await fetch(`/api/media/${media.id}/frame?t=${at.toFixed(4)}`);
  if (!res.ok) return void toast('That frame could not be read.', 'error');
  const [job] = uploadFiles([{ blob: await res.blob(), name: `${media.name} still ${at.toFixed(2)}s.png` }]);
  const image = await job!.done;
  if (!image) return;
  const id = ops.newId('c');
  editor().edit('Freeze frame', (draft) => {
    const c = draft.clips.find((x) => x.id === clip.id);
    if (!c) return;
    const inside = t > c.start + 1 / draft.fps && t < endOf(c) - 1 / draft.fps;
    if (inside) ops.splitItem(draft, { kind: 'clip', id: c.id }, t);
    const still: Clip = { id, mediaId: image.id, start: 0, in: 0, out: 2, volume: 1, fadeIn: 0, fadeOut: 0, fit: c.fit, transform: c.transform ? { ...c.transform } : undefined, color: c.color ? { ...c.color } : undefined, look: c.look ? { ...c.look } : undefined, crop: c.crop ? { ...c.crop } : undefined };
    ops.insertClips(draft, [still], inside ? t : t - c.start < endOf(c) - t ? c.start : endOf(c), editOptions());
  });
  editor().select([{ kind: 'clip', id }]);
}

/** Save the picture under the playhead as a PNG, e.g. for a thumbnail. */
export function exportStill(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${editor().project?.name ?? 'frame'} ${now().toFixed(2)}s.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png');
}

/** Quiet stretches of a clip, as ranges in the source file. */
export async function findSilences(ref: ops.Ref, options: { threshold: number; minimum: number; padding: number }): Promise<[number, number][]> {
  const p = editor().project!;
  const clip = ops.findItem(p, ref) as Clip | AudioClip;
  const res = await fetch(`/api/media/${clip.mediaId}/peaks`);
  if (!res.ok || res.headers.get('x-complete') !== '1') throw new Error('The sound of this clip is still being prepared.');
  const peaks = new Uint8Array(await res.arrayBuffer());
  const limit = Math.pow(10, options.threshold / 20) * 255;
  const out: [number, number][] = [];
  const a = Math.floor(clip.in * 100);
  const b = Math.min(peaks.length, Math.ceil(clip.out * 100));
  let quiet = -1;
  for (let i = a; i <= b; i++) {
    if (i < b && peaks[i]! <= limit) {
      if (quiet < 0) quiet = i;
    } else if (quiet >= 0) {
      const from = quiet / 100;
      const to = i / 100;
      // Keep a little room around words; silence at the very ends goes completely.
      const lo = quiet === a ? from : from + options.padding;
      const hi = i >= b ? to : to - options.padding;
      if (to - from >= options.minimum && hi - lo > 0.05) out.push([lo, hi]);
      quiet = -1;
    }
  }
  return out;
}

export function removeRanges(ref: ops.Ref, ranges: [number, number][]): void {
  const removed = editor().edit('Remove silences', (draft) => ops.removeSourceRanges(draft, ref, ranges, { magnetic: true }));
  editor().select([]);
  if (removed) toast(`Cut ${removed.toFixed(1)} s of silence.`, 'success');
}

export function clipLength(c: Clip | AudioClip): number {
  return (c.out - c.in) / speedOf(c);
}

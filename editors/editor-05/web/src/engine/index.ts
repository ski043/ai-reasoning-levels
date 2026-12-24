import type { Adjustment, Clip, MediaItem, Project } from '../../../shared/model/types.ts';
import { projectDuration } from '../../../shared/timeline/compile.ts';
import { entryOf } from '../edit/model.ts';
import { Signal } from '../lib/store.ts';
import { store, type State } from '../state/editor.ts';
import { Player } from './player.ts';

export const player = new Player();

/** The playhead of the project. It waits while the viewer shows a file from the library. */
export const cursor = new Signal(0);
player.playhead.listen((time) => { if (!store.get().source) cursor.emit(time); });

let measured: { doc: Project; length: number } | null = null;
export function projectLength(): number {
  const { doc } = store.get();
  if (measured?.doc !== doc) measured = { doc, length: projectDuration(doc) };
  return measured.length;
}

export const closeSource = (): void => { if (store.get().source) store.set({ source: null }); };
/** Moves the playhead of the project. */
export function seek(time: number, peek = false): void {
  closeSource();
  player.seek(time, peek);
}
/** Shows another moment of the project for as long as something is dragged. */
export function look(time: number | null, peek = false): void {
  if (store.get().source) { if (time === null) return; closeSource(); }
  player.look(time, peek);
}

let single: { media: MediaItem; project: Project } | null = null;
/** A project that contains nothing but one file. */
export function sourceProject(media: MediaItem): Project {
  if (single?.media === media) return single.project;
  const sound = media.type === 'audio';
  const fps = Math.min(120, Math.round(((media.details?.fpsNum ?? 30) / (media.details?.fpsDen ?? 1)) * 1000) / 1000);
  const use = { id: 'source', mediaId: media.id, start: 0, in: 0, out: media.duration ?? 5, volume: 1, fadeIn: 0, fadeOut: 0 };
  single = { media, project: { id: `source:${media.id}`, version: 0, name: media.name, width: sound ? 1280 : media.width!, height: sound ? 720 : media.height!, fps, clips: sound ? [] : [use], audio: sound ? [use] : [], titles: [] } };
  return single.project;
}

let { doc, media, loop, range } = store.get();
player.setMedia([...media.values()]);
player.setProject(doc);

/** While a clip is being cropped, the viewer shows all of its picture and nothing else. */
let cropped: { doc: Project; id: string; shown: Project } | null = null;
function visible(s: State): Project {
  const media = s.source && s.media.get(s.source.id);
  if (media) return sourceProject(media);
  if (s.handles !== 'crop' || s.selection.size !== 1) { cropped = null; return s.doc; }
  const [id] = s.selection;
  if (cropped?.doc === s.doc && cropped.id === id) return cropped.shown;
  const alone = (c: Clip): Clip => {
    if (c.id !== id) return { ...c, disabled: true };
    const { crop: _crop, x: _x, y: _y, scale: _scale, rotation: _rotation, anim: _anim, keys: _keys, mask: _mask, border: _border, shadow: _shadow, radius: _radius, backdrop: _backdrop, transition: _transition, fit: _fit, opacity: _opacity, follow: _follow, hold: _hold, ...rest } = c;
    return { ...rest, disabled: false };
  };
  const hold = s.doc.titles.map((t) => ({ ...t, disabled: true }));
  cropped = { doc: s.doc, id, shown: { ...s.doc, clips: s.doc.clips.map(alone), overlays: s.doc.overlays?.map(alone), titles: hold, shapes: s.doc.shapes?.map((x) => ({ ...x, disabled: true })), adjustments: [], captions: undefined } };
  return cropped.shown;
}

/** The zoom whose part of the picture is being chosen. Meanwhile the whole picture is shown. */
export function flatZoom(): string | null {
  const { marking, handles, selection, doc: p } = store.get();
  if (player.state.get().playing) return null;
  if (marking?.kind === 'zoom') return '*';
  const id = marking?.kind === 'follow' ? marking.items[0] : handles === 'zoom' && selection.size === 1 ? [...selection][0] : '';
  return (entryOf(p, id)?.item as Adjustment | undefined)?.zoom ? id : null;
}

function options(): void {
  const { typing, picking } = store.get();
  const flat = flatZoom();
  player.setOptions({ ...(typing ? { still: typing } : {}), ...(picking ? { bare: picking } : {}), ...(flat ? { flat } : {}) });
}
player.state.subscribe(options);

let edited = store.get().doc;
store.subscribe(() => {
  const s = store.get();
  if (s.doc !== edited) {
    edited = s.doc;
    // Whoever changes the project wants to see the change.
    if (s.source) { store.set({ source: null }); return; }
  }
  if (s.media !== media) {
    media = s.media;
    player.setMedia([...media.values()]);
  }
  const next = visible(s);
  if (next !== doc) {
    const before = doc;
    doc = next;
    if (next.id !== before.id && (before.id !== '' || s.source)) {
      // Another project, or into or out of a file from the library.
      const resume = before.id.startsWith('source:') && !s.source ? cursor.value : 0;
      player.pause();
      player.setProject(doc);
      cursor.emit(resume);
      player.seek(resume + 1e-4);
    } else player.setProject(doc);
  }
  if (s.loop !== loop || s.range !== range) {
    ({ loop, range } = s);
    player.setLoop(loop, range.from !== null || range.to !== null ? { from: range.from ?? 0, to: range.to ?? player.duration } : null);
  }
  options();
});

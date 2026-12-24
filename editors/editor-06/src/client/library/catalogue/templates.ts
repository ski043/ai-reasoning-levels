// "My templates": items of a timeline, kept under a name in this browser for any project later. They are what the
// clipboard holds, together with the size and frame rate they were made for. Files are referenced, not copied.
import type { AnyItem, AudioItem, Clip, MediaItem, Overlay, Project, Title } from '@shared/types';
import { allItems, copyItems, fitMode, itemName, newId, pasteItems, reframe, setFps, setProjectSize, type Clipboard, type Ctx, type Edit } from '../../edit/ops';
import { isKept, kept } from '../common/kept';

export interface Template {
  id: string; name: string;
  /** Counts up when its content is replaced. */
  version: number;
  width: number; height: number; fps: number; background?: string;
  board: Clipboard;
  /** The imported looks its items use. */
  luts?: Project['luts'];
  /** Names of its files, to tell which one is missing one day. */
  files: Record<string, string>;
}

const KEY = 'library.templates';
/** Newest first. */
export const templates = kept<Template[]>(KEY, []);
export const findTemplate = (id: string): Template | undefined => templates.get().find((t) => t.id === id);

const mediaIdOf = (item: AnyItem): string | undefined => (item as Clip).mediaId;

// ---------------------------------------------------------------- saving

type FileNames = (id: string) => Pick<MediaItem, 'name'> | undefined;

/** The items as a template that is not kept yet; null when there is nothing in them. */
export function templateOf(p: Project, ctx: Ctx, ids: string[], names: FileNames): Template | null {
  const copied = copyItems(p, ctx, ids);
  if (!copied) return null;
  const { luts, ...board } = copied, files: Template['files'] = {};
  for (const { item } of board.items) {
    const media = mediaIdOf(item);
    if (media) files[media] = names(media)?.name ?? 'A file';
  }
  return {
    id: newId(), version: 1, name: nameFor(board, names), width: p.width, height: p.height, fps: p.fps,
    ...(p.background ? { background: p.background } : {}), board, ...(luts ? { luts } : {}), files,
  };
}

/** What it says is what people know it by; without words, its first picture or sound. */
function nameFor(board: Clipboard, names: FileNames): string {
  const at = (kind: string) => board.items.find((x) => x.kind === kind)?.item, title = at('title') as Title | undefined;
  const name = title?.text.trim().split('\n')[0] || itemName(at('clip') ?? at('overlay') ?? board.items[0].item, names).replace(/\.\w{2,4}$/, '');
  return name.slice(0, 40).trim() || 'My template';
}

/** Keeps a template. False when this browser has no room left; then nothing has changed. */
export function keepTemplate(t: Template): boolean {
  const before = templates.get(), known = before.some((x) => x.id === t.id);
  templates.set(known ? before.map((x) => (x.id === t.id ? t : x)) : [t, ...before]);
  if (isKept(KEY, templates)) return true;
  templates.set(before);
  return false;
}

// ---------------------------------------------------------------- using

export type HasMedia = (id: string) => unknown;
/** Names of the files that have been deleted since. */
export const missingFiles = (t: Template, media: HasMedia): string[] => Object.entries(t.files).filter(([id]) => !media(id)).map(([, name]) => name);
/** Whether anything would be left without the missing files. */
export const isUsable = (t: Template, media: HasMedia): boolean => t.board.items.some(({ item }) => { const id = mediaIdOf(item); return !id || media(id); });
export const hasClips = (t: Template): boolean => t.board.items.some((x) => x.kind === 'clip');
export const isSound = (t: Template): boolean => t.board.items.every((x) => x.kind === 'audio');
/** The names of templates that use one of these files. */
export const templatesWith = (ids: readonly string[]): string[] => templates.get().filter((t) => ids.some((id) => id in t.files)).map((t) => t.name);

/** A project with just these items, from its very start. Items whose file is gone are left out. */
export function templateProject(t: Template, media: HasMedia): Project {
  const p: Project = { id: `template:${t.id}`, version: 1, name: t.name, width: t.width, height: t.height, fps: t.fps, clips: [], titles: [], audio: [], overlays: [], ...(t.background ? { background: t.background } : {}), ...(t.luts ? { luts: t.luts } : {}) };
  for (const { kind, track, item } of t.board.items) {
    const id = mediaIdOf(item), start = item.start - t.board.start;
    if (id && !media(id)) continue;
    if (kind === 'clip') p.clips.push({ ...(item as Clip), start });
    else if (kind === 'title') p.titles.push({ ...(item as Title), start, end: (item as Title).end - t.board.start, track });
    else if (kind === 'audio') p.audio.push({ ...(item as AudioItem), start, track });
    else p.overlays!.push({ ...(item as Overlay), start, track });
  }
  return p;
}
export const templateLength = (t: Template): number => Math.max(0, ...allItems(templateProject(t, () => true)).map((x) => x.end));

/** The moment that shows most of it, in seconds: where most pictures and titles are there at once, nearest to the middle. */
export function bestMoment(p: Project): number {
  const seen = allItems(p).filter((x) => x.kind !== 'audio'), end = Math.max(0, ...seen.map((x) => x.end));
  // In the middle of an item it has come in completely and does not leave yet.
  const count = (t: number) => seen.filter((x) => x.start <= t && x.end > t).length;
  return seen.map((x) => (x.start + x.end) / 2).reduce((a, b) => (count(b) - count(a) || Math.abs(a - end / 2) - Math.abs(b - end / 2)) > 0 ? b : a, end / 2);
}

/**
 * Puts a template into a project, with everything where it was in relation to the rest. In a project of another size or
 * frame rate it is changed first in the same way as a whole project would be.
 */
export function insertTemplate(p: Project, ctx: Ctx, t: Template, time: number): Edit & { missing: number } {
  let own = templateProject(t, ctx.media);
  const reshaped = Math.abs(t.width / t.height - p.width / p.height) > 0.01, mode = fitMode(p, ctx.media);
  own = reshaped ? reframe(own, p.width, p.height, ctx.media, mode && mode !== 'mixed' ? mode : 'fill') : setProjectSize(own, p.width, p.height, ctx.media);
  own = setFps(own, ctx, p.fps);
  const items = allItems(own).map(({ kind, item }) => ({ kind, track: (item as Overlay).track ?? (kind === 'clip' ? 0 : 1), item }));
  const r = pasteItems(p, ctx, { projectId: own.id, start: 0, items, luts: t.luts }, time);
  return { ...r, missing: t.board.items.length - items.length };
}

// Everything that can be dragged on the timeline. A drag gets pointer positions, shows its
// feedback through the host, and changes the project either live (trim, fades, volume) or
// once on release (moving).
import { clipDuration, clipEnd, keyframeValue } from '../../../shared/timeline.ts';
import type { AudioClip, Clip, Project, Transition } from '../../../shared/types.ts';
import { player, useEditor } from '../state/store.ts';
import {
  clipFromSound, detachAudio, findItem, freeLane, isLockedKey, isTimed, itemEnd, maxTransition, moveItem, moveItems, moveMain,
  nearestFree, rollEdit, setTransition, slipItem, snapFrame, trackKey, trimItem, fadeTargets,
} from '../state/ops.ts';
import type { Found } from '../state/ops.ts';
import type { Ghost } from './draw.ts';
import { tellWhatWentAlong } from './commands.ts';
import { shortDuration, timecode } from './format.ts';
import { contentY, timeX, xTime } from './geometry.ts';
import type { Rect, View } from './geometry.ts';
import { Gesture } from './gesture.ts';
import { rowAt } from './layout.ts';
import type { Layout, Row } from './layout.ts';
import { snap, snapPoints } from './snap.ts';

export interface PointerInfo {
  x: number;
  y: number;
  shift: boolean;
  alt: boolean;
  mod: boolean;
}

/** what the drawing shows on top of the project while something is dragged */
export interface Feedback {
  dragging: boolean;
  dim: Set<string>;
  offset: Map<string, number>;
  ghosts: Ghost[];
  insertion: number | null;
  dropRow: Row | null;
  dropCut: string | null;
  /** a file is being dragged over the area above the main track */
  over?: boolean;
  marquee: Rect | null;
  snapLine: number | null;
  tooltip: { x: number; y: number; lines: string[] } | null;
}

export const noFeedback = (): Feedback => ({
  dragging: false, dim: new Set(), offset: new Map(), ghosts: [], insertion: null, dropRow: null, dropCut: null,
  marquee: null, snapLine: null, tooltip: null,
});

export interface DragHost {
  view: View;
  feedback: Feedback;
  layout(): Layout;
  /** redraw */
  refresh(): void;
}

export interface Drag {
  autoScroll: 'x' | 'xy' | null;
  cursor: string;
  move(p: PointerInfo): void;
  end(p: PointerInfo): void;
  cancel(): void;
}

const state = () => useEditor.getState();
const project = () => state().project!;

/** pixels within which edges snap */
const SNAP_PX = 8;

export const snapThreshold = (view: View) => SNAP_PX / view.zoom;
/** Ctrl or Cmd held during a drag turns snapping the other way round */
export const snapOn = (p: { mod: boolean }) => state().snapping !== p.mod;

const signed = (seconds: number, fps: number) => `${seconds < -0.5 / fps ? '−' : '+'}${timecode(Math.abs(seconds), fps)}`;

/** show the frame at `t` without moving the user's own playhead for good */
function preview(t: number) {
  player.seek(Math.max(0, t));
}
/** the first and the last frame on which an item is visible */
const firstFrame = (t: number, fps: number) => Math.ceil(t * fps - 1e-3) / fps;
const lastFrame = (t: number, fps: number) => Math.max(0, Math.ceil(t * fps - 1e-3) - 1) / fps;

class PlayheadKeeper {
  private at = state().playhead;
  restore() {
    state().seek(this.at);
  }
  get time() {
    return this.at;
  }
}

// ------------------------------------------------------------------ waits for movement

/** a click until the pointer has moved a few pixels, then the drag made by `begin` */
export class Pending implements Drag {
  autoScroll: 'x' | 'xy' | null = null;
  cursor: string;
  private from: PointerInfo;
  private begin: () => Drag | null;
  private click: ((p: PointerInfo) => void) | undefined;
  private inner: Drag | null = null;
  private slop: number;

  constructor(from: PointerInfo, cursor: string, begin: () => Drag | null, click?: (p: PointerInfo) => void, slop = 4) {
    this.from = from;
    this.cursor = cursor;
    this.begin = begin;
    this.click = click;
    this.slop = slop;
  }

  move(p: PointerInfo) {
    if (!this.inner) {
      if (Math.hypot(p.x - this.from.x, p.y - this.from.y) < this.slop) return;
      this.inner = this.begin();
      if (!this.inner) return;
      this.autoScroll = this.inner.autoScroll;
      this.cursor = this.inner.cursor;
    }
    this.inner.move(p);
  }
  end(p: PointerInfo) {
    if (this.inner) this.inner.end(p);
    else this.click?.(p);
  }
  cancel() {
    this.inner?.cancel();
  }
}

// ------------------------------------------------------------------ scrubbing and panning

export class Scrub implements Drag {
  autoScroll = 'x' as const;
  cursor = 'ew-resize';
  private host: DragHost;
  private points: number[];

  constructor(host: DragHost, p: PointerInfo) {
    this.host = host;
    player.pause();
    this.points = snapPoints(project(), { inPoint: state().inPoint, outPoint: state().outPoint });
    this.move(p);
  }
  move(p: PointerInfo) {
    let t = Math.max(0, xTime(this.host.view, p.x));
    const hit = snapOn(p) ? snap([t], this.points, 6 / this.host.view.zoom) : null;
    if (hit) t = hit.line;
    state().seek(t);
    this.host.feedback.snapLine = hit ? hit.line : null;
    this.host.feedback.tooltip = null;
    this.host.refresh();
  }
  end() {}
  cancel() {}
}

export class Pan implements Drag {
  autoScroll = null;
  cursor = 'grabbing';
  private last: PointerInfo;
  private scrollBy: (dx: number, dy: number) => void;
  constructor(p: PointerInfo, scrollBy: (dx: number, dy: number) => void) {
    this.last = p;
    this.scrollBy = scrollBy;
  }
  move(p: PointerInfo) {
    this.scrollBy(this.last.x - p.x, this.last.y - p.y);
    this.last = p;
  }
  end() {}
  cancel() {}
}

// ------------------------------------------------------------------ box selection

export class Marquee implements Drag {
  autoScroll = 'xy' as const;
  cursor = 'crosshair';
  private host: DragHost;
  private anchor: { t: number; y: number };
  private initial: string[];
  private before: string[];

  constructor(host: DragHost, p: PointerInfo, additive: boolean) {
    this.host = host;
    this.anchor = { t: xTime(host.view, p.x), y: contentY(host.view, p.y) };
    this.before = state().selection;
    this.initial = additive ? this.before : [];
  }
  move(p: PointerInfo) {
    const { view } = this.host;
    const t = xTime(view, p.x), y = contentY(view, p.y);
    const t0 = Math.min(t, this.anchor.t), t1 = Math.max(t, this.anchor.t);
    const y0 = Math.min(y, this.anchor.y), y1 = Math.max(y, this.anchor.y);
    const flags = project().tracks ?? {};
    const inside = this.host.layout().boxes
      .filter((b) => b.start < t1 && b.end > t0 && b.row.y < y1 && b.row.y + b.row.h > y0 && !flags[b.row.key]?.locked)
      .map((b) => b.id);
    const next = [...new Set([...this.initial, ...inside])];
    const now = state().selection;
    if (next.length !== now.length || next.some((id, i) => id !== now[i])) state().select(next);
    const ax = timeX(view, this.anchor.t), ay = this.anchor.y - contentY(view, 0);
    this.host.feedback.marquee = { x: Math.min(ax, p.x), y: Math.min(ay, p.y), w: Math.abs(p.x - ax), h: Math.abs(p.y - ay) };
    this.host.refresh();
  }
  end() {}
  cancel() {
    state().select(this.before);
  }
}

// ------------------------------------------------------------------ moving

type Target =
  | { type: 'main' }
  | { type: 'overlay'; lane: number }
  | { type: 'audio'; lane: number }
  | { type: 'time' };

interface Plan {
  commit: () => void;
  select?: string[];
}

export class Move implements Drag {
  autoScroll = 'xy' as const;
  cursor = 'grabbing';
  private host: DragHost;
  private base: Project;
  private primary: Found;
  private ids: string[];
  private grab: number;
  private points: number[];
  private plan: Plan | null = null;

  constructor(host: DragHost, id: string, p: PointerInfo) {
    this.host = host;
    this.base = structuredClone(project());
    this.primary = findItem(this.base, id)!;
    const locked = this.base.tracks ?? {};
    const selection = state().selection.includes(id) ? state().selection : [id];
    this.ids = selection.filter((x) => {
      const f = findItem(this.base, x);
      return f && !locked[trackKey(f)]?.locked;
    });
    this.grab = xTime(host.view, p.x) - this.primary.item.start;
    this.points = snapPoints(this.base, { exclude: new Set(this.ids), playhead: state().playhead, inPoint: state().inPoint, outPoint: state().outPoint });
  }

  private target(p: PointerInfo): Target {
    const layout = this.host.layout();
    const cy = contentY(this.host.view, p.y);
    const row = rowAt(layout, cy) ?? (cy < 0 ? layout.rows[0] : layout.rows[layout.rows.length - 1]);
    const f = this.primary;
    const topOverlay = (this.base.overlays ?? []).reduce((m, c) => Math.max(m, c.track), 0);
    const lastAudio = this.base.audio.reduce((m, a) => Math.max(m, a.track ?? 0), -1);
    const above = row.type === 'new-overlay' || row.type === 'titles' || row.type === 'shapes' || row.type === 'captions';
    if (f.kind === 'clip' || f.kind === 'overlay') {
      const m = state().media[f.item.mediaId];
      if (row.type === 'overlay') return { type: 'overlay', lane: row.lane };
      if (above) return { type: 'overlay', lane: topOverlay + 1 };
      if ((row.type === 'audio' || row.type === 'new-audio') && m?.hasAudio && !f.item.muted) {
        return { type: 'audio', lane: row.type === 'audio' ? row.lane : lastAudio + 1 };
      }
      return row.type === 'main' || f.kind === 'clip' ? { type: 'main' } : { type: 'overlay', lane: f.item.track };
    }
    if (f.kind === 'audio') {
      if (row.type === 'audio') return { type: 'audio', lane: row.lane };
      if (row.type === 'new-audio') return { type: 'audio', lane: lastAudio + 1 };
      if (state().media[f.item.mediaId]?.type === 'video') {
        if (row.type === 'main') return { type: 'main' };
        if (row.type === 'overlay') return { type: 'overlay', lane: row.lane };
        if (above) return { type: 'overlay', lane: topOverlay + 1 };
      }
      return { type: 'audio', lane: f.item.track ?? 0 };
    }
    return { type: 'time' };
  }

  /** the cut where the pointer would insert into the main track */
  private insertionPoint(p: PointerInfo, moving: Set<string>): { index: number; time: number } | null {
    const clips = [...this.base.clips].sort((a, b) => a.start - b.start);
    const t = xTime(this.host.view, p.x);
    let at = clips.findIndex((c) => t < clipEnd(c));
    if (at < 0) at = clips.length;
    else if (moving.has(clips[at].id)) return null;
    else if (t >= clips[at].start + clipDuration(clips[at]) / 2) at++;
    const index = clips.slice(0, at).filter((c) => !moving.has(c.id)).length;
    const time = at < clips.length ? clips[at].start : clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
    return { index, time };
  }

  /** the row a ghost of `f` is drawn in; new tracks use the empty zones */
  private ghostRow(f: Found): Row {
    const rows = this.host.layout().rows;
    const found = rows.find((r) => r.key === trackKey(f));
    if (found) return found;
    if (f.kind === 'audio') return rows.find((r) => r.type === 'new-audio')!;
    const zone = rows.find((r) => r.type === 'new-overlay')!;
    return { ...zone, type: 'overlay', y: zone.y + zone.h - 40, h: 40 };
  }

  private ghost(f: Found, row = this.ghostRow(f), start = f.item.start, end = itemEnd(f)): Ghost {
    return { kind: f.kind, item: f.item, start, end, row };
  }

  private describe(p: PointerInfo, start: number, extra?: string) {
    const fps = this.base.fps;
    const lines = [`${timecode(start, fps)}  ${signed(start - this.primary.item.start, fps)}`];
    if (extra) lines.push(extra);
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines };
  }

  move(p: PointerInfo) {
    const fb = this.host.feedback;
    const view = this.host.view;
    const f = this.primary;
    const target = this.target(p);
    const magnetic = state().magnetic;
    const media = state().media;
    fb.dragging = true;
    fb.dim = new Set(this.ids);
    fb.ghosts = [];
    fb.insertion = null;
    fb.snapLine = null;
    fb.dropRow = null;
    this.plan = null;

    const rows = this.host.layout().rows;
    fb.dropRow = target.type === 'time' ? null
      : rows.find((r) => r.key === (target.type === 'main' ? 'main' : `${target.type}-${target.lane}`)) ??
        rows.find((r) => r.type === (target.type === 'audio' ? 'new-audio' : 'new-overlay')) ?? null;

    // ---- into the magnetic main track: show where it goes in
    if (target.type === 'main' && magnetic && f.kind !== 'audio') {
      if (isLockedKey(this.base, 'main')) return this.blocked(p, 'The main track is locked');
      const moving = new Set(f.kind === 'clip' ? this.ids.filter((id) => findItem(this.base, id)?.kind === 'clip') : [f.item.id]);
      fb.dim = moving;
      const spot = this.insertionPoint(p, moving);
      const main = rows.find((r) => r.type === 'main')!;
      if (!spot) {
        fb.dim = new Set();
        this.host.refresh();
        return;
      }
      fb.insertion = spot.time;
      // a light ghost follows the hand
      const items = [...moving].map((id) => findItem(this.base, id)!).sort((a, b) => a.item.start - b.item.start);
      const length = items.reduce((s, x) => s + itemEnd(x) - x.item.start, 0);
      let at = Math.max(0, xTime(view, p.x) - Math.min(this.grab, length));
      for (const x of items) {
        const d = itemEnd(x) - x.item.start;
        fb.ghosts.push(this.ghost(x, { ...main, y: main.y - 10 }, at, at + d));
        at += d;
      }
      fb.tooltip = { x: p.x, y: p.y, lines: [`Insert at ${timecode(spot.time, this.base.fps)}`] };
      this.plan = f.kind === 'clip'
        ? { commit: () => state().apply(moving.size > 1 ? 'Reorder clips' : 'Reorder clip', (d) => moveMain(d, [...moving], spot.index)) }
        : { commit: () => state().apply('Move to main track', (d) => moveItem(d, f.item.id, spot.time, { magnetic: true, track: 'main' })) };
      this.host.refresh();
      return;
    }

    // ---- everywhere else: free placement in time
    const length = itemEnd(f) - f.item.start;
    let start = xTime(view, p.x) - this.grab;
    const others = this.ids.map((id) => findItem(this.base, id)!).filter((x) => !(x.kind === 'clip' && magnetic));
    const sameLane = target.type === 'time' || (target.type === 'overlay' && f.kind === 'overlay') || (target.type === 'audio' && f.kind === 'audio') || (target.type === 'main' && f.kind === 'clip');
    const hit = snapOn(p) ? snap([start, start + length], this.points, snapThreshold(view)) : null;
    if (hit) start += hit.delta;
    start = Math.max(0, snapFrame(this.base, start));
    const group = sameLane && this.ids.length > 1;
    if (group && others.length) start = Math.max(start, f.item.start - Math.min(...others.map((x) => x.item.start)));

    // The same steps make the preview now and the change on release, which works on the
    // project as it is then: a file that finished uploading during the drag stays.
    const place = (draft: Project) => {
      let moved: string[] = [f.item.id];
      let shownStart = start;
      let note: string | undefined;
      let label = 'Move';

      if (group) {
        const laneDelta = target.type === 'overlay' && f.kind === 'overlay' ? target.lane - f.item.track
          : target.type === 'audio' && f.kind === 'audio' ? target.lane - (f.item.track ?? 0) : 0;
        moveItems(draft, this.ids, start - f.item.start, { magnetic, laneDelta });
        moved = others.map((x) => x.item.id);
      } else if (target.type === 'time') {
        moveItem(draft, f.item.id, start, { magnetic });
      } else if (target.type === 'audio' && (f.kind === 'clip' || f.kind === 'overlay')) {
        const id = detachAudio(draft, f.item.id, 0, media);
        if (!id) return 'This clip has no sound of its own';
        const a = findItem(draft, id)!.item as AudioClip;
        // pulled straight down, the sound stays in step with its picture
        if (snapOn(p) && Math.abs(xTime(view, p.x) - this.grab - f.item.start) * view.zoom < 24) shownStart = f.item.start;
        a.start = shownStart;
        a.track = freeLane(draft, 'audio', target.lane, shownStart, clipDuration(a), [id]);
        moved = [id];
        note = 'Sound only: the picture stays and is muted';
        label = 'Detach audio';
      } else if (f.kind === 'audio' && (target.type === 'main' || target.type === 'overlay')) {
        const id = clipFromSound(draft, media, f.item.id, { track: target.type, lane: target.type === 'overlay' ? target.lane : undefined, time: start, magnetic });
        if (!id) return 'This sound cannot go there';
        moved = [id];
        note = 'Brings the picture back';
        label = 'Show picture';
      } else if (target.type === 'audio') {
        shownStart = this.nearby(draft, 'audio', target.lane, start, length);
        moveItem(draft, f.item.id, shownStart, { magnetic, lane: target.lane });
      } else if (target.type === 'overlay') {
        if (f.kind === 'clip') {
          // closing the gap pulls everything after the clip back; keep it over the same footage
          const end = itemEnd(f);
          const time = magnetic && start >= end - 1e-4 ? start - length : start;
          moveItem(draft, f.item.id, time, { magnetic, track: 'overlay', lane: target.lane });
          label = 'Move to overlay track';
        } else {
          shownStart = this.nearby(draft, 'overlay', target.lane, start, length);
          moveItem(draft, f.item.id, shownStart, { magnetic, track: 'overlay', lane: target.lane });
        }
      } else {
        moveItem(draft, f.item.id, start, { magnetic, track: 'main' });
        shownStart = findItem(draft, f.item.id)?.item.start ?? start;
      }
      return { moved, shownStart, note, label };
    };

    const draft = structuredClone(this.base);
    const result = place(draft);
    if (typeof result === 'string') return this.blocked(p, result);
    const { moved, shownStart, note, label } = result;
    if (label === 'Detach audio') fb.dim = new Set();

    for (const id of moved) {
      const x = findItem(draft, id);
      if (!x) continue;
      const main = x.kind === 'clip';
      // for a clip leaving the main track the ghost stays under the pointer
      const from = id === f.item.id && f.kind === 'clip' && target.type === 'overlay' ? shownStart : x.item.start;
      fb.ghosts.push(this.ghost(x, main ? rows.find((r) => r.type === 'main')! : this.ghostRow(x), from, from + itemEnd(x) - x.item.start));
    }
    if (hit && Math.abs(hit.line - shownStart) < 1e-3) fb.snapLine = hit.line;
    else if (hit && Math.abs(hit.line - shownStart - length) < 1.5 / this.base.fps) fb.snapLine = hit.line;
    this.describe(p, shownStart, note);
    const select = [...moved];
    this.plan = {
      commit: () => state().apply(label, (d) => {
        const done = place(d);
        // new items (detached sound) get their ids now
        if (typeof done !== 'string') select.splice(0, select.length, ...done.moved);
      }),
      select,
    };
    this.host.refresh();
  }

  /** a small overlap with a neighbour means "next to it", a large one means "another lane" */
  private nearby(draft: Project, kind: 'overlay' | 'audio', lane: number, start: number, length: number): number {
    const list: (Clip | AudioClip)[] = kind === 'audio' ? draft.audio.filter((a) => (a.track ?? 0) === lane) : (draft.overlays ?? []).filter((o) => o.track === lane);
    const free = nearestFree(list.filter((x) => x.id !== this.primary.item.id), start, length);
    return Math.abs(free - start) * this.host.view.zoom <= Math.min(40, (length * this.host.view.zoom) / 2) ? free : start;
  }

  private blocked(p: PointerInfo, why: string) {
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [why] };
    this.host.refresh();
  }

  end() {
    this.plan?.commit();
    if (this.plan?.select) state().select(this.plan.select);
  }
  cancel() {}
}

// ------------------------------------------------------------------ trimming

export class Trim implements Drag {
  autoScroll = 'x' as const;
  cursor = 'ew-resize';
  private host: DragHost;
  private gesture: Gesture;
  private found: Found;
  private edge: 'start' | 'end';
  private grab: number;
  private points: number[];
  private keeper = new PlayheadKeeper();

  constructor(host: DragHost, id: string, edge: 'start' | 'end', p: PointerInfo) {
    this.host = host;
    player.pause();
    this.gesture = new Gesture('Trim');
    this.found = findItem(this.gesture.base, id)!;
    this.edge = edge;
    const end = itemEnd(this.found);
    this.grab = (edge === 'start' ? this.found.item.start : end) - xTime(host.view, p.x);
    const exclude = new Set([id]);
    // what a ripple trim carries along cannot be snapped to
    if (this.found.kind === 'clip' && state().magnetic) {
      for (const b of host.layout().boxes) if (b.start >= (edge === 'start' ? this.found.item.start + 1e-3 : end - 1e-3)) exclude.add(b.id);
    }
    this.points = snapPoints(this.gesture.base, { exclude, playhead: this.keeper.time, inPoint: state().inPoint, outPoint: state().outPoint });
  }

  move(p: PointerInfo) {
    const fb = this.host.feedback;
    const base = this.gesture.base;
    const fps = base.fps;
    const id = this.found.item.id;
    const oldStart = this.found.item.start, oldEnd = itemEnd(this.found);
    let t = xTime(this.host.view, p.x) + this.grab;
    const hit = snapOn(p) ? snap([t], this.points, snapThreshold(this.host.view)) : null;
    if (hit) t = hit.line;
    t = snapFrame(base, Math.max(0, t));
    const magnetic = state().magnetic;
    const media = state().media;
    this.gesture.update((d) => trimItem(d, media, id, this.edge, t, { magnetic }));

    const now = findItem(project(), id);
    if (!now) return;
    const start = now.item.start, end = itemEnd(now);
    const ripple = this.found.kind === 'clip' && magnetic;
    fb.offset = new Map();
    let edge = this.edge === 'start' ? start : end;
    if (ripple && this.edge === 'start') {
      // keep the edge under the pointer and the neighbours still; the gap closes on release
      const delta = (oldEnd - oldStart) - (end - start);
      edge = oldStart + delta;
      for (const b of this.host.layout().boxes) {
        const before = findItem(base, b.id);
        if (b.id !== id && before && Math.abs(before.item.start - b.start) > 1e-6) fb.offset.set(b.id, before.item.start - b.start);
      }
      fb.offset.set(id, delta);
    }
    fb.snapLine = hit && Math.abs(edge - hit.line) < 0.6 / fps ? hit.line : null;
    const change = (end - start) - (oldEnd - oldStart);
    const lines = [`${shortDuration(end - start)}  ${signed(change, fps)}`];
    if (Math.abs(edge - t) > 1.5 / fps) lines.push(isTimed(this.found.kind) ? 'No further: end of footage or a neighbour' : 'No further');
    fb.tooltip = { x: p.x, y: p.y, lines };
    preview(this.edge === 'start' ? firstFrame(start, fps) : lastFrame(end, fps));
    this.host.refresh();
  }

  end() {
    this.gesture.commit();
    this.keeper.restore();
    tellWhatWentAlong(this.gesture.base, [this.found.item.id]);
  }
  cancel() {
    this.gesture.cancel();
    this.keeper.restore();
  }
}

export class Roll implements Drag {
  autoScroll = 'x' as const;
  cursor = 'col-resize';
  private host: DragHost;
  private gesture = new Gesture('Roll cut');
  private left: string;
  private right: string;
  private keeper = new PlayheadKeeper();

  constructor(host: DragHost, left: string, right: string) {
    this.host = host;
    player.pause();
    this.left = left;
    this.right = right;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    const media = state().media;
    let t = xTime(this.host.view, p.x);
    const points = snapPoints(base, { exclude: new Set([this.left, this.right]), playhead: this.keeper.time });
    const hit = snapOn(p) ? snap([t], points, snapThreshold(this.host.view)) : null;
    if (hit) t = hit.line;
    this.gesture.update((d) => rollEdit(d, media, this.left, this.right, t));
    const right = findItem(project(), this.right);
    if (!right) return;
    const before = findItem(base, this.right)!.item.start;
    this.host.feedback.snapLine = hit && Math.abs(right.item.start - hit.line) < 0.6 / base.fps ? hit.line : null;
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`Cut ${timecode(right.item.start, base.fps)}  ${signed(right.item.start - before, base.fps)}`] };
    preview(firstFrame(right.item.start, base.fps));
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
    this.keeper.restore();
  }
  cancel() {
    this.gesture.cancel();
    this.keeper.restore();
  }
}

export class Slip implements Drag {
  autoScroll = null;
  cursor = 'col-resize';
  private host: DragHost;
  private gesture = new Gesture('Slip');
  private id: string;
  private from: PointerInfo;
  private keeper = new PlayheadKeeper();

  constructor(host: DragHost, id: string, p: PointerInfo) {
    this.host = host;
    player.pause();
    this.id = id;
    this.from = p;
  }
  move(p: PointerInfo) {
    const media = state().media;
    // the footage moves with the hand: dragging right shows what came earlier
    const seconds = (this.from.x - p.x) / this.host.view.zoom;
    this.gesture.update((d) => slipItem(d, media, this.id, seconds));
    const item = findItem(project(), this.id)?.item as Clip | undefined;
    if (!item) return;
    const fps = project().fps;
    const lines = [`Shows ${timecode(item.in, fps)} – ${timecode(item.out, fps)}`];
    if (media[item.mediaId]?.type === 'image') lines[0] = 'A still picture cannot be slipped';
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines };
    preview(firstFrame(item.start, fps));
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
    this.keeper.restore();
  }
  cancel() {
    this.gesture.cancel();
    this.keeper.restore();
  }
}

// ------------------------------------------------------------------ fades, volume, keyframes

export class Fade implements Drag {
  autoScroll = null;
  cursor = 'ew-resize';
  private host: DragHost;
  private gesture = new Gesture('Fade');
  private id: string;
  private edge: 'in' | 'out';

  constructor(host: DragHost, id: string, edge: 'in' | 'out') {
    this.host = host;
    this.id = id;
    this.edge = edge;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    const item = findItem(base, this.id)!.item as Clip;
    const length = clipDuration(item);
    const t = xTime(this.host.view, p.x);
    const other = this.edge === 'in' ? item.fadeOut : item.fadeIn;
    const wanted = this.edge === 'in' ? t - item.start : item.start + length - t;
    const seconds = Math.max(0, Math.min(length - Math.min(other, length), Math.round(wanted * base.fps) / base.fps));
    const key = this.edge === 'in' ? 'fadeIn' : 'fadeOut';
    const ids = state().selection.includes(this.id) ? state().selection : [this.id];
    this.gesture.update((d) => {
      for (const id of fadeTargets(d, ids, this.edge)) {
        const f = findItem(d, id);
        if (!f || !isTimed(f.kind) || isLockedKey(d, trackKey(f))) continue;
        const c = f.item as Clip;
        c[key] = Math.round(Math.min(seconds, clipDuration(c)) * 1e6) / 1e6;
      }
    });
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`Fade ${this.edge} ${shortDuration(seconds)}`] };
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const decibels = (v: number) => (v <= 0.001 ? '−∞ dB' : `${v >= 1 ? '+' : '−'}${Math.abs(20 * Math.log10(v)).toFixed(1)} dB`);
/** pixels of vertical drag for 100 % volume */
const VOLUME_PX = 70;

function clampVolume(v: number): number {
  if (Math.abs(v - 1) < 0.045) return 1;
  return Math.max(0, Math.min(2, Math.round(v * 100) / 100));
}

export class Volume implements Drag {
  autoScroll = null;
  cursor = 'ns-resize';
  private host: DragHost;
  private gesture = new Gesture('Volume');
  private ids: string[];
  private id: string;
  private fromY: number;
  private grabbed: number;

  constructor(host: DragHost, id: string, p: PointerInfo) {
    this.host = host;
    this.id = id;
    this.ids = state().selection.includes(id) ? state().selection : [id];
    this.fromY = p.y;
    const item = findItem(this.gesture.base, id)!.item as Clip;
    this.grabbed = keyframeValue(item.keyframes?.volume, xTime(host.view, p.x) - item.start, item.volume);
  }
  move(p: PointerInfo) {
    let delta = (this.fromY - p.y) / VOLUME_PX;
    if (p.shift) delta /= 5;
    const value = clampVolume(this.grabbed + delta);
    const change = value - this.grabbed;
    this.gesture.update((d) => {
      for (const id of this.ids) {
        const f = findItem(d, id);
        if (!f || !isTimed(f.kind) || isLockedKey(d, trackKey(f))) continue;
        const c = f.item as Clip;
        if (c.keyframes?.volume?.length) c.keyframes.volume = c.keyframes.volume.map((k) => ({ ...k, v: clampVolume(k.v + change) }));
        else c.volume = id === this.id ? value : clampVolume(c.volume + change);
      }
    });
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`Volume ${percent(value)}  ${decibels(value)}`] };
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

export class VolumeKey implements Drag {
  autoScroll = null;
  cursor = 'move';
  private host: DragHost;
  private gesture = new Gesture('Volume keyframe');
  private id: string;
  private index: number;
  private fromY: number;

  constructor(host: DragHost, id: string, index: number, p: PointerInfo) {
    this.host = host;
    this.id = id;
    this.index = index;
    this.fromY = p.y;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    const item = findItem(base, this.id)!.item as Clip;
    const keys = item.keyframes!.volume!;
    const key = keys[this.index];
    const frame = 1 / base.fps;
    const before = Math.max(0, ...keys.filter((k) => k.t < key.t).map((k) => k.t + frame));
    const after = Math.min(clipDuration(item), ...keys.filter((k) => k.t > key.t).map((k) => k.t - frame));
    const t = Math.max(before, Math.min(after, Math.round((xTime(this.host.view, p.x) - item.start) * base.fps) / base.fps));
    const v = clampVolume(key.v + (this.fromY - p.y) / VOLUME_PX);
    this.gesture.update((d) => {
      const c = findItem(d, this.id)!.item as Clip;
      c.keyframes!.volume![this.index] = { ...key, t: Math.round(t * 1e6) / 1e6, v };
    });
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`${percent(v)} at ${timecode(item.start + t, base.fps)}`] };
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

/** moves all keyframes an item has at one moment */
export class KeyTime implements Drag {
  autoScroll = 'x' as const;
  cursor = 'ew-resize';
  private host: DragHost;
  private gesture = new Gesture('Move keyframe');
  private id: string;
  private at: number;

  constructor(host: DragHost, id: string, at: number) {
    this.host = host;
    this.id = id;
    this.at = at;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    const found = findItem(base, this.id)!;
    const length = itemEnd(found) - found.item.start;
    const fps = base.fps;
    const lists = Object.values((found.item as Clip).keyframes ?? {}).flatMap((l) => l ?? []);
    const frame = 1 / fps;
    const before = Math.max(0, ...lists.filter((k) => k.t < this.at - 1e-3).map((k) => k.t + frame));
    const after = Math.min(length, ...lists.filter((k) => k.t > this.at + 1e-3).map((k) => k.t - frame));
    let t = Math.round((xTime(this.host.view, p.x) - found.item.start) * fps) / fps;
    t = Math.round(Math.max(before, Math.min(after, t)) * 1e6) / 1e6;
    this.gesture.update((d) => {
      const item = findItem(d, this.id)!.item as Clip;
      for (const list of Object.values(item.keyframes ?? {})) for (const k of list ?? []) if (Math.abs(k.t - this.at) < 1e-3) k.t = t;
    });
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`Keyframe ${timecode(found.item.start + t, fps)}`] };
    preview(found.item.start + t);
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

// ------------------------------------------------------------------ transitions, markers, range

export class TransitionLength implements Drag {
  autoScroll = null;
  cursor = 'ew-resize';
  private host: DragHost;
  private gesture = new Gesture('Transition length');
  private clipId: string;

  constructor(host: DragHost, clipId: string) {
    this.host = host;
    this.clipId = clipId;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    const clip = base.clips.find((c) => c.id === this.clipId)!;
    const old = clip.transition as Transition;
    const max = maxTransition(base, this.clipId);
    const wanted = 2 * Math.abs(xTime(this.host.view, p.x) - clip.start);
    const duration = Math.round(Math.max(2 / base.fps, Math.min(max, Math.round(wanted * base.fps) / base.fps)) * 1e6) / 1e6;
    this.gesture.update((d) => setTransition(d, this.clipId, { type: old.type, duration }));
    state().selectTransition(this.clipId);
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`Transition ${shortDuration(duration)}`] };
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

export class MarkerDrag implements Drag {
  autoScroll = 'x' as const;
  cursor = 'ew-resize';
  private host: DragHost;
  private gesture = new Gesture('Move marker');
  private id: string;

  constructor(host: DragHost, id: string) {
    this.host = host;
    this.id = id;
  }
  move(p: PointerInfo) {
    const base = this.gesture.base;
    let t = xTime(this.host.view, p.x);
    const points = snapPoints(base, { exclude: new Set([this.id]), playhead: state().playhead });
    const hit = snapOn(p) ? snap([t], points, snapThreshold(this.host.view)) : null;
    if (hit) t = hit.line;
    t = Math.max(0, snapFrame(base, t));
    this.gesture.update((d) => {
      const m = d.markers!.find((x) => x.id === this.id)!;
      m.t = t;
      d.markers!.sort((a, b) => a.t - b.t);
    });
    this.host.feedback.snapLine = hit ? hit.line : null;
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [timecode(t, base.fps)] };
    this.host.refresh();
  }
  end() {
    this.gesture.commit();
  }
  cancel() {
    this.gesture.cancel();
  }
}

export class RangeEdge implements Drag {
  autoScroll = 'x' as const;
  cursor = 'ew-resize';
  private host: DragHost;
  private which: 'in' | 'out';

  constructor(host: DragHost, which: 'in' | 'out') {
    this.host = host;
    this.which = which;
  }
  move(p: PointerInfo) {
    const { inPoint, outPoint } = state();
    const base = project();
    let t = xTime(this.host.view, p.x);
    const hit = snapOn(p) ? snap([t], snapPoints(base, { playhead: state().playhead }), snapThreshold(this.host.view)) : null;
    if (hit) t = hit.line;
    t = Math.max(0, snapFrame(base, t));
    const frame = 1 / base.fps;
    if (this.which === 'in') state().set({ inPoint: Math.min(t, (outPoint ?? Infinity) - frame) });
    else state().set({ outPoint: Math.max(t, (inPoint ?? 0) + frame) });
    this.host.feedback.tooltip = { x: p.x, y: p.y, lines: [`${this.which === 'in' ? 'In' : 'Out'} ${timecode(t, base.fps)}`] };
    this.host.refresh();
  }
  end() {}
  cancel() {}
}

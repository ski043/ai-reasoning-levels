// The imperative half of the timeline: view state (zoom, scroll), drawing, and turning
// pointer, wheel and drop events into drags and commands.
import { clipDuration, projectDuration } from '../../../shared/timeline.ts';
import type { Clip, Caption, MediaItem, Title } from '../../../shared/types.ts';
import { useEditor } from '../state/store.ts';
import type { EditorState } from '../state/store.ts';
import { fillGroup, findItem, isLockedKey, itemEnd, maxTransition, snapFrame, splitItem, trackKey } from '../state/ops.ts';
import * as cmd from './commands.ts';
import { dragKind, dragPayload, dropPayload, dropTransition, importAt, previewDrop, watchDrags } from './dnd.ts';
import type { Place } from './dnd.ts';
import { Fade, KeyTime, MarkerDrag, Marquee, Move, Pan, Pending, RangeEdge, Roll, Scrub, Slip, TransitionLength, Trim, Volume, VolumeKey, noFeedback } from './drags.ts';
import type { Drag, DragHost, Feedback, PointerInfo } from './drags.ts';
import { drawOverlay, drawScene, itemOf } from './draw.ts';
import type { Hover, Scene } from './draw.ts';
import { shortDuration, timecode } from './format.ts';
import { PAD_LEFT, RULER_H, boxRect, contentY, rowY, timeX, transitionButton, xTime } from './geometry.ts';
import type { View } from './geometry.ts';
import { hitTest } from './hit.ts';
import type { Hit } from './hit.ts';
import { ROW_GAP, buildLayout, rowAt, squeezeFor } from './layout.ts';
import type { Layout } from './layout.ts';
import { useHeights } from './heights.ts';
import { MediaCache } from './media.ts';
import { TRANSITION_NAMES, emptyMenu, itemMenu, keyframeMenu, markerMenu, rulerMenu, transitionMenu, volumeKeyMenu } from './menus.ts';
import { snap, snapPoints } from './snap.ts';
import { readTheme } from './theme.ts';
import type { Theme } from './theme.ts';
import { closeEditor, closeMenu, openEditor, openMenu, useTimelineUI } from './uiStore.ts';
import { registerView } from './viewport.ts';
import { filesFromDrop } from '../ui/upload.ts';
import { useTidy } from '../ui/dialogs/TidyDialog.tsx';
import type { TimelineView } from './viewport.ts';

const state = () => useEditor.getState();
const EDGE = 40;

export interface Elements {
  scroller: HTMLDivElement;
  content: HTMLDivElement;
  sticky: HTMLDivElement;
  base: HTMLCanvasElement;
  top: HTMLCanvasElement;
}

export class TimelineController implements DragHost, TimelineView {
  view: View = { width: 0, height: 0, scrollX: 0, scrollY: 0, zoom: 80, topPad: 8 };
  feedback: Feedback = noFeedback();

  private el: Elements;
  private baseCtx: CanvasRenderingContext2D;
  private topCtx: CanvasRenderingContext2D;
  private theme: Theme;
  private cache: MediaCache;
  private layoutFor: unknown = null;
  private layoutHeight = -1;
  private squeeze = 0;
  private cachedLayout: Layout | null = null;
  private hover: Hover = {};
  private hoverTip: Feedback['tooltip'] = null;
  private skim: number | null = null;
  private blade: { time: number; y: number; h: number; all: boolean } | null = null;
  private drag: Drag | null = null;
  private pointer: PointerInfo | null = null;
  private frameId = 0;
  private autoId = 0;
  private dirtyBase = true;
  private needFit = true;
  private dropping = false;
  private cleanup: (() => void)[] = [];
  private mediaSignature = '';

  constructor(el: Elements) {
    this.el = el;
    this.baseCtx = el.base.getContext('2d', { alpha: false })!;
    this.topCtx = el.top.getContext('2d')!;
    this.theme = readTheme(el.scroller);
    this.cache = new MediaCache(() => this.refresh());
    this.view.zoom = state().zoom;
    this.listen();
    this.resize();
  }

  dispose() {
    this.cancelDrag();
    cancelAnimationFrame(this.frameId);
    cancelAnimationFrame(this.autoId);
    for (const off of this.cleanup) off();
    this.cache.dispose();
    useTimelineUI.setState({ menu: null, editor: null });
  }

  // ---------------------------------------------------------------- wiring

  private on<K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, handler: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions | boolean) {
    target.addEventListener(type, handler as EventListener, options);
    this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options));
  }

  private listen() {
    const s = this.el.scroller;
    this.on(s, 'pointerdown', (e) => this.pointerDown(e));
    this.on(s, 'pointermove', (e) => this.pointerMove(e));
    this.on(s, 'pointerup', (e) => this.pointerUp(e));
    this.on(s, 'pointercancel', () => this.cancelDrag());
    this.on(s, 'lostpointercapture', (e) => this.drag && this.pointerUp(e));
    this.on(s, 'pointerleave', () => this.pointerLeave());
    this.on(s, 'dblclick', (e) => this.doubleClick(e));
    this.on(s, 'contextmenu', (e) => this.contextMenu(e));
    this.on(s, 'scroll', () => {
      this.view.scrollX = s.scrollLeft;
      this.view.scrollY = s.scrollTop;
      closeEditor();
      this.refresh();
    }, { passive: true });
    this.on(s, 'wheel', (e) => this.wheel(e), { passive: false });
    this.on(s, 'dragenter', (e) => this.dragOver(e));
    this.on(s, 'dragover', (e) => this.dragOver(e));
    this.on(s, 'dragleave', (e) => {
      if (!(e.relatedTarget instanceof Node) || !s.contains(e.relatedTarget)) this.dragLeave();
    });
    this.on(s, 'drop', (e) => this.drop(e));
    this.on(window, 'dragend', () => this.dragLeave());
    this.on(window, 'keydown', (e) => this.keyDown(e), true);
    this.on(window, 'keyup', (e) => this.modifierChange(e), true);
    this.on(window, 'blur', () => {
      if (this.drag && this.pointer) this.finish(this.pointer);
    });
    const resize = new ResizeObserver(() => this.resize());
    resize.observe(s);
    this.cleanup.push(() => resize.disconnect());
    this.cleanup.push(watchDrags());
    this.cleanup.push(registerView(this));
    this.cleanup.push(useEditor.subscribe((next, prev) => this.stateChanged(next, prev)));
    this.cleanup.push(useHeights.subscribe(() => {
      this.cachedLayout = null;
      this.refresh();
    }));
    this.cleanup.push(useTidy.subscribe(() => this.refresh()));
    void document.fonts?.ready.then(() => this.refresh());
  }

  private stateChanged(s: EditorState, prev: EditorState) {
    let redraw = false;
    if (s.project?.id !== prev.project?.id) {
      this.needFit = true;
      this.el.scroller.scrollLeft = 0;
      this.el.scroller.scrollTop = 0;
      this.view.scrollX = this.view.scrollY = 0;
      closeMenu();
      closeEditor();
    }
    if (s.project !== prev.project) redraw = true;
    if (s.media !== prev.media) {
      const signature = Object.values(s.media).map((m) => `${m.id}:${m.status}:${m.proxy ? 1 : 0}:${m.filmstrip ? 1 : 0}`).join();
      if (signature !== this.mediaSignature) this.cache.forgetFailures();
      this.mediaSignature = signature;
      redraw = true;
    }
    if (s.selection !== prev.selection || s.selectedTransition !== prev.selectedTransition || s.tool !== prev.tool ||
      s.inPoint !== prev.inPoint || s.outPoint !== prev.outPoint || s.snapping !== prev.snapping) redraw = true;
    if (s.tool !== prev.tool) {
      this.blade = null;
      if (this.pointer && !this.drag) this.updateHover(this.pointer);
    }
    if (s.zoom !== prev.zoom && Math.abs(s.zoom - this.view.zoom) > 1e-9) this.applyZoom(s.zoom, this.anchorX());
    if (s.playhead !== prev.playhead) this.follow(s, prev.playhead);
    if (redraw) this.refresh();
    else if (s.playhead !== prev.playhead || s.playing !== prev.playing) this.schedule();
    // something added from elsewhere (library button, a list) should be in view
    if (s.selection !== prev.selection && s.selection.length === 1 && !prev.selection.includes(s.selection[0]) && !this.drag && !this.dropping) {
      const id = s.selection[0];
      requestAnimationFrame(() => {
        const box = this.layout().byId.get(id);
        if (!box || !state().selection.includes(id)) return;
        if (timeX(this.view, box.end) < 0 || timeX(this.view, box.start) > this.view.width) this.reveal(box.start);
      });
    }
  }

  private follow(s: EditorState, before: number) {
    if (this.drag || this.view.width === 0) return;
    const x = timeX(this.view, s.playhead);
    if (s.playing) {
      const was = timeX(this.view, before);
      // turn the page, unless the user has scrolled elsewhere to look at something
      if (was >= -2 && was <= this.view.width + 2 && (x > this.view.width - 24 || x < 0)) this.scrollTo(PAD_LEFT + s.playhead * this.view.zoom - this.view.width * 0.08);
    } else if (x < 0 || x > this.view.width - 4) this.reveal(s.playhead);
  }

  // ---------------------------------------------------------------- view

  layout(): Layout {
    const project = state().project;
    // row heights stay as they are during a drag, else rows would move under the pointer
    const frozen = !!this.drag || this.dropping;
    const available = frozen ? this.layoutHeight : this.view.height - RULER_H - 10;
    if (!this.cachedLayout || this.layoutFor !== project || this.layoutHeight !== available) {
      this.layoutFor = project;
      this.layoutHeight = available;
      const data = project ?? { name: '', width: 16, height: 16, fps: 30, clips: [], audio: [], titles: [] };
      const heights = useHeights.getState();
      let layout = buildLayout(data, 0, heights);
      // a little room stays free above the tracks: that is where B-roll is dropped
      if (!frozen) this.squeeze = available > 0 ? squeezeFor(layout, available - (available > layout.height ? 24 : 0), heights) : 0;
      if (this.squeeze) layout = buildLayout(data, this.squeeze, heights);
      this.cachedLayout = layout;
    }
    return this.cachedLayout;
  }

  private duration() {
    const p = state().project;
    return p ? projectDuration(p) : 0;
  }

  /** when the tracks do not fit, start with the main track and the sound below it in view */
  private showMain(layout: Layout) {
    const main = layout.rows.find((r) => r.type === 'main')!;
    const below = layout.rows.find((r) => r.type === 'audio') ?? main;
    const top = this.view.topPad;
    const wanted = Math.min(RULER_H + top + below.y + below.h + 4 - this.view.height, top + main.y);
    // start at the top of a row rather than in the middle of one
    let scroll = 0;
    for (const r of layout.rows) if (top + r.y <= wanted) scroll = top + r.y;
    // unless that would leave the main track cut off
    const needed = RULER_H + top + main.y + main.h + 4 - this.view.height;
    this.el.scroller.scrollTop = Math.max(0, scroll >= needed ? scroll : wanted);
  }

  private sizeContent() {
    const { view } = this;
    const tail = Math.max((view.width * 0.5) / view.zoom, 5);
    let width = Math.max(view.width, PAD_LEFT + (this.duration() + tail) * view.zoom);
    // while dragging near the end there must always be somewhere to scroll to
    if (this.drag || this.dropping) width = Math.max(width, view.scrollX + view.width * 1.4);
    const height = Math.max(view.height, RULER_H + view.topPad + this.layout().height + 6);
    const style = this.el.content.style;
    const w = `${Math.ceil(width)}px`, h = `${Math.ceil(height)}px`;
    if (style.width !== w) style.width = w;
    if (style.height !== h) style.height = h;
  }

  private resize() {
    const { scroller, sticky, base, top } = this.el;
    const width = scroller.clientWidth, height = scroller.clientHeight;
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    this.view.width = width;
    this.view.height = height;
    sticky.style.width = `${width}px`;
    sticky.style.height = `${height}px`;
    for (const c of [base, top]) {
      if (c.width !== Math.round(width * dpr) || c.height !== Math.round(height * dpr)) {
        c.width = Math.round(width * dpr);
        c.height = Math.round(height * dpr);
        c.style.width = `${width}px`;
        c.style.height = `${height}px`;
      }
    }
    this.dirtyBase = true;
    this.frame();
  }

  refresh() {
    this.dirtyBase = true;
    this.schedule();
  }

  private schedule() {
    if (!this.frameId) this.frameId = requestAnimationFrame(() => this.frame());
  }

  private frame() {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
    const s = state();
    if (!this.view.width) return;
    const layout = this.layout();
    const dpr = window.devicePixelRatio || 1;
    if (Math.round(this.view.width * dpr) !== this.el.base.width) return this.resize();
    if (this.dirtyBase) {
      if (!this.drag && !this.dropping) {
        this.view.topPad = Math.max(4, Math.min(70, Math.floor((this.view.height - RULER_H - layout.height) / 2)));
      }
      const duration = this.duration();
      if (this.needFit && s.project && duration > 0) {
        this.needFit = false;
        // show the whole video, but do not blow a short first clip up to the full width
        this.view.zoom = this.clampZoom((this.view.width - 50) / Math.max(duration * 1.15, 12));
        this.el.scroller.scrollLeft = 0;
        s.set({ zoom: this.view.zoom });
        this.sizeContent();
        this.showMain(layout);
      }
      this.sizeContent();
      this.view.scrollX = this.el.scroller.scrollLeft;
      this.view.scrollY = this.el.scroller.scrollTop;
    }
    if (s.project) {
      if (this.dirtyBase) {
        this.baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawScene(this.baseCtx, this.scene(s, layout));
        this.publish(layout);
      }
      this.topCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawOverlay(this.topCtx, this.view, this.theme, s.project.fps, {
        playhead: s.playhead,
        skim: this.drag || this.dropping ? null : this.skim,
        snapLine: this.feedback.snapLine,
        blade: this.drag ? null : this.blade,
        tooltip: this.feedback.tooltip ?? (this.drag ? null : this.hoverTip),
      });
    } else {
      this.baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.baseCtx.fillStyle = this.theme.bg1;
      this.baseCtx.fillRect(0, 0, this.view.width, this.view.height);
      this.topCtx.clearRect(0, 0, this.el.top.width, this.el.top.height);
    }
    this.dirtyBase = false;
  }

  private scene(s: EditorState, layout: Layout): Scene {
    const f = this.feedback;
    return {
      view: this.view, theme: this.theme, project: s.project!, media: s.media, layout, cache: this.cache,
      selection: new Set(s.selection), selectedTransition: s.selectedTransition, hover: this.hover,
      duration: projectDuration(s.project!), inPoint: s.inPoint, outPoint: s.outPoint,
      dim: f.dim, offset: f.offset, ghosts: f.ghosts, insertion: f.insertion, dropCut: f.dropCut,
      dragging: f.dragging, dropRow: f.dropRow, marquee: f.marquee, over: f.over, tidy: useTidy.getState().preview,
    };
  }

  /** tells the React track headers where their rows are */
  private publish(layout: Layout) {
    const offsetY = RULER_H + this.view.topPad - this.view.scrollY;
    const old = useTimelineUI.getState();
    const same = old.offsetY === offsetY && old.lanes.length === layout.lanes.length &&
      layout.lanes.every((l, i) => old.lanes[i].key === l.key && old.lanes[i].y === l.y && old.lanes[i].h === l.h && old.lanes[i].subs === l.subs);
    if (!same) useTimelineUI.setState({ offsetY, lanes: layout.lanes });
  }

  private scrollTo(x: number) {
    this.sizeContent();
    this.el.scroller.scrollLeft = Math.max(0, x);
    this.view.scrollX = this.el.scroller.scrollLeft;
    this.refresh();
  }

  private clampZoom(z: number) {
    const fps = state().project?.fps ?? 30;
    const all = (Math.max(200, this.view.width) - 60) / Math.max(1, this.duration());
    return Math.max(Math.max(0.02, Math.min(4, all * 0.6)), Math.min(Math.max(1200, fps * 40), z));
  }

  zoomLimits(): [number, number] {
    return [this.clampZoom(0), this.clampZoom(1e9)];
  }

  /** where zooming keeps still: the playhead when visible, else the middle */
  private anchorX() {
    const x = timeX(this.view, state().playhead);
    return x >= 0 && x <= this.view.width ? x : this.view.width / 2;
  }

  private applyZoom(zoom: number, anchorX: number) {
    const t = xTime(this.view, anchorX);
    this.view.zoom = this.clampZoom(zoom);
    this.scrollTo(PAD_LEFT + t * this.view.zoom - anchorX);
  }

  setZoom(zoom: number, anchorX = this.anchorX()) {
    closeEditor();
    this.needFit = false;
    this.applyZoom(zoom, anchorX);
    state().set({ zoom: this.view.zoom });
  }

  zoomBy(factor: number) {
    this.setZoom(this.view.zoom * factor);
  }

  fit() {
    this.needFit = false;
    this.view.zoom = this.clampZoom((this.view.width - 50) / Math.max(this.duration(), 1));
    this.scrollTo(0);
    state().set({ zoom: this.view.zoom });
  }

  reveal(time: number) {
    const x = timeX(this.view, time);
    if (x >= 20 && x <= this.view.width - 20) return;
    this.scrollTo(PAD_LEFT + time * this.view.zoom - this.view.width * (x < 20 ? 0.2 : 0.75));
  }

  private wheel(e: WheelEvent) {
    const s = this.el.scroller;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.view.width : 1;
    if (e.ctrlKey || e.metaKey) {
      // wheel with Ctrl or Cmd, and trackpad pinch (which arrives the same way)
      e.preventDefault();
      const delta = Math.max(-30, Math.min(30, e.deltaY * unit));
      this.setZoom(this.view.zoom * Math.exp(-delta * 0.01), e.clientX - s.getBoundingClientRect().left);
      return;
    }
    // Shift, or nothing to scroll up and down: a plain wheel moves through time
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && (e.shiftKey || s.scrollHeight <= s.clientHeight + 1)) {
      e.preventDefault();
      s.scrollLeft += e.deltaY * unit;
    }
  }

  // ---------------------------------------------------------------- pointer

  private info(e: MouseEvent): PointerInfo {
    const r = this.el.scroller.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, shift: e.shiftKey, alt: e.altKey, mod: e.metaKey || e.ctrlKey };
  }

  private hit(x: number, y: number): Hit {
    const s = state();
    return hitTest({
      view: this.view, layout: this.layout(), project: s.project!, media: s.media, selection: new Set(s.selection),
      hoverId: this.hover.id, inPoint: s.inPoint, outPoint: s.outPoint,
    }, x, y);
  }

  private start(drag: Drag, e: PointerEvent, p: PointerInfo) {
    this.drag = drag;
    this.pointer = p;
    this.hoverTip = null;
    this.blade = null;
    this.el.scroller.setPointerCapture(e.pointerId);
    this.el.scroller.style.cursor = drag.cursor;
    this.autoScroll();
  }

  private pointerDown(e: PointerEvent) {
    const p = this.info(e);
    if (p.x >= this.view.width || p.y >= this.view.height) return; // the scrollbars
    closeMenu();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !this.el.scroller.contains(active)) active.blur();
    closeEditor();
    const s = state();
    if (!s.project || this.drag) return;
    e.preventDefault();
    if (e.button === 1) {
      return this.start(new Pan(p, (dx, dy) => {
        this.el.scroller.scrollLeft += dx;
        this.el.scroller.scrollTop += dy;
      }), e, p);
    }
    if (e.button !== 0) return;
    const hit = this.hit(p.x, p.y);
    if (hit.type === 'ruler') return this.start(new Scrub(this, p), e, p);
    if (s.tool === 'blade') {
      if (hit.type === 'item') this.cutAt(hit.box.id, p);
      return;
    }
    switch (hit.type) {
      case 'marker': {
        const t = s.project.markers!.find((m) => m.id === hit.id)!.t;
        return this.start(new Pending(p, 'ew-resize', () => new MarkerDrag(this, hit.id), () => s.seek(t), 3), e, p);
      }
      case 'range': return this.start(new RangeEdge(this, hit.which), e, p);
      case 'add-transition': return cmd.addTransition('dissolve', hit.clipId);
      case 'transition':
        s.selectTransition(hit.clipId);
        return this.start(new Pending(p, 'ew-resize', () => new TransitionLength(this, hit.clipId), undefined, 3), e, p);
      case 'empty': {
        const additive = p.shift || p.mod;
        return this.start(new Pending(p, 'crosshair', () => new Marquee(this, p, additive), (at) => {
          if (!additive) {
            s.select([]);
            s.seek(this.snappedTime(at));
          }
        }), e, p);
      }
      case 'item': return this.downOnItem(e, p, hit);
    }
  }

  private downOnItem(e: PointerEvent, p: PointerInfo, hit: Extract<Hit, { type: 'item' }>) {
    const s = state();
    const project = s.project!;
    const { box, part } = hit;
    const id = box.id;
    const locked = isLockedKey(project, box.row.key);
    if (locked) {
      s.toast('This track is locked');
      return;
    }

    // Alt on a cut rolls it; Alt on a clip slips it
    if (p.alt && (part === 'trim-start' || part === 'trim-end')) {
      const pair = this.neighbours(id, part);
      if (pair) {
        s.select([pair[0], pair[1]]);
        return this.start(new Roll(this, pair[0], pair[1]), e, p);
      }
    }
    if (p.alt && part === 'body' && (box.kind === 'clip' || box.kind === 'overlay' || box.kind === 'audio')) {
      s.select([id]);
      return this.start(new Pending(p, 'col-resize', () => new Slip(this, id, p), undefined, 3), e, p);
    }

    const additive = p.shift || (p.mod && !(part === 'volume' && p.alt));
    const wasSelected = s.selection.includes(id);
    if (additive && (part === 'body' || part === 'volume')) {
      if (wasSelected) {
        s.select(s.selection.filter((x) => x !== id));
        return;
      }
      s.select([id], true);
    } else if (!wasSelected) s.select(fillGroup(project, id));
    else if (s.selectedTransition) s.select(s.selection);

    switch (part) {
      case 'trim-start':
      case 'trim-end':
        return this.start(new Pending(p, 'ew-resize', () => new Trim(this, id, part === 'trim-start' ? 'start' : 'end', p), undefined, 2), e, p);
      case 'fade-in':
      case 'fade-out':
        return this.start(new Fade(this, id, part === 'fade-in' ? 'in' : 'out'), e, p);
      case 'volume':
        if (p.alt) return this.addVolumeKey(id, p);
        return this.start(new Pending(p, 'ns-resize', () => new Volume(this, id, p), undefined, 2), e, p);
      case 'volume-key':
        return this.start(new VolumeKey(this, id, hit.key!, p), e, p);
      case 'keyframe': {
        const at = hit.key!;
        const item = findItem(project, id)!.item;
        return this.start(new Pending(p, 'ew-resize', () => new KeyTime(this, id, at), () => s.seek(item.start + at), 3), e, p);
      }
      default:
        return this.start(new Pending(p, 'grabbing', () => new Move(this, id, p), () => {
          if (!additive && wasSelected && state().selection.length > 1) state().select(fillGroup(project, id));
        }), e, p);
    }
  }

  /** the two items that meet at this edge */
  private neighbours(id: string, part: 'trim-start' | 'trim-end'): [string, string] | null {
    const project = state().project!;
    const found = findItem(project, id);
    if (!found) return null;
    const key = trackKey(found);
    const mates = this.layout().boxes.filter((b) => b.row.key === key && b.id !== id);
    const at = part === 'trim-start' ? found.item.start : itemEnd(found);
    const other = mates.find((b) => Math.abs((part === 'trim-start' ? b.end : b.start) - at) < 0.02);
    if (!other || !['clip', 'overlay', 'audio'].includes(found.kind)) return null;
    return part === 'trim-start' ? [other.id, id] : [id, other.id];
  }

  private addVolumeKey(id: string, p: PointerInfo) {
    const s = state();
    s.apply('Add volume keyframe', (d) => {
      const c = findItem(d, id)!.item as Clip;
      const t = Math.round(Math.max(0, Math.min(clipDuration(c), snapFrame(d, xTime(this.view, p.x)) - c.start)) * 1e6) / 1e6;
      c.keyframes ??= {};
      const list = c.keyframes.volume ?? [];
      if (list.some((k) => Math.abs(k.t - t) < 0.5 / d.fps)) return;
      const value = list.length ? interpolate(list, t) : c.volume;
      c.keyframes.volume = [...list, { t, v: Math.round(value * 1000) / 1000 }].sort((a, b) => a.t - b.t);
    });
  }

  /** time under the pointer, on a frame, pulled to cuts and markers when snapping */
  private snappedTime(p: PointerInfo, extra: number[] = []): number {
    const s = state();
    const t = Math.max(0, xTime(this.view, p.x));
    const on = s.snapping !== p.mod;
    const hit = on && s.project ? snap([t], [...snapPoints(s.project, { playhead: s.playhead }), ...extra].sort((a, b) => a - b), 8 / this.view.zoom) : null;
    return snapFrame(s.project!, hit ? hit.line : t);
  }

  private cutAt(id: string, p: PointerInfo) {
    const s = state();
    const t = this.snappedTime(p);
    if (p.shift) {
      s.seek(t);
      s.apply('Split all tracks', (d) => {
        for (const box of this.layout().boxes) splitItem(d, s.media, box.id, t);
      });
      return;
    }
    s.apply('Split', (d) => void splitItem(d, s.media, id, t));
  }

  private pointerMove(e: PointerEvent) {
    const p = this.info(e);
    this.pointer = p;
    if (this.drag) {
      this.drag.move(p);
      this.el.scroller.style.cursor = this.drag.cursor;
      return;
    }
    if (e.buttons === 0) this.updateHover(p);
  }

  private updateHover(p: PointerInfo) {
    const s = state();
    if (!s.project || p.x >= this.view.width || p.y >= this.view.height) return this.pointerLeave();
    const hit = this.hit(p.x, p.y);
    const hover: Hover = {};
    let cursor = 'default';
    let tip: string[] | null = null;
    this.blade = null;
    this.skim = xTime(this.view, p.x) >= 0 ? snapFrame(s.project, xTime(this.view, p.x)) : null;
    if (hit.type === 'ruler') cursor = 'pointer';
    else if (hit.type === 'marker') {
      hover.marker = hit.id;
      cursor = 'pointer';
      const m = s.project.markers!.find((x) => x.id === hit.id)!;
      tip = [m.label || 'Marker', timecode(m.t, s.project.fps)];
    } else if (hit.type === 'range') cursor = 'ew-resize';
    else if (hit.type === 'transition') {
      cursor = hit.part === 'edge' ? 'ew-resize' : 'pointer';
      const tr = s.project.clips.find((c) => c.id === hit.clipId)?.transition;
      if (tr) tip = [`${TRANSITION_NAMES[tr.type]} ${shortDuration(tr.duration)}`];
    } else if (hit.type === 'add-transition') {
      hover.cut = hit.clipId;
      hover.part = 'add-transition';
      cursor = 'pointer';
      tip = ['Add transition'];
    } else if (hit.type === 'item') {
      hover.id = hit.box.id;
      hover.part = hit.part;
      const item = itemOf(s.project, hit.box) as Clip | undefined;
      const locked = isLockedKey(s.project, hit.box.row.key);
      if (locked) cursor = 'not-allowed';
      else if (s.tool === 'blade') {
        cursor = 'crosshair';
        const t = this.snappedTime(p);
        this.skim = null;
        this.blade = { time: t, y: rowY(this.view, hit.box.row), h: hit.box.row.h, all: p.shift };
      } else if (hit.part === 'trim-start' || hit.part === 'trim-end') cursor = p.alt && this.neighbours(hit.box.id, hit.part) ? 'col-resize' : 'ew-resize';
      else if (hit.part === 'fade-in' || hit.part === 'fade-out') {
        cursor = 'pointer';
        tip = [`Fade ${hit.part === 'fade-in' ? 'in' : 'out'} ${shortDuration(hit.part === 'fade-in' ? item!.fadeIn : item!.fadeOut)}`, 'Drag to change'];
      } else if (hit.part === 'volume') {
        cursor = p.alt ? 'copy' : 'ns-resize';
        tip = [`Volume ${Math.round(item!.volume * 100)}%`];
      } else if (hit.part === 'volume-key') cursor = 'move';
      else if (hit.part === 'keyframe') {
        cursor = 'ew-resize';
        tip = [`Keyframe ${timecode(item!.start + hit.key!, s.project.fps)}`];
      } else if (p.alt && ['clip', 'overlay', 'audio'].includes(hit.box.kind)) cursor = 'col-resize';
    } else if (hit.type === 'empty') {
      // near a plain cut, offer a transition
      cursor = 'default';
    }
    this.el.scroller.style.cursor = cursor;
    const tooltip = tip ? { x: p.x, y: p.y, lines: tip } : null;
    const changed = hover.id !== this.hover.id || hover.part !== this.hover.part || hover.cut !== this.hover.cut || hover.marker !== this.hover.marker;
    this.hover = hover;
    this.hoverTip = tooltip;
    if (changed) this.refresh();
    else this.schedule();
  }

  private pointerLeave() {
    if (this.drag) return;
    this.pointer = null;
    this.skim = null;
    this.blade = null;
    this.hoverTip = null;
    if (this.hover.id || this.hover.cut || this.hover.marker) this.dirtyBase = true;
    this.hover = {};
    this.schedule();
  }

  private pointerUp(e: PointerEvent) {
    if (!this.drag) return;
    const p = this.info(e);
    this.finish(p);
    this.updateHover(p);
  }

  private finish(p: PointerInfo) {
    const drag = this.drag;
    if (!drag) return;
    cancelAnimationFrame(this.autoId);
    drag.end(p);
    this.settle();
  }

  private settle() {
    this.drag = null;
    this.feedback = noFeedback();
    this.el.scroller.style.cursor = 'default';
    this.refresh();
  }

  private cancelDrag() {
    if (!this.drag) return false;
    cancelAnimationFrame(this.autoId);
    this.drag.cancel();
    this.settle();
    return true;
  }

  private keyDown(e: KeyboardEvent) {
    if (!this.drag) {
      if (e.key === 'Alt' || e.key === 'Shift') this.modifierChange(e);
      return;
    }
    if (e.key === 'Escape') this.cancelDrag();
    else if (['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) this.modifierChange(e);
    // nothing else may edit the project in the middle of a drag
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  private modifierChange(e: KeyboardEvent) {
    if (!this.pointer || !['Shift', 'Control', 'Meta', 'Alt'].includes(e.key)) return;
    const p = { ...this.pointer, shift: e.shiftKey, alt: e.altKey, mod: e.metaKey || e.ctrlKey };
    this.pointer = p;
    if (this.drag) this.drag.move(p);
    else this.updateHover(p);
  }

  private autoScroll() {
    cancelAnimationFrame(this.autoId);
    const step = () => {
      const drag = this.drag, p = this.pointer;
      if (!drag || !p) return;
      this.autoId = requestAnimationFrame(step);
      if (!drag.autoScroll) return;
      const speed = (over: number) => Math.min(40, Math.ceil(over * 0.4));
      const dx = p.x < EDGE ? -speed(EDGE - p.x) : p.x > this.view.width - EDGE ? speed(p.x - this.view.width + EDGE) : 0;
      const dy = drag.autoScroll !== 'xy' ? 0 : p.y < RULER_H + 16 && p.y > 0 ? -speed((RULER_H + 16 - p.y)) : p.y > this.view.height - 24 ? speed(p.y - this.view.height + 24) : 0;
      if (!dx && !dy) return;
      const s = this.el.scroller;
      const x = s.scrollLeft, y = s.scrollTop;
      if (dx > 0) this.sizeContent();
      s.scrollLeft += dx;
      s.scrollTop += dy;
      if (s.scrollLeft === x && s.scrollTop === y) return;
      this.view.scrollX = s.scrollLeft;
      this.view.scrollY = s.scrollTop;
      drag.move(p);
      this.refresh();
    };
    this.autoId = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- double click, menus, text

  private doubleClick(e: MouseEvent) {
    const p = this.info(e);
    const s = state();
    if (!s.project || p.x >= this.view.width || p.y >= this.view.height) return;
    const hit = this.hit(p.x, p.y);
    if (hit.type === 'marker') this.renameMarker(hit.id);
    else if (hit.type === 'item' && (hit.box.kind === 'title' || hit.box.kind === 'caption')) this.editText(hit.box.id);
    else if (hit.type === 'item' && s.tool === 'select') s.seek(this.snappedTime(p));
  }

  private renameMarker(id: string) {
    const s = state();
    const m = s.project?.markers?.find((x) => x.id === id);
    if (!m) return;
    openEditor({
      x: Math.max(0, Math.min(this.view.width - 200, timeX(this.view, m.t) - 20)), y: RULER_H, width: 200, value: m.label ?? '', label: 'Marker name', multiline: false,
      commit: (value) => s.apply('Rename marker', (d) => {
        const x = d.markers?.find((k) => k.id === id);
        if (x) x.label = value.trim() || undefined;
      }),
    });
  }

  private editText(id: string) {
    const s = state();
    const found = s.project && findItem(s.project, id);
    const box = this.layout().byId.get(id);
    if (!found || !box || (found.kind !== 'title' && found.kind !== 'caption') || isLockedKey(s.project!, box.row.key)) return;
    this.reveal(box.start);
    const r = boxRect(this.view, box);
    const width = Math.max(220, Math.min(420, r.w));
    openEditor({
      x: Math.max(0, Math.min(this.view.width - width - 4, r.x)), y: r.y - 2, width, value: found.item.text, label: found.kind === 'title' ? 'Title text' : 'Caption text', multiline: true,
      commit: (value) => state().apply('Edit text', (d) => {
        const f = findItem(d, id);
        if (f?.kind === 'title') (f.item as Title).text = value;
        else if (f?.kind === 'caption') setCaptionText(f.item as Caption, value);
      }),
    });
  }

  private contextMenu(e: MouseEvent) {
    e.preventDefault();
    const p = this.info(e);
    const s = state();
    if (!s.project || this.drag || p.x >= this.view.width) return;
    closeEditor();
    this.hoverTip = null;
    this.schedule();
    // a keyboard "menu" key has no pointer position: use the selection
    const keyboard = e.button !== 2 && e.clientX === 0 && e.clientY === 0;
    const hit = keyboard && s.selection.length ? ({ type: 'item', box: this.layout().byId.get(s.selection[0])!, part: 'body' } as Hit) : this.hit(p.x, p.y);
    const time = snapFrame(s.project, Math.max(0, xTime(this.view, p.x)));
    const open = (items: Parameters<typeof openMenu>[2]) => openMenu(e.clientX, e.clientY, items);
    if (hit.type === 'marker') open(markerMenu(hit.id, () => this.renameMarker(hit.id)));
    else if (hit.type === 'ruler' || hit.type === 'range') open(rulerMenu(time));
    else if (hit.type === 'transition') {
      s.selectTransition(hit.clipId);
      open(transitionMenu(hit.clipId));
    } else if (hit.type === 'add-transition') {
      open([{ label: 'Add transition', disabled: true }, ...transitionMenu(hit.clipId)[0].submenu!]);
    } else if (hit.type === 'item' && hit.box) {
      if (!s.selection.includes(hit.box.id)) s.select(fillGroup(s.project, hit.box.id));
      const items = itemMenu(hit.box.id, time, (id) => this.editText(id));
      if (hit.part === 'keyframe') open([...keyframeMenu(hit.box.id, hit.key!), { separator: true }, ...items]);
      else if (hit.part === 'volume-key') open([...volumeKeyMenu(hit.box.id, hit.key!), { separator: true }, ...items]);
      else open(items);
    } else if (hit.type === 'empty') open(emptyMenu(time, () => this.fit()));
  }

  // ---------------------------------------------------------------- drag and drop

  /** where a library item or file would land */
  private place(e: DragEvent, p: PointerInfo, length: number): Place {
    const s = state();
    let t = Math.max(0, xTime(this.view, p.x));
    if (s.snapping !== (e.metaKey || e.ctrlKey)) {
      const hit = snap([t, t + length], snapPoints(s.project!, { playhead: s.playhead }), 8 / this.view.zoom);
      if (hit) {
        t += hit.delta;
        this.feedback.snapLine = hit.line;
      }
    }
    const y = contentY(this.view, p.y);
    const row = rowAt(this.layout(), y);
    const main = this.layout().rows.find((r) => r.type === 'main')!;
    return { time: snapFrame(s.project!, Math.max(0, t)), row, above: y < main.y - ROW_GAP / 2 };
  }

  private dragOver(e: DragEvent) {
    const s = state();
    if (!e.dataTransfer || !s.project) return;
    const kind = dragKind(e.dataTransfer);
    if (!kind) return;
    e.preventDefault();
    e.stopPropagation();
    this.dropping = true;
    closeMenu();
    const p = this.info(e);
    this.pointer = p;

    // near the edges the view scrolls (dragover keeps firing while the pointer rests)
    const sc = this.el.scroller;
    if (p.x > this.view.width - EDGE) {
      this.sizeContent();
      sc.scrollLeft += 14;
    } else if (p.x < EDGE) sc.scrollLeft -= 14;
    if (p.y > this.view.height - 20) sc.scrollTop += 8;
    else if (p.y < RULER_H + 16) sc.scrollTop -= 8;
    this.view.scrollX = sc.scrollLeft;
    this.view.scrollY = sc.scrollTop;

    const f = noFeedback();
    f.dragging = true;
    this.feedback = f;
    e.dataTransfer.dropEffect = 'copy';
    const payload = dragPayload(kind);
    if (kind === 'transition') {
      f.dragging = false;
      f.dropCut = this.nearestCut(p.x);
      if (!f.dropCut) {
        e.dataTransfer.dropEffect = 'none';
        f.tooltip = { x: p.x, y: p.y, lines: ['Needs two clips next to each other'] };
      }
    } else if (e.altKey && kind === 'media' && this.replaceTarget(p)) {
      const target = this.replaceTarget(p)!;
      this.hover = { id: target };
      f.tooltip = { x: p.x, y: p.y, lines: ['Replace this clip'] };
    } else {
      this.hover = {};
      const media = payload?.kind === 'media' ? (s.media[payload.id] as MediaItem | undefined) : undefined;
      const length = kind === 'media' ? (media?.duration ?? 4) : kind === 'files' ? 4 : 3;
      const place = this.place(e, p, length);
      const result = previewDrop(s.project, payload, kind, place, this.layout().rows, s.magnetic);
      f.ghosts = result.ghost ? [result.ghost] : [];
      f.insertion = result.insertion;
      f.dropRow = result.row;
      f.over = !!result.over && !!place.above;
      if (result.insertion !== null) f.snapLine = null;
      if (result.note) {
        e.dataTransfer.dropEffect = 'none';
        f.tooltip = { x: p.x, y: p.y, lines: [result.note] };
      } else if (result.ghost) f.tooltip = { x: p.x, y: p.y, lines: [timecode(result.ghost.start, s.project.fps), ...(result.over ? ['Over the video'] : [])] };
    }
    this.refresh();
  }

  private replaceTarget(p: PointerInfo): string | null {
    const hit = this.hit(p.x, p.y);
    return hit.type === 'item' && (hit.box.kind === 'clip' || hit.box.kind === 'overlay' || hit.box.kind === 'audio') ? hit.box.id : null;
  }

  /** the main-track cut closest to the pointer that can take a transition */
  private nearestCut(x: number): string | null {
    const p = state().project!;
    const row = this.layout().rows.find((r) => r.type === 'main')!;
    let best: string | null = null, distance = 120;
    for (const c of p.clips) {
      if (!maxTransition(p, c.id) || isLockedKey(p, 'main')) continue;
      const d = Math.abs(transitionButton(this.view, c.start, row).x + 9 - x);
      if (d < distance) {
        best = c.id;
        distance = d;
      }
    }
    return best;
  }

  private dragLeave() {
    if (!this.dropping) return;
    this.dropping = false;
    this.hover = {};
    this.settle();
  }

  private drop(e: DragEvent) {
    const s = state();
    if (!e.dataTransfer || !s.project) return;
    const kind = dragKind(e.dataTransfer);
    if (!kind) return;
    e.preventDefault();
    e.stopPropagation();
    const p = this.info(e);
    // read at once: the browser empties the drop after this event
    const files = kind === 'files' ? filesFromDrop(e.dataTransfer) : null;
    const payload = dragPayload(kind, e.dataTransfer);
    const media = payload?.kind === 'media' ? s.media[payload.id] : undefined;
    const length = kind === 'media' ? (media?.duration ?? 4) : 3;
    const place = this.place(e, p, length);
    const cut = kind === 'transition' ? this.nearestCut(p.x) : null;
    const replace = e.altKey && kind === 'media' ? this.replaceTarget(p) : null;
    this.dragLeave();
    this.needFit &&= this.duration() === 0;
    if (files) void files.then((list) => importAt(list, place));
    else if (payload?.kind === 'transition') {
      if (cut) dropTransition(cut, payload.type);
    } else if (payload) {
      const id = dropPayload(payload, place, replace ?? undefined);
      // keep what was just dropped in view
      if (id) requestAnimationFrame(() => {
        const box = this.layout().byId.get(id);
        if (box) this.reveal(box.start);
      });
    }
  }
}

function interpolate(list: { t: number; v: number }[], t: number): number {
  const sorted = [...list].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return sorted[0].v;
  for (let i = 1; i < sorted.length; i++) {
    if (t <= sorted[i].t) {
      const a = sorted[i - 1], b = sorted[i];
      return a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t);
    }
  }
  return sorted[sorted.length - 1].v;
}

/** new caption text: word timings are kept when the word count matches, else spread by length */
export function setCaptionText(c: Caption, value: string) {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text === c.text) return;
  c.text = text;
  if (!c.words) return;
  const words = text.split(' ').filter(Boolean);
  if (words.length === c.words.length) {
    c.words = c.words.map((w, i) => ({ ...w, text: words[i] }));
    return;
  }
  const total = words.reduce((s, w) => s + w.length + 1, 0);
  let at = c.start;
  c.words = words.map((w) => {
    const next = at + ((c.end - c.start) * (w.length + 1)) / total;
    const word = { text: w, start: Math.round(at * 1e3) / 1e3, end: Math.round(next * 1e3) / 1e3 };
    at = next;
    return word;
  });
}

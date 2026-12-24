// The timeline: tracks, clips and every direct way to edit them.

import {
  Blend,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Lock,
  LockOpen,
  Magnet,
  Minus,
  Plus,
  Scissors,
  ScissorsLineDashed,
  Snowflake,
  Trash2,
  Volume2,
  VolumeX,
  Headphones,
  ArrowLeftToLine,
  ArrowRightToLine,
  ScanLine,
} from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { transitionWindows } from '../../../../shared/evaluate.ts';
import {
  type AudioClip,
  type Clip,
  type Project,
  type TrackState,
  audioTrackKey,
  clamp,
  durationOf,
  endOf,
  frameCount,
  overlayTrackKey,
  projectDuration,
} from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { TITLE_PRESETS } from '../../../../shared/presets.ts';
import { addMedia, addShape, addTitle, applyTransition, importFiles } from '../../actions.ts';
import { command, copy, cut, duplicate, hint, keyLabel, paste } from '../../commands.ts';
import { clock, timecode } from '../../format.ts';
import { addLibrarySound } from '../../library.ts';
import { editOptions, isSelected, useEditor } from '../../state/editor.ts';
import { useTransport } from '../../state/transport.ts';
import { type MenuItem, useUi } from '../../state/ui.ts';
import { onAssets } from './assets.ts';
import { drawLane } from './draw.ts';

const HEAD = 116;
const RULER = 26;

interface Row {
  key: string;
  trackKey: string;
  kind: 'caption' | 'shape' | 'title' | 'overlay' | 'main' | 'audio';
  refKind: ops.ItemKind;
  label: string;
  track: number;
  height: number;
  items: ops.Item[];
}

function rowsFor(p: Project, spare: boolean): Row[] {
  const rows: Row[] = [];
  if (p.captions?.items.length) {
    rows.push({ key: 'captions', trackKey: 'captions', kind: 'caption', refKind: 'caption', label: 'Captions', track: 0, height: 26, items: p.captions.items });
  }
  const lanes = (kind: 'shape' | 'title', items: (ops.Item & { id: string; end: number })[], label: string) => {
    const packed = ops.packLanes(items);
    const count = items.length ? Math.max(...packed.values()) + 1 : 0;
    for (let lane = count - 1; lane >= 0; lane--) {
      rows.push({ key: `${kind}${lane}`, trackKey: `${kind}s`, kind, refKind: kind, label: lane === 0 ? label : '', track: lane, height: 26, items: items.filter((i) => packed.get(i.id) === lane) });
    }
  };
  lanes('shape', (p.shapes ?? []) as never, 'Elements');
  lanes('title', p.titles as never, 'Titles');
  const overlays = p.overlays ?? [];
  const top = overlays.reduce((m, c) => Math.max(m, c.track), 0) + (spare ? 1 : 0);
  for (let n = top; n >= 1; n--) {
    rows.push({ key: `overlay${n}`, trackKey: overlayTrackKey(n), kind: 'overlay', refKind: 'overlay', label: `Overlay ${n}`, track: n, height: 46, items: overlays.filter((c) => c.track === n) });
  }
  rows.push({ key: 'main', trackKey: 'main', kind: 'main', refKind: 'clip', label: 'Video', track: 0, height: 74, items: p.clips });
  const used = p.audio.reduce((m, c) => Math.max(m, c.track ?? 1), 0);
  const bottom = Math.max(1, used + (spare && used ? 1 : 0));
  for (let n = 1; n <= bottom; n++) {
    rows.push({ key: `audio${n}`, trackKey: audioTrackKey(n), kind: 'audio', refKind: 'audio', label: `Audio ${n}`, track: n, height: 44, items: p.audio.filter((c) => (c.track ?? 1) === n) });
  }
  return rows;
}

function setTrack(key: string, patch: Partial<TrackState>): void {
  useEditor.getState().edit('Change track', (p) => {
    const tracks = (p.tracks ??= {});
    const next = { ...tracks[key], ...patch };
    for (const k of Object.keys(next) as (keyof TrackState)[]) if (next[k] === false) delete next[k];
    if (Object.keys(next).length) tracks[key] = next;
    else delete tracks[key];
  });
}

function Head({ row }: { row: Row }) {
  const state = useEditor((s) => s.project!.tracks?.[row.trackKey]);
  const toggle = (k: 'muted' | 'hidden' | 'locked' | 'solo') => () => setTrack(row.trackKey, { [k]: !state?.[k] });
  const sound = row.kind === 'main' || row.kind === 'overlay' || row.kind === 'audio';
  return (
    <div className={`head ${row.kind}`}>
      <span>{row.label}</span>
      <div>
        {sound && (
          <button className={state?.muted ? 'on' : ''} onClick={toggle('muted')} title={state?.muted ? 'Unmute track' : 'Mute track'} aria-label="Mute track">
            {state?.muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
          </button>
        )}
        {row.kind === 'audio' && (
          <button className={state?.solo ? 'on' : ''} onClick={toggle('solo')} title="Solo: hear only this" aria-label="Solo track">
            <Headphones size={12} />
          </button>
        )}
        {(row.kind === 'overlay' || row.kind === 'caption' || row.kind === 'title' || row.kind === 'shape') && row.label && (
          <button className={state?.hidden ? 'on' : ''} onClick={toggle('hidden')} title={state?.hidden ? 'Show in the video' : 'Hide from the video'} aria-label="Hide track">
            {state?.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
          </button>
        )}
        {row.label && (
          <button className={state?.locked ? 'on' : ''} onClick={toggle('locked')} title={state?.locked ? 'Unlock track' : 'Lock track against changes'} aria-label="Lock track">
            {state?.locked ? <Lock size={12} /> : <LockOpen size={12} />}
          </button>
        )}
      </div>
    </div>
  );
}

function itemLabel(kind: ops.ItemKind, item: ops.Item): string {
  if (kind === 'title') return (item as { text: string }).text.replace(/\n/g, ' ');
  if (kind === 'caption') return (item as { text: string }).text;
  if (kind === 'shape') return ({ rect: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow', line: 'Line', blur: 'Blur area', pixelate: 'Pixelate area', spotlight: 'Spotlight', progress: 'Progress bar' } as const)[(item as { type: 'rect' }).type];
  const media = useEditor.getState().mediaMap.get((item as Clip).mediaId);
  return (media as { name?: string } | undefined)?.name ?? 'Missing media';
}

interface ItemProps {
  item: ops.Item;
  kind: ops.ItemKind;
  zoom: number;
  height: number;
  selected: boolean;
  locked: boolean;
}

const ItemView = memo(function ItemView({ item, kind, zoom, height, selected, locked }: ItemProps) {
  const left = item.start * zoom;
  const width = Math.max(2, (ops.finishOf(item) - item.start) * zoom);
  const media = !ops.isTimed(kind);
  const clip = item as Clip;
  const badges: string[] = [];
  if (media) {
    if (clip.speed && clip.speed !== 1) badges.push(`${+clip.speed.toFixed(2)}×`);
    if (clip.reversed) badges.push('reversed');
    if (clip.muted) badges.push('muted');
    if (clip.look) badges.push('look');
    if (clip.effect) badges.push(clip.effect.type);
    if ((item as AudioClip).duck) badges.push('ducks');
  }
  const fadeIn = media ? clip.fadeIn * zoom : 0;
  const fadeOut = media ? clip.fadeOut * zoom : 0;
  const keys = media || kind === 'title' ? Object.values((item as Clip).keyframes ?? {}).flatMap((k) => k!.map((f) => f.t)) : [];
  const volumeY = media ? (kind === 'clip' ? height - 4 - 20 * clamp(clip.volume, 0, 2) * 0.5 : height - 4 - (height - 20) * clamp(clip.volume, 0, 2) * 0.5) : 0;
  return (
    <div
      className={`item ${kind}${selected ? ' selected' : ''}${locked ? ' locked' : ''}${width < 30 ? ' tiny' : ''}`}
      style={{ left, width }}
      data-item={item.id}
      data-kind={kind}
    >
      <span className="item-label">
        {itemLabel(kind, item)}
        {badges.map((b) => (
          <em key={b}>{b}</em>
        ))}
      </span>
      {media && (fadeIn > 0 || fadeOut > 0) && (
        <svg className="fades" width={width} height={height} preserveAspectRatio="none">
          {fadeIn > 0 && <path d={`M0 ${height} Q ${fadeIn * 0.3} 0 ${fadeIn} 0 L 0 0 Z`} />}
          {fadeOut > 0 && <path d={`M${width} ${height} Q ${width - fadeOut * 0.3} 0 ${width - fadeOut} 0 L ${width} 0 Z`} />}
        </svg>
      )}
      {keys.map((t, i) => (
        <b key={i} className="key" style={{ left: t * zoom }} />
      ))}
      {!locked && (
        <>
          <i className="trim left" data-part="start" />
          <i className="trim right" data-part="end" />
          {media && width > 40 && (
            <>
              <i className="fade-handle" data-part="fadeIn" style={{ left: Math.max(0, fadeIn - 5) }} title="Fade in" />
              <i className="fade-handle" data-part="fadeOut" style={{ left: Math.min(width - 10, width - fadeOut - 5) }} title="Fade out" />
              <i className="volume-line" data-part="volume" style={{ top: volumeY }} title={`Volume ${Math.round(clip.volume * 100)}%`} />
            </>
          )}
        </>
      )}
    </div>
  );
});

function LaneCanvas({ row, zoom, from, width, assets }: { row: Row; zoom: number; from: number; width: number; assets: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const media = useEditor((s) => s.mediaMap);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0) return;
    const ratio = window.devicePixelRatio || 1;
    const w = Math.ceil(width * ratio);
    const h = Math.ceil(row.height * ratio);
    if (canvas.width !== w || canvas.height !== h) (canvas.width = w), (canvas.height = h);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawLane(ctx, { zoom, from, width, height: row.height }, row.kind as 'main', row.items as Clip[], media);
  }, [row.items, row.height, row.kind, zoom, from, width, media, assets]);
  return <canvas ref={ref} className="lane-canvas" style={{ left: from, width, height: row.height }} />;
}

function Ruler({ zoom, from, width, fps }: { zoom: number; from: number; width: number; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = RULER * ratio;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];
    const major = steps.find((s) => s * zoom >= 74) ?? 1800;
    const minor = major / 5 >= 1 / fps ? major / 5 : major;
    for (let i = Math.floor(from / zoom / minor); i * minor * zoom < from + width; i++) {
      const t = i * minor;
      const x = Math.round(t * zoom - from) + 0.5;
      const big = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      ctx.fillStyle = big ? '#5d6068' : '#35373d';
      ctx.fillRect(x, big ? 14 : 20, 1, big ? 12 : 6);
      if (big) {
        ctx.fillStyle = '#8b8e96';
        ctx.fillText(major < 1 ? timecode(t, fps) : clock(t), x + 4, 9);
      }
    }
  }, [zoom, from, width, fps]);
  return <canvas ref={ref} style={{ position: 'absolute', left: from, width, height: RULER }} />;
}

function Toolbar() {
  const magnetic = useEditor((s) => s.view.magnetic);
  const snapping = useEditor((s) => s.view.snapping);
  const zoom = useEditor((s) => s.view.zoom);
  const selected = useEditor((s) => s.selection.length);
  const tool = (id: string, icon: React.ReactNode, on?: boolean, disabled?: boolean, label?: string) => (
    <button className={on ? 'tool on' : 'tool'} onClick={command(id).run} title={hint(id)} aria-label={command(id).label} aria-pressed={on} disabled={disabled}>
      {icon}
      {label && <span>{label}</span>}
    </button>
  );
  return (
    <div className="tl-toolbar">
      <div>
        {tool('split', <Scissors size={15} />, undefined, false, 'Split')}
        {tool('trimStart', <ArrowLeftToLine size={15} />)}
        {tool('trimEnd', <ArrowRightToLine size={15} />)}
        {tool('delete', <Trash2 size={15} />, undefined, !selected)}
        {tool('duplicate', <Copy size={15} />)}
        {tool('freeze', <Snowflake size={15} />)}
        {tool('marker', <Flag size={15} />)}
        <button className="tool" title="Cut out quiet parts of the selected clip" aria-label="Remove silences" onClick={() => useUi.getState().open('silence')}>
          <ScissorsLineDashed size={15} />
          <span>Silences</span>
        </button>
      </div>
      <div>
        {tool('magnet', <Magnet size={15} />, magnetic, false, 'Magnet')}
        {tool('snap', <ScanLine size={15} />, snapping, false, 'Snap')}
        <span className="divider" />
        <button className="tool" onClick={command('zoomOut').run} title={hint('zoomOut')} aria-label="Zoom out">
          <Minus size={14} />
        </button>
        <input
          type="range"
          aria-label="Timeline zoom"
          min={Math.log(2)}
          max={Math.log(600)}
          step={0.01}
          value={Math.log(zoom)}
          onChange={(e) => useEditor.getState().setView({ zoom: Math.exp(Number(e.target.value)) })}
        />
        <button className="tool" onClick={command('zoomIn').run} title={hint('zoomIn')} aria-label="Zoom in">
          <Plus size={14} />
        </button>
        <button className="tool" onClick={command('zoomFit').run} title={hint('zoomFit')}>
          Fit
        </button>
      </div>
    </div>
  );
}

function itemMenu(ref: ops.Ref): MenuItem[] {
  const state = useEditor.getState();
  const item = ops.findItem(state.project!, ref);
  const media = item && 'mediaId' in item ? state.media.find((m) => m.id === item.mediaId) : undefined;
  const visual = ref.kind === 'clip' || ref.kind === 'overlay';
  const items: MenuItem[] = [
    { label: 'Split at playhead', hint: keyLabel('s'), run: command('split').run },
    { label: 'Duplicate', hint: keyLabel('mod+d'), run: duplicate },
    { label: 'Copy', hint: keyLabel('mod+c'), run: copy },
    { label: 'Cut', hint: keyLabel('mod+x'), run: cut },
    { label: 'Paste at playhead', hint: keyLabel('mod+v'), run: paste },
    { label: 'Delete', hint: keyLabel('backspace'), run: command('delete').run, danger: true },
    { label: 'Delete and leave gap', hint: keyLabel('shift+backspace'), run: command('lift').run },
  ];
  if (!ops.isTimed(ref.kind)) {
    const clip = item as Clip;
    items.push({ label: '', separator: true });
    if (visual && media?.hasAudio) items.push({ label: 'Detach sound', run: () => state.edit('Detach sound', (d) => void ops.detachAudio(d, ref)), disabled: clip.muted });
    items.push({ label: 'Mute', checked: !!clip.muted, run: command('mute').run });
    if (media?.type !== 'image') {
      items.push({ label: 'Reverse', checked: !!clip.reversed, run: () => state.edit('Reverse', (d) => void (((ops.findItem(d, ref) as Clip).reversed = !clip.reversed))) });
      items.push({ label: 'Remove silences…', run: () => useUi.getState().open('silence'), disabled: !media?.hasAudio });
    }
    if (ref.kind === 'clip') {
      items.push({ label: 'Cross dissolve before', run: () => applyTransition('dissolve', ref.id) });
      items.push({ label: 'Move to overlay track', run: () => state.edit('Move to overlay', (d) => void ops.liftToOverlay(d, ref.id, clip.start, 1, editOptions())) });
    }
    if (ref.kind === 'overlay') items.push({ label: 'Move to main track', run: () => state.edit('Move to main track', (d) => void ops.dropToMain(d, ref.id, clip.start, editOptions())) });
  }
  return items;
}

type DragKind = 'move' | 'start' | 'end' | 'fadeIn' | 'fadeOut' | 'volume' | 'slip' | 'transition';

export function Timeline() {
  const project = useEditor((s) => s.project!);
  const zoom = useEditor((s) => s.view.zoom);
  const selection = useEditor((s) => s.selection);
  const gesture = useEditor((s) => s.gesture);
  const scroller = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, width: 800 });
  const [assets, setAssets] = useState(0);
  const [snapAt, setSnapAt] = useState<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  const rows = rowsFor(project, !!gesture);
  const duration = projectDuration(project);
  const laneWidth = Math.max(view.width - HEAD, duration * zoom + Math.max(240, (view.width - HEAD) * 0.5));

  useEffect(() => onAssets(() => setAssets((n) => n + 1)), []);

  useEffect(() => {
    const el = scroller.current!;
    let raf = 0;
    const read = () => {
      raf = 0;
      setView({ left: el.scrollLeft, width: el.clientWidth });
    };
    const later = () => (raf ||= requestAnimationFrame(read));
    const observer = new ResizeObserver(later);
    observer.observe(el);
    el.addEventListener('scroll', later, { passive: true });
    read();
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', later);
      cancelAnimationFrame(raf);
    };
  }, []);

  // The playhead moves without re-rendering the timeline, and drags the view along while playing.
  useLayoutEffect(() => {
    const place = () => {
      const el = scroller.current;
      const line = playhead.current;
      if (!el || !line) return;
      const { time, playing } = useTransport.getState();
      const x = time * useEditor.getState().view.zoom;
      line.style.transform = `translateX(${x}px)`;
      const visible = el.clientWidth - HEAD;
      if (playing && (x > el.scrollLeft + visible - 30 || x < el.scrollLeft)) el.scrollLeft = Math.max(0, x - 40);
      else if (!playing && !useTransport.getState().scrubbing && (x > el.scrollLeft + visible || x < el.scrollLeft)) el.scrollLeft = Math.max(0, x - visible / 2);
    };
    place();
    return useTransport.subscribe(place);
  }, [zoom]);

  const fit = useCallback(() => {
    const p = useEditor.getState().project!;
    const width = (scroller.current?.clientWidth ?? 800) - HEAD - 40;
    const d = projectDuration(p) || 30;
    useEditor.getState().setView({ zoom: clamp(width / d, 2, 600) });
    if (scroller.current) scroller.current.scrollLeft = 0;
  }, []);
  useEffect(() => useUi.setState({ fitTimeline: fit }), [fit]);

  // Zoom around the pointer with pinch or Ctrl/⌘ + scroll.
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const z = useEditor.getState().view.zoom;
      const x = e.clientX - el.getBoundingClientRect().left - HEAD;
      const t = (el.scrollLeft + x) / z;
      const next = clamp(z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.006)), 2, 600);
      useEditor.getState().setView({ zoom: next });
      requestAnimationFrame(() => (el.scrollLeft = t * next - x));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  /** Timeline time under a pointer. */
  const timeAt = (clientX: number) => {
    const el = scroller.current!;
    return Math.max(0, (clientX - el.getBoundingClientRect().left - HEAD + el.scrollLeft) / useEditor.getState().view.zoom);
  };
  const rowAt = (clientY: number): { kind: Row['kind']; track: number } | null => {
    for (const el of scroller.current!.querySelectorAll<HTMLElement>('[data-row]')) {
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY < r.bottom) return { kind: el.dataset.row as Row['kind'], track: Number(el.dataset.track) };
    }
    return null;
  };

  const snapTime = (t: number, ignore: Set<string>, extra: number[] = []) => {
    const s = useEditor.getState();
    if (!s.view.snapping) return { t, at: null as number | null };
    const points = [...ops.editPoints(s.gesture?.base ?? s.project!, ignore), ...extra];
    const hit = ops.snapDelta(points, [t], 0, 8 / s.view.zoom);
    return { t: t + hit.delta, at: hit.at };
  };

  /** Follow the pointer until it is released; scrolls when it nears an edge. */
  const track = (e: React.PointerEvent | PointerEvent, move: (e: PointerEvent) => void, done: (e: PointerEvent | null, moved: boolean) => void, threshold = 3) => {
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    let last: PointerEvent | null = null;
    const el = scroller.current!;
    const auto = setInterval(() => {
      if (!last || !moved) return;
      const r = el.getBoundingClientRect();
      const speed = last.clientX > r.right - 30 ? 14 : last.clientX < r.left + HEAD + 20 && el.scrollLeft > 0 ? -14 : 0;
      if (speed) {
        el.scrollLeft += speed;
        move(last);
      }
    }, 30);
    const onMove = (ev: PointerEvent) => {
      last = ev;
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < threshold) return;
      moved = true;
      move(ev);
    };
    const finish = (ev: PointerEvent | null) => {
      clearInterval(auto);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', escape, true);
      setSnapAt(null);
      setTip(null);
      done(ev, moved);
    };
    const escape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      useEditor.getState().gestureCancel();
      finish(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', escape, true);
  };

  const scrub = (e: React.PointerEvent) => {
    const t = useTransport.getState();
    t.pause();
    t.setScrubbing(true);
    const go = (x: number) => {
      const s = snapTime(timeAt(x), new Set());
      useTransport.getState().seek(s.t);
    };
    go(e.clientX);
    track(e, (ev) => go(ev.clientX), () => useTransport.getState().setScrubbing(false), 0);
  };

  const dragItem = (e: React.PointerEvent, ref: ops.Ref, part: DragKind) => {
    const state = useEditor.getState();
    const base = state.project!;
    const item = ops.findItem(base, ref)!;
    const start = item.start;
    const end = ops.finishOf(item);
    const media = state.mediaMap;
    const origin = { x: e.clientX, y: e.clientY };
    const playheadBefore = useTransport.getState().time;
    const originTime = timeAt(origin.x);
    const delta = (ev: PointerEvent) => timeAt(ev.clientX) - originTime;

    const label = { move: 'Move', start: 'Trim', end: 'Trim', fadeIn: 'Fade', fadeOut: 'Fade', volume: 'Volume', slip: 'Slip', transition: 'Transition length' }[part];
    let started = false;
    const begin = () => {
      if (!started) useEditor.getState().gestureStart(label);
      started = true;
    };
    const update = (recipe: (d: Project) => void) => {
      begin();
      useEditor.getState().gestureUpdate(recipe);
    };

    const move = (ev: PointerEvent) => {
      const zoomNow = useEditor.getState().view.zoom;
      const fps = base.fps;
      if (part === 'start' || part === 'end') {
        const edge = part === 'start' ? start : end;
        const snapped = snapTime(edge + delta(ev), new Set([ref.id]), [playheadBefore]);
        const t = ops.snapFrame(snapped.t, fps);
        setSnapAt(snapped.at);
        update((d) => ops.trimItem(d, ref, part, t, media, editOptions()));
        // Show the frame at the edge being dragged.
        const after = ops.findItem(useEditor.getState().project!, ref);
        if (after) {
          useTransport.getState().seek(part === 'start' ? after.start : ops.finishOf(after) - 1 / fps);
          const length = ops.finishOf(after) - after.start;
          setTip({ x: ev.clientX, y: ev.clientY, text: `${timecode(length, fps)}` });
        }
      } else if (part === 'fadeIn' || part === 'fadeOut') {
        const length = end - start;
        const value = ops.snapFrame(clamp(part === 'fadeIn' ? timeAt(ev.clientX) - start : end - timeAt(ev.clientX), 0, length), fps);
        update((d) => void ((ops.findItem(d, ref) as Clip)[part] = ops.tidy(value)));
        setTip({ x: ev.clientX, y: ev.clientY, text: `Fade ${value.toFixed(2)} s` });
      } else if (part === 'volume') {
        const height = ref.kind === 'clip' ? 20 : 26;
        let v = clamp((item as Clip).volume - ((ev.clientY - origin.y) / height) * 2 * 0.6, 0, 2);
        if (Math.abs(v - 1) < 0.04) v = 1;
        const volume = Math.round(v * 100) / 100;
        update((d) => void ((ops.findItem(d, ref) as Clip).volume = volume));
        setTip({ x: ev.clientX, y: ev.clientY, text: volume ? `${Math.round(volume * 100)}%  ${(20 * Math.log10(volume)).toFixed(1)} dB` : 'Silent' });
      } else if (part === 'slip') {
        const by = ops.snapFrame(-delta(ev), fps);
        update((d) => ops.slipItem(d, ref, by, media));
        const c = ops.findItem(useEditor.getState().project!, ref) as Clip;
        setTip({ x: ev.clientX, y: ev.clientY, text: `Source ${timecode(c.in, fps)} – ${timecode(c.out, fps)}` });
      } else if (part === 'transition') {
        const c = item as Clip;
        const value = clamp(ops.snapFrame(c.transition!.duration + (delta(ev) * 2 * (ev.clientX < origin.x ? 1 : 1)), fps), 2 / fps, durationOf(c));
        update((d) => void (((ops.findItem(d, ref) as Clip).transition!.duration = value)));
        setTip({ x: ev.clientX, y: ev.clientY, text: `${value.toFixed(2)} s` });
      } else {
        // Move: the whole selection if the dragged item is part of it.
        const chosen = useEditor.getState().selection;
        const refs = chosen.some((r) => r.id === ref.id) ? chosen : [ref];
        const ids = new Set(refs.map((r) => r.id));
        const points = useEditor.getState().view.snapping ? [...ops.editPoints(base, ids), playheadBefore] : [];
        const snapped = ops.snapDelta(points, [start, end], delta(ev), 8 / zoomNow);
        const by = ops.snapFrame(start + snapped.delta, fps) - start;
        setSnapAt(snapped.at);
        const over = rowAt(ev.clientY);
        update((d) => {
          if (ref.kind === 'clip' && over?.kind === 'overlay' && refs.length === 1) {
            ops.liftToOverlay(d, ref.id, start + by, over.track, editOptions());
          } else if (ref.kind === 'overlay' && over?.kind === 'main' && refs.length === 1) {
            ops.dropToMain(d, ref.id, timeAt(ev.clientX), editOptions());
          } else {
            const clips = refs.filter((r) => r.kind === 'clip').map((r) => r.id);
            if (clips.length) ops.moveClips(d, clips, by, editOptions());
            const others = refs.filter((r) => r.kind !== 'clip');
            // Attached items already moved with their clips.
            if (others.length && !clips.length) {
              const own = ops.findItem(base, ref)!;
              const trackNow = 'track' in own ? (own.track ?? 1) : 1;
              const lane = over && over.kind === (ref.kind === 'overlay' ? 'overlay' : 'audio') && (ref.kind === 'overlay' || ref.kind === 'audio') ? over.track - trackNow : 0;
              ops.moveItems(d, others, by, lane);
            }
          }
        });
        // The item may have changed kind on the way.
        const now = useEditor.getState().project!;
        if (ref.kind === 'clip' && now.overlays?.some((c) => c.id === ref.id)) useEditor.setState({ selection: [{ kind: 'overlay', id: ref.id }] });
        else if (ref.kind === 'overlay' && now.clips.some((c) => c.id === ref.id)) useEditor.setState({ selection: [{ kind: 'clip', id: ref.id }] });
        else if (refs.length === 1) useEditor.setState({ selection: [ref] });
      }
    };

    track(e, move, (_ev, moved) => {
      if (started) useEditor.getState().gestureEnd();
      if (part === 'start' || part === 'end') useTransport.getState().seek(playheadBefore);
      if (!moved && part === 'move' && !e.shiftKey && !e.metaKey && !e.ctrlKey) useEditor.getState().select([ref]);
    });
  };

  const boxSelect = (e: React.PointerEvent) => {
    const content = scroller.current!.firstElementChild as HTMLElement;
    const local = (x: number, y: number) => {
      const r = content.getBoundingClientRect();
      return { x: x - r.left, y: y - r.top };
    };
    const a = local(e.clientX, e.clientY);
    const keep = e.shiftKey || e.metaKey ? useEditor.getState().selection : [];
    const x = e.clientX;
    track(
      e,
      (ev) => {
        const b = local(ev.clientX, ev.clientY);
        const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
        setMarquee(box);
        const c = content.getBoundingClientRect();
        const hits: ops.Ref[] = [];
        for (const el of content.querySelectorAll<HTMLElement>('[data-item]')) {
          const r = el.getBoundingClientRect();
          const l = r.left - c.left;
          const t = r.top - c.top;
          if (l < box.x + box.w && l + r.width > box.x && t < box.y + box.h && t + r.height > box.y && !el.classList.contains('locked')) {
            hits.push({ kind: el.dataset.kind as ops.ItemKind, id: el.dataset.item! });
          }
        }
        useEditor.getState().select([...keep, ...hits.filter((h) => !keep.some((k) => k.id === h.id))]);
      },
      (_ev, moved) => {
        setMarquee(null);
        if (!moved) {
          useEditor.getState().select(keep);
          useTransport.getState().pause();
          useTransport.getState().seek(timeAt(x));
        }
      },
    );
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.head, button')) return;
    (document.activeElement as HTMLElement | null)?.blur();
    if (target.closest('.ruler')) return scrub(e);
    const el = target.closest<HTMLElement>('[data-item]');
    if (!el) return boxSelect(e);
    const ref: ops.Ref = { kind: el.dataset.kind as ops.ItemKind, id: el.dataset.item! };
    if (el.classList.contains('locked')) return;
    let part = (target.dataset.part as DragKind | undefined) ?? 'move';
    if (el.classList.contains('transition')) part = target.dataset.part ? 'transition' : 'move';
    if (e.altKey && part === 'move' && !ops.isTimed(ref.kind)) part = 'slip';
    const state = useEditor.getState();
    useTransport.getState().pause();
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      state.toggleSelect(ref);
      return;
    }
    if (!isSelected(state.selection, ref.kind, ref.id)) state.select([ref]);
    dragItem(e, ref, part);
  };

  const context = (e: React.MouseEvent) => {
    e.preventDefault();
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-item]');
    const state = useEditor.getState();
    if (el) {
      const ref: ops.Ref = { kind: el.dataset.kind as ops.ItemKind, id: el.dataset.item! };
      if (!isSelected(state.selection, ref.kind, ref.id)) state.select([ref]);
      useUi.getState().showMenu(e.clientX, e.clientY, itemMenu(ref));
    } else {
      const t = timeAt(e.clientX);
      useUi.getState().showMenu(e.clientX, e.clientY, [
        { label: 'Paste here', run: () => (useTransport.getState().seek(t), paste()) },
        { label: 'Add title here', run: () => addTitle('plain', t) },
        { label: 'Add marker here', run: () => state.edit('Add marker', (d) => void ops.addMarker(d, ops.snapFrame(t, d.fps))) },
        { label: 'Zoom to fit', hint: keyLabel('shift+z'), run: fit },
      ]);
    }
  };

  const dragOver = (e: React.DragEvent) => {
    const types = e.dataTransfer.types;
    if (!types.includes('application/x-kerf') && !types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropAt(snapTime(timeAt(e.clientX), new Set(), [useTransport.getState().time]).t);
  };

  const drop = (e: React.DragEvent) => {
    setDropAt(null);
    const raw = e.dataTransfer.getData('application/x-kerf');
    const files = [...e.dataTransfer.files];
    if (!raw && !files.length) return;
    e.preventDefault();
    const fps = project.fps;
    const time = ops.snapFrame(snapTime(timeAt(e.clientX), new Set(), [useTransport.getState().time]).t, fps);
    const over = rowAt(e.clientY);
    const where = over?.kind === 'overlay' ? { kind: 'overlay' as const, track: over.track } : over?.kind === 'audio' ? { kind: 'audio' as const, track: over.track } : over?.kind === 'main' ? { kind: 'main' as const } : over ? { kind: 'overlay' as const, track: 1 } : undefined;
    if (files.length) return importFiles(files, { time, where });
    const data = JSON.parse(raw) as { type: string; id: string };
    if (data.type === 'media') addMedia(data.id, { time, where });
    else if (data.type === 'title') addTitle(TITLE_PRESETS.some((p) => p.id === data.id) ? data.id : 'plain', time);
    else if (data.type === 'shape') addShape(data.id as 'rect', time);
    else if (data.type === 'transition') {
      const near = ops.sortedClips(project).reduce<Clip | null>((best, c) => (!best || Math.abs(c.start - time) < Math.abs(best.start - time) ? c : best), null);
      if (near) applyTransition(data.id as 'dissolve', near.id);
    } else if (data.type === 'sound') void addLibrarySound(data.id, { time, track: where?.kind === 'audio' ? where.track : undefined });
  };

  const windows = transitionWindows(project.clips);
  const from = Math.max(0, view.left);
  const canvasWidth = view.width - HEAD;

  return (
    <div className="timeline">
      <Toolbar />
      <div className="tl-scroll" ref={scroller} onPointerDown={down} onContextMenu={context} onDragOver={dragOver} onDragLeave={() => setDropAt(null)} onDrop={drop} data-testid="timeline">
        <div className="tl-content" style={{ width: HEAD + laneWidth }}>
          <div className="tl-row ruler-row" style={{ height: RULER }}>
            <div className="head corner">{timecode(frameCount(project) / project.fps, project.fps)}</div>
            <div className="lane ruler" style={{ width: laneWidth }} onDoubleClick={(e) => useEditor.getState().edit('Add marker', (d) => void ops.addMarker(d, ops.snapFrame(timeAt(e.clientX), d.fps)))}>
              <Ruler zoom={zoom} from={from} width={canvasWidth} fps={project.fps} />
              {(project.markers ?? []).map((m) => (
                <button
                  key={m.id}
                  className="marker"
                  style={{ left: m.t * zoom, color: m.color }}
                  title={m.label || `Marker at ${timecode(m.t, project.fps)}`}
                  onClick={() => useTransport.getState().seek(m.t)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    useUi.getState().showMenu(e.clientX, e.clientY, [
                      {
                        label: 'Name marker…',
                        run: () => {
                          const label = prompt('Marker name (markers become chapters)', m.label);
                          if (label !== null) useEditor.getState().edit('Name marker', (d) => void (d.markers!.find((x) => x.id === m.id)!.label = label));
                        },
                      },
                      { label: 'Delete marker', danger: true, run: () => useEditor.getState().edit('Delete marker', (d) => void (d.markers = d.markers!.filter((x) => x.id !== m.id))) },
                    ]);
                  }}
                >
                  <Flag size={11} fill="currentColor" />
                </button>
              ))}
            </div>
          </div>
          {rows.map((row) => {
            const locked = !!project.tracks?.[row.trackKey]?.locked;
            const off = !!project.tracks?.[row.trackKey]?.hidden || (row.kind === 'audio' && !!project.tracks?.[row.trackKey]?.muted);
            const drawn = row.kind === 'main' || row.kind === 'overlay' || row.kind === 'audio';
            return (
              <div className={`tl-row ${row.kind}${off ? ' off' : ''}`} key={row.key} style={{ height: row.height }}>
                <Head row={row} />
                <div className="lane" style={{ width: laneWidth }} data-row={row.kind} data-track={row.track}>
                  {drawn && <LaneCanvas row={row} zoom={zoom} from={from} width={canvasWidth} assets={assets} />}
                  {row.items
                    .filter((i) => ops.finishOf(i) * zoom > from - 200 && i.start * zoom < from + canvasWidth + 200)
                    .map((i) => (
                      <ItemView key={i.id} item={i} kind={row.refKind} zoom={zoom} height={row.height} selected={isSelected(selection, row.refKind, i.id)} locked={locked} />
                    ))}
                  {row.kind === 'main' &&
                    windows.map((w) => (
                      <div
                        key={w.clip.id}
                        className={`transition${isSelected(selection, 'clip', w.clip.id) ? ' selected' : ''}`}
                        data-item={w.clip.id}
                        data-kind="clip"
                        style={{ left: w.from * zoom, width: Math.max(14, (w.to - w.from) * zoom) }}
                        title={`${w.clip.transition!.type}, ${w.clip.transition!.duration.toFixed(2)} s`}
                      >
                        <Blend size={13} />
                        <i className="grip" data-part="transition" />
                      </div>
                    ))}
                  {row.kind === 'main' && !project.clips.length && <div className="lane-hint">Drag footage here</div>}
                  {row.kind === 'audio' && row.track === 1 && !project.audio.length && <div className="lane-hint">Music, sound effects and voice-over</div>}
                </div>
              </div>
            );
          })}
          <div className="tl-space" />
          <div className="playhead" ref={playhead} style={{ left: HEAD }}>
            <i />
          </div>
          {snapAt !== null && <div className="snapline" style={{ left: HEAD + snapAt * zoom }} />}
          {dropAt !== null && <div className="snapline drop" style={{ left: HEAD + dropAt * zoom }} />}
          {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        </div>
      </div>
      {tip && (
        <div className="tip" style={{ left: tip.x + 12, top: tip.y - 30 }}>
          {tip.text}
        </div>
      )}
    </div>
  );
}


// The preview: the rendered picture, direct manipulation of titles and clips on
// it, inline text editing and the transport bar.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, ChevronFirst, ChevronLast, Grid2x2, Maximize, Pause, Play, Repeat, SlidersHorizontal, SquareDashed, StepBack, StepForward,
  Volume2, VolumeX,
} from 'lucide-react';
import type { Clip, ProjectData, Title } from '../../shared/model.ts';
import { composeFrame } from '../../shared/layers.ts';
import { placeClip, placementBox } from '../../shared/render.ts';
import { titleGeometry, type ItemBox } from '../../shared/text.ts';
import { findRef, setKeyframe } from '../../shared/ops.ts';
import { clamp, formatTimecode, keyframeValue } from '../../shared/time.ts';
import { editFrom, endDrag, get, select, set, setPrefs, toast, useStore } from '../store.ts';
import { setTitleText } from '../actions.ts';
import { saveNow } from '../sync.ts';
import { urls } from '../api.ts';
import { playback } from '../engine/preview.ts';
import { transport } from '../engine/transport.ts';
import { audioEngine } from '../engine/audio.ts';
import { IconButton, showMenu } from './controls.tsx';

const measure = document.createElement('canvas').getContext('2d')!;

interface Shown {
  id: string;
  kind: 'title' | 'clip';
  box: ItemBox;
  local: number;
}

/** Items visible in this frame, bottom to top, with their boxes in project pixels. */
function visibleItems(data: ProjectData, frame: number): Shown[] {
  const layers = composeFrame(data, frame);
  const media = get().media;
  const W = data.width;
  const H = data.height;
  const out: Shown[] = [];
  const main = !layers.main ? [] : layers.main.kind === 'single' ? [layers.main.layer] : [layers.main.progress < 0.5 ? layers.main.from : layers.main.to];
  for (const layer of [...main, ...layers.overlays]) {
    const m = media[layer.clip.mediaId];
    if (!m?.width || !m.height) continue;
    const p = placeClip(layer.clip, m.width, m.height, W, H, layer.local);
    out.push({ id: layer.clip.id, kind: 'clip', box: placementBox(p), local: Math.max(0, layer.local) });
  }
  for (const layer of layers.titles) {
    const g = titleGeometry(measure, layer.title, layer.local, layer.duration, W, H);
    out.push({ id: layer.title.id, kind: 'title', box: g.box, local: layer.local });
  }
  return out;
}

type Gesture = {
  type: 'move' | 'scale' | 'rotate';
  base: ProjectData;
  shown: Shown;
  startX: number;
  startY: number;
  x: number;
  y: number;
  scale: number;
  size: number;
  rotation: number;
  key: string;
  moved: boolean;
};

let gestureId = 0;

function Handles({ width, height, onGuides }: { width: number; height: number; onGuides: (g: { x?: number; y?: number }) => void }) {
  const data = useStore((s) => s.data)!;
  const selection = useStore((s) => s.selection);
  const editing = useStore((s) => s.editingTitle);
  const media = useStore((s) => s.media);
  const [frame, setFrame] = useState(transport.frame());
  const [hidden, setHidden] = useState(transport.playing);
  const gesture = useRef<Gesture | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const offTime = playback.onTime(() => !transport.playing && setFrame(transport.frame()));
    const offTransport = transport.subscribe(() => {
      setHidden(transport.playing);
      setFrame(transport.frame());
    });
    return () => {
      offTime();
      offTransport();
    };
  }, []);

  const items = useMemo(() => (hidden ? [] : visibleItems(data, frame)), [data, frame, hidden, media]);
  const W = data.width;
  const H = data.height;
  /** Project pixels per screen pixel. */
  const k = W / Math.max(1, width);

  const point = (e: React.PointerEvent) => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * W, y: ((e.clientY - rect.top) / rect.height) * H };
  };

  const begin = (e: React.PointerEvent, shown: Shown, type: Gesture['type']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey;
    if (additive) select([shown.id], 'toggle');
    else if (!get().selection.includes(shown.id)) select([shown.id]);
    const ref = findRef(data, shown.id);
    if (!ref || additive) return;
    if (data.tracks?.[ref.kind === 'clip' ? 'main' : ref.kind === 'overlay' ? `v${(ref.item as Clip).track ?? 1}` : `t${(ref.item as Title).track ?? 0}`]?.locked) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    const p = point(e);
    const item = ref.item;
    const kf = item.keyframes;
    let x: number, y: number, scale: number, size: number, rotation: number;
    if (shown.kind === 'title') {
      const t = item as Title;
      x = keyframeValue(kf?.x, shown.local, t.x);
      y = keyframeValue(kf?.y, shown.local, t.y);
      scale = keyframeValue(kf?.scale, shown.local, 1);
      size = t.shape ? 1 : t.size;
      rotation = keyframeValue(kf?.rotation, shown.local, t.rotation ?? 0);
    } else {
      const c = item as Clip;
      x = keyframeValue(kf?.x, shown.local, c.transform?.x ?? 0);
      y = keyframeValue(kf?.y, shown.local, c.transform?.y ?? 0);
      scale = keyframeValue(kf?.scale, shown.local, c.transform?.scale ?? 1);
      size = 1;
      rotation = keyframeValue(kf?.rotation, shown.local, c.transform?.rotation ?? 0);
    }
    gesture.current = { type, base: data, shown, startX: p.x, startY: p.y, x, y, scale, size, rotation, key: `drag-stage-${++gestureId}`, moved: false };
  };

  const move = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    const p = point(e);
    if (!g.moved && Math.hypot(p.x - g.startX, p.y - g.startY) < 3 * k) return;
    g.moved = true;
    const { shown, base } = g;
    const local = shown.local;
    const isTitle = shown.kind === 'title';
    const fps = base.fps;
    const values: Partial<Record<'x' | 'y' | 'scale' | 'rotation' | 'size', number>> = {};
    const guides: { x?: number; y?: number } = {};

    if (g.type === 'move') {
      let x = g.x + (p.x - g.startX) / W;
      let y = g.y + (p.y - g.startY) / H;
      const centre = isTitle ? 0.5 : 0;
      const tx = (8 * k) / W;
      const ty = (8 * k) / H;
      if (get().prefs.snapping && !e.metaKey) {
        if (Math.abs(x - centre) < tx) (x = centre), (guides.x = 0.5);
        if (Math.abs(y - centre) < ty) (y = centre), (guides.y = 0.5);
        // Edges of a clip against the edges of the frame.
        if (!isTitle && !shown.box.rotation) {
          const halfW = shown.box.w / 2 / W;
          const halfH = shown.box.h / 2 / H;
          for (const [edge, target] of [[x - halfW, -0.5], [x + halfW, 0.5]] as const) {
            if (Math.abs(edge - target) < tx) (x += target - edge), (guides.x = target + 0.5);
          }
          for (const [edge, target] of [[y - halfH, -0.5], [y + halfH, 0.5]] as const) {
            if (Math.abs(edge - target) < ty) (y += target - edge), (guides.y = target + 0.5);
          }
        }
      }
      values.x = Math.round(x * 10000) / 10000;
      values.y = Math.round(y * 10000) / 10000;
    } else if (g.type === 'scale') {
      const d0 = Math.hypot(g.startX - shown.box.cx, g.startY - shown.box.cy);
      const d1 = Math.hypot(p.x - shown.box.cx, p.y - shown.box.cy);
      const factor = d0 > 0 ? d1 / d0 : 1;
      const target = findRef(base, shown.id)!.item;
      if (isTitle && !(target as Title).shape && !target.keyframes?.scale) values.size = Math.round(clamp(g.size * factor, 0.01, 1) * 10000) / 10000;
      else {
        let scale = clamp(g.scale * factor, 0.02, 20);
        if (!isTitle && get().prefs.snapping && Math.abs(scale - 1) < 0.02) scale = 1;
        values.scale = Math.round(scale * 1000) / 1000;
      }
    } else {
      const a0 = Math.atan2(g.startY - shown.box.cy, g.startX - shown.box.cx);
      const a1 = Math.atan2(p.y - shown.box.cy, p.x - shown.box.cx);
      let rotation = g.rotation + ((a1 - a0) * 180) / Math.PI;
      rotation = ((((rotation + 180) % 360) + 360) % 360) - 180;
      if (e.shiftKey) rotation = Math.round(rotation / 15) * 15;
      else for (const snap of [-180, -90, 0, 90, 180]) if (Math.abs(rotation - snap) < 3) rotation = snap;
      values.rotation = Math.round(rotation * 10) / 10;
    }
    onGuides(guides);
    editFrom(base, g.type === 'move' ? 'Move' : g.type === 'scale' ? 'Resize' : 'Rotate', (draft) => {
      const ref = findRef(draft, shown.id);
      if (!ref) return;
      const item = ref.item as Clip & Title;
      if (shown.kind === 'title' && item.shape && values.scale !== undefined && !item.keyframes?.scale) {
        const f = values.scale / g.scale;
        const shape = findRef(base, shown.id)!.item as Title;
        item.shape.width = Math.round(clamp(shape.shape!.width * f, 0.01, 2) * 10000) / 10000;
        item.shape.height = Math.round(clamp(shape.shape!.height * f, 0.01, 2) * 10000) / 10000;
        return;
      }
      for (const [prop, value] of Object.entries(values) as [keyof typeof values, number][]) {
        if (prop === 'size') item.size = value;
        else if (item.keyframes?.[prop]) setKeyframe(item, prop, local, value, fps);
        else if (shown.kind === 'title') {
          if (prop === 'x' || prop === 'y') item[prop] = value;
          else if (prop === 'rotation') item.rotation = value;
          else if (prop === 'scale') setKeyframe(item, 'scale', local, value, fps);
        } else {
          const transform = (item.transform ??= { x: 0, y: 0, scale: 1, rotation: 0 });
          transform[prop] = value;
        }
      }
    }, g.key);
  };

  const end = () => {
    const g = gesture.current;
    gesture.current = null;
    onGuides({});
    if (g) endDrag(g.base);
  };

  return (
    <svg
      ref={svg}
      className="handles"
      viewBox={`0 0 ${W} ${H}`}
      width={width}
      height={height}
      preserveAspectRatio="none"
      onPointerDown={(e) => {
        if (e.button === 0) {
          select([]);
          set({ editingTitle: null });
        }
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {items.map((shown) => {
        const { box } = shown;
        const selected = selection.includes(shown.id);
        const transform = `rotate(${(box.rotation * 180) / Math.PI} ${box.cx} ${box.cy})`;
        const x = box.cx - box.w / 2;
        const y = box.cy - box.h / 2;
        const r = 6 * k;
        return (
          <g key={shown.id} transform={transform}>
            <rect
              data-testid={`handle-${shown.kind}`}
              x={x}
              y={y}
              width={box.w}
              height={box.h}
              fill="transparent"
              stroke={selected ? '#ff7a45' : 'transparent'}
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
              style={{ cursor: 'move' }}
              onPointerDown={(e) => begin(e, shown, 'move')}
              onDoubleClick={() => {
                const ref = findRef(data, shown.id);
                if (ref?.kind === 'title' && !(ref.item as Title).shape) set({ editingTitle: shown.id });
              }}
            />
            {selected && editing !== shown.id && (
              <>
                <line x1={box.cx} y1={y} x2={box.cx} y2={y - 24 * k} stroke="#ff7a45" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <circle data-testid="rotate-handle" cx={box.cx} cy={y - 24 * k} r={r} fill="#fff" stroke="#ff7a45" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: 'grab' }} onPointerDown={(e) => begin(e, shown, 'rotate')} />
                {[
                  [x, y],
                  [x + box.w, y],
                  [x, y + box.h],
                  [x + box.w, y + box.h],
                ].map(([hx, hy], i) => (
                  <rect key={i} data-testid="scale-handle" x={hx - r} y={hy - r} width={r * 2} height={r * 2} rx={2 * k} fill="#fff" stroke="#ff7a45" strokeWidth={1.5} vectorEffect="non-scaling-stroke" style={{ cursor: i === 0 || i === 3 ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => begin(e, shown, 'scale')} />
                ))}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function InlineText({ scale, height }: { scale: number; height: number }) {
  const id = useStore((s) => s.editingTitle)!;
  const title = useStore((s) => s.data?.titles.find((t) => t.id === id));
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, [id]);
  if (!title) return null;
  const data = get().data!;
  const g = titleGeometry(measure, title, Math.max(0, Math.min(transport.now() - title.start, title.end - title.start)), title.end - title.start, data.width, data.height);
  const below = (g.box.cy + g.box.h / 2) * scale + 12;
  const room = height - below > 70;
  return (
    <textarea
      ref={ref}
      className="inline-text"
      aria-label="Title text"
      data-testid="inline-text"
      value={title.text}
      spellCheck={false}
      rows={Math.max(1, title.text.split('\n').length)}
      style={{
        left: g.box.cx * scale,
        top: room ? below : (g.box.cy - g.box.h / 2) * scale - 12,
        transform: room ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
      onChange={(e) => setTitleText(id, e.target.value)}
      onBlur={() => set({ editingTitle: null })}
      onKeyDown={(e) => {
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          set({ editingTitle: null });
        }
      }}
    />
  );
}

function Viewer() {
  const viewer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useStore((s) => s.data!.width);
  const height = useStore((s) => s.data!.height);
  const quality = useStore((s) => s.prefs.previewQuality);
  const safe = useStore((s) => s.prefs.safeZones);
  const editing = useStore((s) => s.editingTitle);
  const empty = useStore((s) => !s.data!.clips.length && !s.data!.titles.length && !s.data!.audio.length && !s.data!.overlays?.length);
  const [room, setRoom] = useState({ w: 640, h: 360 });
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});

  useEffect(() => {
    const el = viewer.current!;
    const observer = new ResizeObserver(() => {
      const pad = document.fullscreenElement === el ? 0 : 28;
      setRoom({ w: el.clientWidth - pad, h: el.clientHeight - pad });
    });
    observer.observe(el);
    const fullscreen = () => (document.fullscreenElement ? void document.exitFullscreen() : void el.requestFullscreen());
    window.addEventListener('cutwright:fullscreen', fullscreen);
    return () => {
      observer.disconnect();
      window.removeEventListener('cutwright:fullscreen', fullscreen);
    };
  }, []);

  const fit = Math.max(0.01, Math.min(room.w / width, room.h / height));
  const screenW = Math.max(2, Math.floor(width * fit));
  const screenH = Math.max(2, Math.floor(height * fit));

  useEffect(() => playback.attach(canvas.current!), []);

  useLayoutEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    // Never render more pixels than the video has.
    let w = Math.min(width, Math.round(screenW * dpr));
    if (quality === 'half') w = Math.round(w / 2);
    w = Math.max(2, w - (w % 2));
    const h = Math.max(2, Math.round((w * height) / width));
    playback.resize(w, h);
  }, [screenW, screenH, width, height, quality]);

  return (
    <div className="viewer" ref={viewer}>
      <div className="screen" style={{ width: screenW, height: screenH }} data-testid="screen">
        <canvas ref={canvas} className="picture" data-testid="preview-canvas" />
        {safe && (
          <div className="safe-zones">
            <i style={{ inset: '5%' }} />
            <i style={{ inset: '10%' }} />
            <i style={{ left: '50%', top: 0, bottom: 0, width: 0, borderWidth: '0 0 0 1px' }} />
            <i style={{ top: '50%', left: 0, right: 0, height: 0, borderWidth: '1px 0 0 0' }} />
          </div>
        )}
        <Handles width={screenW} height={screenH} onGuides={setGuides} />
        {guides.x !== undefined && <div className="safe-zones"><i style={{ left: `${guides.x * 100}%`, top: 0, bottom: 0, width: 0, borderColor: '#ffd23f', borderStyle: 'solid', borderWidth: '0 0 0 1px' }} /></div>}
        {guides.y !== undefined && <div className="safe-zones"><i style={{ top: `${guides.y * 100}%`, left: 0, right: 0, height: 0, borderColor: '#ffd23f', borderStyle: 'solid', borderWidth: '1px 0 0 0' }} /></div>}
        {editing && <InlineText scale={screenW / width} height={screenH} />}
        {empty && (
          <div className="viewer-empty">
            <div>
              Your video appears here.
              <br />
              Import files, then drag them to the timeline.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function TransportBar() {
  const data = useStore((s) => s.data)!;
  const safe = useStore((s) => s.prefs.safeZones);
  const quality = useStore((s) => s.prefs.previewQuality);
  const time = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLElement>(null);
  const [, setVersion] = useState(0);
  const [volume, setVolume] = useState(() => Number(localStorage.getItem('cutwright:volume') ?? 1));
  const [muted, setMuted] = useState(false);
  const fps = data.fps;

  const showTime = useCallback(() => {
    if (time.current) time.current.textContent = formatTimecode(transport.now(), get().data?.fps ?? 30);
    if (meter.current) meter.current.style.height = `${transport.playing ? Math.min(100, Math.sqrt(audioEngine.level()) * 110) : 0}%`;
  }, []);

  useEffect(() => {
    const offTime = playback.onTime(showTime);
    const offTransport = transport.subscribe(() => {
      setVersion((v) => v + 1);
      showTime();
    });
    return () => {
      offTime();
      offTransport();
    };
  }, [showTime]);
  useEffect(showTime, [data, showTime]);

  useEffect(() => {
    audioEngine.setMonitor(volume, muted);
    localStorage.setItem('cutwright:volume', String(volume));
  }, [volume, muted]);

  const snapshot = async () => {
    try {
      await saveNow();
      const link = document.createElement('a');
      link.href = urls.frame(get().projectId!, transport.now(), undefined, true);
      link.download = `${data.name}.png`;
      link.click();
      toast('Saving this frame as a picture.', 'ok');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="transport">
      <div className="left">
        <span className="timecode" data-testid="timecode">
          <span ref={time}>00:00:00</span> <small>/ {formatTimecode(transport.duration(), fps)}</small>
        </span>
      </div>
      <div className="center">
        <IconButton icon={ChevronFirst} label="Go to start (Home)" onClick={() => transport.seek(0)} />
        <IconButton icon={StepBack} label="Back one frame (←)" onClick={() => transport.step(-1)} />
        <button type="button" className="play-button" aria-label={transport.playing ? 'Pause' : 'Play'} title="Play or pause (Space)" data-testid="play" onMouseDown={(e) => e.preventDefault()} onClick={() => transport.toggle()}>
          {transport.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" style={{ marginLeft: 2 }} />}
        </button>
        <IconButton icon={StepForward} label="Forward one frame (→)" onClick={() => transport.step(1)} />
        <IconButton icon={ChevronLast} label="Go to end (End)" onClick={() => transport.seek(transport.duration())} />
        <span className="rate-badge">{transport.playing && transport.rate !== 1 ? `${transport.rate}×` : ''}</span>
      </div>
      <div className="right">
        <IconButton icon={Repeat} label="Loop" active={transport.loop} onClick={() => {
          transport.loop = !transport.loop;
          setVersion((v) => v + 1);
        }} />
        <IconButton icon={muted || volume === 0 ? VolumeX : Volume2} label={muted ? 'Unmute' : 'Mute'} onClick={() => setMuted(!muted)} />
        <input className="volume-slider" type="range" aria-label="Preview volume" min={0} max={1} step={0.01} value={volume} style={{ '--from': '0%', '--to': `${volume * 100}%` } as React.CSSProperties} onChange={(e) => setVolume(Number(e.target.value))} />
        <span className="meter" title="Level">
          <i ref={meter} />
        </span>
        <span className="divider" />
        <IconButton icon={Camera} label="Save this frame as a picture" onClick={() => void snapshot()} />
        <IconButton icon={SquareDashed} label="Safe zones" active={safe} onClick={() => setPrefs({ safeZones: !safe })} />
        <IconButton icon={quality === 'half' ? Grid2x2 : SlidersHorizontal} label="Preview quality" onClick={(e) => {
          showMenu(e.clientX - 160, e.clientY - 80, [
            { label: 'Full quality', checked: quality === 'full', onClick: () => setPrefs({ previewQuality: 'full' }) },
            { label: 'Half quality (faster)', checked: quality === 'half', onClick: () => setPrefs({ previewQuality: 'half' }) },
          ]);
        }} />
        <IconButton icon={Maximize} label="Full screen (F)" onClick={() => window.dispatchEvent(new CustomEvent('cutwright:fullscreen'))} />
      </div>
    </div>
  );
}

export function Stage() {
  return (
    <main className="stage">
      <Viewer />
      <TransportBar />
    </main>
  );
}

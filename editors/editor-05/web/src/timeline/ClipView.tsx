import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Captions as CaptionsIcon, Crosshair, EyeOff, Gauge, Image as ImageIcon, Layers, Music, Rewind, ScanSearch, Shapes as ShapesIcon, Sparkles, Type, VibrateOff, VolumeX } from 'lucide-react';
import type { AudioItem, Clip, Cue, MediaItem, Shape, Title } from '../../../shared/model/types.ts';
import { fadeGain } from '../../../shared/render/geometry.ts';
import { clipLength, hasRamp, heardOf, localTimeOf, sourceTime } from '../../../shared/timeline/clip.ts';
import { animated } from '../../../shared/timeline/ease.ts';
import { numberOf } from '../edit/cameras.ts';
import { chosenSpeed } from '../edit/fit.ts';
import type { Entry } from '../edit/model.ts';
import { followsIn } from '../edit/ties.ts';
import { timesOf, zoomIn } from '../edit/zoom.ts';
import { cx } from '../lib/util.ts';
import { mediaOf, store } from '../state/editor.ts';
import { framesOf } from '../state/keys.ts';
import { bladeAt, cutHere, hueOf, startFade, startKey, startMove, startSlip, startTrim, startVolume } from './gestures.ts';
import { paint, unpaint } from './paint.ts';
import { tileAspect, tileAt, WAVE_RATE, waveOf } from './pictures.ts';

export interface ClipViewProps {
  entry: Entry;
  media: MediaItem | undefined;
  /** The file whose sound is heard. In a scene that can be another recording. */
  heard: MediaItem | undefined;
  zoom: number;
  /** Place in the lane, in pixels. */
  x: number;
  w: number;
  height: number;
  /** Visible part of the clip in pixels. Nothing outside of it is drawn. */
  from: number;
  to: number;
  selected: boolean;
  lifted: boolean;
  dimmed: boolean;
  locked: boolean;
  blade: number | null;
  aimed: boolean;
  onMenu: (e: React.MouseEvent, entry: Entry) => void;
  onOpen: (entry: Entry) => void;
}

const ratio = Math.min(2, window.devicePixelRatio || 1);

export const ClipView = memo(function ClipView(p: ClipViewProps) {
  const { entry, media, heard, x, w, height } = p;
  const { item, list } = entry;
  const clip = item as Clip;
  const picture = list === 'clips' || list === 'overlays';
  const sounding = (picture || list === 'audio') && !!heard?.hasAudio;
  const waveTop = list === 'audio' ? 0 : list === 'clips' ? Math.round(height * 0.6) : height - 15;
  const length = entry.end - entry.start;
  const fades = list !== 'cues' && w > 26;
  const keyed = useMemo(() => (p.selected ? framesOf(entry, Object.keys((item as Clip).keys ?? {})) : []), [p.selected, item, entry]);

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { tool } = store.get();
    if (tool === 'hand') return;
    e.stopPropagation();
    if (tool === 'blade') { cutHere(entry, e.shiftKey); return; }
    if (tool === 'trim' && picture) { startSlip(e, entry); return; }
    startMove(e, entry);
  };
  const edge = (side: 'start' | 'end') => (e: React.PointerEvent) => {
    if (e.button !== 0 || ['blade', 'hand'].includes(store.get().tool)) return;
    e.stopPropagation();
    startTrim(e, entry, side);
  };

  return (
    <div
      className={cx('clip', list, p.selected && 'selected', p.lifted && 'lifted', p.aimed && 'aimed', p.dimmed && 'dimmed', p.locked && 'locked', w < 34 && 'tiny')}
      style={{ left: x, width: Math.max(2, w), height, '--hue': hueOf(list, media) } as React.CSSProperties}
      data-clip={entry.id} role="button" aria-label={`${label(entry, media)}, ${length.toFixed(1)} seconds`} aria-pressed={p.selected} tabIndex={-1}
      onPointerDown={down} onContextMenu={(e) => p.onMenu(e, entry)} onDoubleClick={() => p.onOpen(entry)}
      onPointerMove={(e) => { if (store.get().tool === 'blade') bladeAt(e.clientX, entry); }}
    >
      {(picture || list === 'audio') && media && <Artwork {...p} media={media} waveTop={waveTop} sounding={sounding} picture={picture} />}
      {w >= 34 && <Label entry={entry} media={media} after={zoomIn(entry) ? (clip.fadeIn ?? 0) * p.zoom + 9 : 0} width={w} />}
      {!media && (picture || list === 'audio') && <span className="missing">File is missing</span>}
      {sounding && w > 30 && !p.locked && (
        <div className="volume" style={{ top: waveTop, height: height - waveTop }}>
          <i style={{ top: `${(1 - (clip.volume ?? 1) / 2) * 100}%` }} onPointerDown={(e) => { if (e.button === 0 && store.get().tool === 'select' && !e.shiftKey && !e.metaKey && !e.ctrlKey) { e.stopPropagation(); startVolume(e, entry, height - waveTop); } }} />
        </div>
      )}
      {fades && <Fades fadeIn={clip.fadeIn ?? 0} fadeOut={clip.fadeOut ?? 0} zoom={p.zoom} w={w} height={height} />}
      {!p.locked && w > 14 && <><b className="edge start" onPointerDown={edge('start')} /><b className="edge end" onPointerDown={edge('end')} /></>}
      {fades && !p.locked && w > 44 && (
        <>
          <b className="fade" style={{ left: (clip.fadeIn ?? 0) * p.zoom }} data-tip={zoomIn(entry) ? 'How long it takes to get closer' : 'Drag to fade in'} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); startFade(e, entry, 'fadeIn'); } }} />
          <b className="fade" style={{ left: w - (clip.fadeOut ?? 0) * p.zoom }} data-tip={zoomIn(entry) ? 'How long it takes to go back' : 'Drag to fade out'} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); startFade(e, entry, 'fadeOut'); } }} />
        </>
      )}
      {keyed.map((k) => <b key={k.t} className="keymark" style={{ left: k.t * p.zoom }} onPointerDown={(e) => { if (e.button === 0) { e.stopPropagation(); startKey(e, entry, k.t); } }} />)}
      {p.blade !== null && <span className="bladeline" style={{ left: p.blade }} />}
    </div>
  );
});

export function label(entry: Entry, media: MediaItem | undefined): string {
  const { item, list } = entry;
  const named = (item as Clip).name;
  if (named) return named;
  if (list === 'titles' || list === 'cues') return (item as Title | Cue).text.replace(/\s+/g, ' ') || 'Empty text';
  if (list === 'shapes') return { rect: 'Rectangle', ellipse: 'Circle', curvedArrow: 'Curved arrow', circleHand: 'Drawn circle', underline: 'Swoosh' }[(item as Shape).kind as string] ?? (item as Shape).kind.replace(/^./, (c) => c.toUpperCase());
  const zoom = zoomIn(entry);
  if (zoom) return `Zoom ${timesOf(zoom.by)}`;
  if (list === 'adjustments') return 'Adjustment';
  return media?.details?.library ? media.name.replace(/\.\w+$/, '') : media?.name ?? 'Missing file';
}

const ICONS = { clips: null, overlays: null, titles: <Type size={11} />, shapes: <ShapesIcon size={11} />, adjustments: <Layers size={11} />, audio: <Music size={11} />, cues: <CaptionsIcon size={11} /> };

const speedText = (v: number): string => `${v >= 10 ? v.toFixed(0) : Number(v.toFixed(2))}×`;

/** `after` is where a zoom has arrived: its name reads better behind the slope that shows the way there. */
const Label = memo(function Label({ entry, media, after, width }: { entry: Entry; media: MediaItem | undefined; after: number; width: number }) {
  const item = entry.item as Clip & AudioItem;
  const camera = item.takes ? numberOf(entry, mediaOf) : 0;
  return (
    <span className="label" style={after > 0 && width - after > 62 ? { marginLeft: after } : undefined}>
      {camera > 0 && <b className="camera">{camera}</b>}
      {media?.type === 'image' ? <ImageIcon size={11} /> : zoomIn(entry) ? <ScanSearch size={11} /> : ICONS[entry.list]}
      {item.disabled && <EyeOff size={11} />}
      {item.muted && <VolumeX size={11} />}
      {item.reverse && <Rewind size={11} />}
      {(hasRamp(item) || (entry.list === 'audio' ? chosenSpeed(item) : item.speed ?? 1) !== 1) && <em><Gauge size={11} />{hasRamp(item) ? 'Ramp' : speedText(item.speed!)}</em>}
      {!!item.steady && <VibrateOff size={11} />}
      {(!!item.hold || followsIn(item).length > 0) && <Crosshair size={11} />}
      {((item.effects?.length ?? 0) > 0 || item.look) && entry.list !== 'audio' && <Sparkles size={11} />}
      <span>{label(entry, media)}</span>
    </span>
  );
});

function Fades({ fadeIn, fadeOut, zoom, w, height }: { fadeIn: number; fadeOut: number; zoom: number; w: number; height: number }) {
  if (fadeIn <= 0 && fadeOut <= 0) return null;
  const a = fadeIn * zoom;
  const b = fadeOut * zoom;
  return (
    <svg className="fades" width={w} height={height} aria-hidden="true">
      {fadeIn > 0 && <path d={`M0 0H${a}L0 ${height}Z`} />}
      {fadeOut > 0 && <path d={`M${w} 0H${w - b}L${w} ${height}Z`} />}
    </svg>
  );
}

// ---- filmstrip and sound wave --------------------------------------------------------------------

function Artwork(p: ClipViewProps & { media: MediaItem; waveTop: number; sounding: boolean; picture: boolean }) {
  const { entry, media, heard, zoom, from, to, height, waveTop, sounding, picture } = p;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [version, redraw] = useState(0);
  const clip = entry.item as Clip;
  const width = Math.max(0, Math.ceil(to - from));
  const clean = !!clip.audio?.denoise;

  useEffect(() => (sounding ? waveOf(heard!, clean).listen(() => redraw((n) => n + 1)) : undefined), [heard, clean, sounding]);
  const pending = useRef(0);
  const again = useMemo(() => () => { cancelAnimationFrame(pending.current); pending.current = requestAnimationFrame(() => redraw((n) => n + 1)); }, []);
  useEffect(() => () => cancelAnimationFrame(pending.current), []);

  const drawn = useRef({ from, width, zoom });
  useLayoutEffect(() => {
    const el = canvas.current!;
    return () => unpaint(el);
  }, []);
  useLayoutEffect(() => {
    const el = canvas.current!;
    if (width <= 0) return;
    const place = (x: number, wide: number) => { el.style.left = `${x}px`; el.style.width = `${wide}px`; };
    // Until it is drawn again, the last drawing is stretched to the new scale.
    const k = zoom / drawn.current.zoom;
    place(drawn.current.from * k, drawn.current.width * k);
    paint(el, () => {
      drawn.current = { from, width, zoom };
      place(from, width);
      el.width = Math.round(width * ratio);
      el.height = Math.round(height * ratio);
      const g = el.getContext('2d')!;
      g.scale(ratio, ratio);
      if (picture) drawFilm(g, clip, media, zoom, from, width, sounding && entry.list === 'clips' ? waveTop : height, again);
      if (sounding) drawWave(g, heardOf(clip), heard!, zoom, from, width, waveTop, height, clean, entry.list);
    });
  }, [clip, media, heard, zoom, from, width, height, waveTop, sounding, picture, clean, version, again, entry.list]);

  return <canvas ref={canvas} aria-hidden="true" style={{ height }} />;
}

export function drawFilm(g: CanvasRenderingContext2D, clip: Clip, media: MediaItem, zoom: number, from: number, width: number, height: number, redraw: () => void): void {
  const tile = Math.max(8, height * tileAspect(media));
  const total = clipLength(clip) * zoom;
  const first = Math.floor(from / tile);
  for (let i = first; i * tile < from + width; i++) {
    const x = i * tile;
    if (x >= total) break;
    const middle = Math.min(total, x + tile / 2) / zoom;
    const t = media.type === 'image' ? 0 : sourceTime(clip, middle);
    const pic = tileAt(media, t, redraw);
    if (!pic) {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(255,255,255,.06)';
      g.fillRect(x - from, 0, tile, height);
      continue;
    }
    // Pictures from the strip already have the right shape, others are cropped to it.
    const shown = Math.min(pic.w, pic.h * (tile / height));
    g.drawImage(pic.image, pic.x + (pic.w - shown) / 2, pic.y, shown, pic.h, x - from, 0, tile + 0.5, height);
  }
}

export function drawWave(g: CanvasRenderingContext2D, clip: Clip, media: MediaItem, zoom: number, from: number, width: number, top: number, bottom: number, clean: boolean, list: string): void {
  const wave = waveOf(media, clean);
  const h = bottom - top;
  if (list === 'overlays') { g.fillStyle = 'rgba(10,12,14,.62)'; g.fillRect(0, top, width, h); }
  if (wave.count === 0) return;
  const length = clipLength(clip);
  const quiet = clip.muted ? 0.35 : 1;
  const plain = !clip.keys?.volume && !clip.fadeIn && !clip.fadeOut;
  const { data, count } = wave;
  const middle = top + h * 0.98;
  const loud = new Path2D();
  const soft = new Path2D();
  let a = sourceTime(clip, Math.max(0, from / zoom)) * WAVE_RATE;
  for (let px = 0; px < width; px++) {
    const t = (from + px + 1) / zoom;
    if (t > length + 1 / zoom) break;
    const b = sourceTime(clip, Math.min(length, t)) * WAVE_RATE;
    let i0 = Math.floor(Math.min(a, b));
    let i1 = Math.max(i0 + 1, Math.ceil(Math.max(a, b)));
    a = b;
    i0 = Math.max(0, i0);
    i1 = Math.min(count, i1);
    let peak = 0;
    let rms = 0;
    for (let i = i0; i < i1; i++) {
      if (data[i * 2] > peak) peak = data[i * 2];
      if (data[i * 2 + 1] > rms) rms = data[i * 2 + 1];
    }
    if (peak === 0) continue;
    const gain = plain ? clip.volume : animated(clip.keys, 'volume', t, clip.volume) * fadeGain(t, length, clip.fadeIn, clip.fadeOut);
    // The bytes hold square roots, so quiet parts can still be seen.
    const k = Math.sqrt(Math.max(0, gain)) / 255;
    const p = Math.min(1, peak * k) * h * 0.94;
    const r = Math.min(1, rms * k) * h * 0.94;
    loud.rect(px, middle - p, 1, p);
    soft.rect(px, middle - r, 1, r);
  }
  g.globalAlpha = quiet;
  g.fillStyle = list === 'audio' ? 'rgba(205,255,222,.42)' : 'rgba(214,232,255,.36)';
  g.fill(loud);
  g.fillStyle = list === 'audio' ? 'rgba(222,255,233,.86)' : 'rgba(230,241,255,.78)';
  g.fill(soft);
  g.globalAlpha = 1;
  const beats = (clip as unknown as AudioItem).beats;
  if (beats && list === 'audio') {
    g.fillStyle = '#ffd98a';
    for (const b of beats) {
      if (b < clip.in || b > clip.out) continue;
      const x = localTimeOf(clip, b) * zoom - from;
      if (x >= -2 && x <= width + 2) { g.beginPath(); g.arc(x, bottom - 4, 1.8, 0, 7); g.fill(); }
    }
  }
}

import { useEffect, useRef, useState } from 'react';
import { ScanSearch } from 'lucide-react';
import type { Adjustment, Clip, Project, Title } from '../../../shared/model/types.ts';
import type { LayerBox } from '../../../shared/render/compositor.ts';
import { LARGEST_ZOOM } from '../../../shared/model/schema.ts';
import { maskAt, untied } from '../../../shared/render/follow.ts';
import { clipSize, type Box } from '../../../shared/render/geometry.ts';
import { shotAt } from '../../../shared/render/plan.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor, player } from '../engine/index.ts';
import { COVERED, isUpright } from '../edit/format.ts';
import { entryOf, groupOf, mapItems, patchItem, type Entry } from '../edit/model.ts';
import { timesOf, zoomIn } from '../edit/zoom.ts';
import { useStore } from '../lib/store.ts';
import { clamp, cx, round } from '../lib/util.ts';
import { edit, mediaOf, select, store, useEditorShallow, type State } from '../state/editor.ts';
import { localTime, withValue } from '../state/keys.ts';
import { zoomHere } from '../state/zooming.ts';
import { openMenu } from '../ui/float.tsx';
import { Button } from '../ui/kit.tsx';
import { clipMenu } from '../timeline/Timeline.tsx';
import { MarkingLayer } from './Marking.tsx';
import { areaWriter, hits, lines, maskWriter, mirrored, movable, startCrop, startMask, startPlace, startResize, startScale, startTurn, startWrap, type Crop, type View, type Zone } from './place.ts';
import { Typing } from './Typing.tsx';

/** Handles, guide lines and text input that lie on top of the picture. */
export function Overlay({ width, height }: { width: number; height: number }) {
  const s = useEditorShallow((x) => ({ doc: x.doc, selection: x.selection, typing: x.typing, handles: x.handles, guides: x.guides, picking: x.picking, marking: x.marking }));
  const [boxes, setBoxes] = useState<readonly LayerBox[]>(player.shown.value.boxes);
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<string | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => player.shown.listen((shown) => { if (!player.state.get().playing) setBoxes(shown.boxes); }), []);
  useEffect(() => player.state.subscribe(() => setPlaying(player.state.get().playing)), []);

  const area = (): View => { const r = layer.current!.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };
  const chosen = s.selection.size === 1 ? [...s.selection][0] : null;
  const entry = chosen ? entryOf(s.doc, chosen) : undefined;
  const isChosen = (b: LayerBox) => (b.kind === 'caption' ? entry?.list === 'cues' : s.selection.has(b.id));
  const box = playing || !entry ? undefined : boxes.find((b) => movable(b) && isChosen(b));
  const cropping = s.handles === 'crop' && entry && (entry.list === 'clips' || entry.list === 'overlays');
  const media = cropping ? mediaOf((entry.item as Clip).mediaId) : undefined;
  const zone = playing || !entry ? null : zoneOf(s.handles, entry, boxes, s.doc.width / s.doc.height);
  const zoning = s.handles === 'mask' || s.handles.startsWith('area:');
  const framing = s.handles === 'zoom' && !playing && !!zoomIn(entry);

  const topAt = (x: number, y: number): LayerBox | undefined => [...boxes].reverse().find((b) => movable(b) && hits(b, x, y, area()));
  const choose = (b: LayerBox | undefined, add: boolean) => {
    if (!b) { select([]); return; }
    if (b.kind === 'caption') {
      const t = player.time + 1e-4;
      const cue = s.doc.captions?.cues.find((c) => c.start <= t && c.end > t);
      if (cue) select([cue.id], add);
    } else {
      const group = groupOf(s.doc, b.id);
      const whole = s.selection.has(b.id) && s.selection.size === group.length;
      select(whole && !add ? [b.id] : group, add);
    }
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (s.picking) { pickColour(s.picking, e, area()); return; }
    if (s.typing) { store.set({ typing: null }); }
    if (playing) { player.pause(); return; }
    if (cropping || zone || framing) return;
    const hit = topAt(e.clientX, e.clientY);
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    const own = boxes.find((b) => isChosen(b) && movable(b) && hits(b, e.clientX, e.clientY, area()));
    // What is selected can be moved, even when something else lies on top of it.
    const grabbed = own ?? (hit?.kind === 'clip' ? undefined : hit);
    if (!grabbed) { choose(hit, add); return; }
    startPlace(e, grabbed, area(), boxes, () => choose(hit, add));
  };
  const open = (e: React.MouseEvent) => {
    const hit = topAt(e.clientX, e.clientY);
    if (hit?.kind === 'title') { select([hit.id]); store.set({ typing: hit.id }); }
    if (hit?.kind === 'caption') store.set({ panel: 'captions', panelOpen: true });
  };

  if (s.marking) {
    return <div ref={layer} className="overlay marking"><MarkingLayer key={JSON.stringify(s.marking)} marking={s.marking} area={area} /></div>;
  }
  return (
    <div
      ref={layer} className={cx('overlay', (cropping || framing) && 'cropping', s.picking && 'picking')} onPointerDown={down} onDoubleClick={open}
      onPointerMove={(e) => { if (!e.buttons && !playing) setHover(topAt(e.clientX, e.clientY)?.id ?? null); }} onPointerLeave={() => setHover(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        const hit = topAt(e.clientX, e.clientY);
        const found = hit && entryOf(s.doc, hit.id);
        if (!found) return;
        if (!s.selection.has(found.id)) select([found.id]);
        const v = area();
        const [x, y] = [(e.clientX - v.left) / v.width, (e.clientY - v.top) / v.height];
        openMenu(e, [{ label: 'Zoom in here', icon: <ScanSearch size={14} />, run: () => zoomHere(x, y) }, '-', ...clipMenu(found)]);
      }}
    >
      {s.guides && <Guides upright={isUpright(s.doc)} />}
      {!playing && !cropping && !framing && boxes.filter((b) => movable(b) && !isChosen(b) && b.id === hover && !(b.kind === 'clip' && b.w >= 0.99 && b.h >= 0.99)).map((b) => <span key={b.id} className="outline faint" style={place(b)} />)}
      {!playing && !cropping && s.selection.size > 1 && boxes.filter((b) => s.selection.has(b.id)).map((b) => <span key={b.id} className="outline" style={place(b)} />)}
      {box && !cropping && !(zoning && zone) && s.typing !== box.id && <Handles box={box} area={area} title={entry?.item as Title} />}
      {zone && <ZoneHandles zone={zone} area={area} width={width} height={height} />}
      {cropping && media && !playing && <CropHandles clip={entry.item as Clip} width={width} height={height} media={media} />}
      {framing && entry && <ZoomFrame entry={entry} width={width} height={height} />}
      {s.typing && <Typing key={s.typing} id={s.typing} box={boxes.find((b) => b.id === s.typing)} width={width} height={height} />}
      <SnapLines />
    </div>
  );
}

const pen = new OffscreenCanvas(5, 5).getContext('2d', { willReadFrequently: true })!;

/** Takes the colour under the pointer as the one that is made see-through. */
function pickColour(id: string, e: React.PointerEvent, v: View): void {
  const screen = player.canvasSlot.querySelector('canvas');
  if (!screen) return;
  const k = screen.width / v.width;
  pen.clearRect(0, 0, 5, 5);
  pen.drawImage(screen, (e.clientX - v.left) * k - 2.5, (e.clientY - v.top) * k - 2.5, 5, 5, 0, 0, 5, 5);
  const { data } = pen.getImageData(0, 0, 5, 5);
  const color = `#${[0, 1, 2].map((c) => { let sum = 0; for (let i = c; i < data.length; i += 4) sum += data[i]; return Math.round(sum / 25).toString(16).padStart(2, '0'); }).join('')}`;
  edit('Pick colour', (p) => patchItem(p, id, { chroma: { similarity: 0.24, smoothness: 0.22, spill: 0.7, ...(entryOf(p, id)?.item as Clip).chroma, color } }));
  store.set({ picking: null });
}

const FULL: Box = { cx: 0.5, cy: 0.5, w: 1, h: 1, rotation: 0 };

/** What can be changed with the handles for areas. */
function zoneOf(handles: State['handles'], e: Entry, boxes: readonly LayerBox[], aspect: number): Zone | null {
  const item = e.item as Clip & Adjustment;
  if (handles === 'mask') {
    const own = e.list === 'adjustments' ? item.region : item.mask;
    const box = boxes.find((b) => b.id === e.id);
    if (!own || !box) return null;
    if (box.kind === 'region') return { mask: maskAt(own, item.keys, localTime(e), box.tie, aspect), within: FULL, aspect, tie: box.tie ?? null, write: maskWriter(e.id) };
    return { mask: maskAt(own, item.keys, localTime(e)), within: box, aspect: (box.w / box.h) * aspect, tie: null, write: maskWriter(e.id) };
  }
  if (!handles.startsWith('area:')) return null;
  const effect = item.effects?.find((f) => f.id === handles.slice(5));
  const box = effect && boxes.find((b) => b.kind === 'area' && b.id === effect.id && b.of === e.id);
  return box && effect.area ? { mask: maskAt(effect.area, undefined, 0, box.tie, box.aspect), within: box.within!, aspect: box.aspect!, tie: box.tie ?? null, write: areaWriter(e.id, effect.id) } : null;
}

const place = (b: Box): React.CSSProperties => ({ left: `${(b.cx - b.w / 2) * 100}%`, top: `${(b.cy - b.h / 2) * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, transform: b.rotation ? `rotate(${b.rotation}deg)` : undefined });

function SnapLines() {
  const l = useStore(lines, (x) => x);
  return (
    <>
      {l.x.map((x) => <i key={`x${x}`} className="snapline v" style={{ left: `${x * 100}%` }} />)}
      {l.y.map((y) => <i key={`y${y}`} className="snapline h" style={{ top: `${y * 100}%` }} />)}
      {l.note && <span className="placenote mono">{l.note}</span>}
    </>
  );
}

function Guides({ upright }: { upright: boolean }) {
  const [top, bottom, right] = [COVERED.top * 300, 300 - COVERED.bottom * 300, 300 - COVERED.right * 300];
  return (
    <svg className="guides" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true">
      {upright && <path className="covered" d={`M0 0H300V${top}H0Z M0 ${bottom}H${right}V150H300V300H0Z`} />}
      <path d="M100 0V300M200 0V300M0 100H300M0 200H300" />
      <rect x="15" y="15" width="270" height="270" /><rect className="inner" x="30" y="30" width="240" height="240" />
      <path className="centre" d="M150 143V157M145 150H155" />
    </svg>
  );
}

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const SIDES = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

function Handles({ box, area, title }: { box: LayerBox; area: () => View; title: Title | undefined }) {
  const shape = box.kind === 'shape';
  const text = box.kind === 'title' || box.kind === 'caption';
  return (
    <div className="handles" style={place(box)}>
      {CORNERS.map(([x, y]) => <b key={`${x}${y}`} className="corner" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x === y ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => (shape ? startResize(e, box, area(), x, y) : startScale(e, box, area()))} />)}
      {shape && SIDES.map(([x, y]) => <b key={`${x}${y}`} className={cx('side', x ? 'v' : 'h')} style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%` }} onPointerDown={(e) => startResize(e, box, area(), x, y)} />)}
      {text && [-1, 1].map((x) => <b key={x} className={cx('side v', !!title?.boxWidth && 'set')} style={{ left: `${(x + 1) * 50}%`, top: '50%' }} data-tip="Width for line breaks" onPointerDown={(e) => startWrap(e, box, area())} />)}
      {box.kind !== 'caption' && <b className="turn" data-tip="Turn" onPointerDown={(e) => startTurn(e, box, area())} />}
    </div>
  );
}

function ZoneHandles({ zone, area, width, height }: { zone: Zone; area: () => View; width: number; height: number }) {
  const { mask, within, aspect } = zone;
  const flat = mask.shape === 'linear';
  const band = mask.shape === 'mirror';
  const w = flat || band ? Math.max(width, height) * 2 : (mask.w * within.w * width) / aspect;
  const tall = flat ? 0 : mask.h * within.h * height;
  const start = (what: 'move' | 'size' | 'turn', hx: -1 | 0 | 1 = 0, hy: -1 | 0 | 1 = 0) => (e: React.PointerEvent) => startMask(e, zone, area(), what, hx, hy);
  return (
    <div className="masking" style={{ ...place(within) }}>
      <div className={cx('mask', mask.shape)} style={{ left: `calc(${mask.x * 100}% - ${w / 2}px)`, top: `calc(${mask.y * 100}% - ${tall / 2}px)`, width: w, height: tall, transform: `rotate(${mask.rotation ?? 0}deg)` }} onPointerDown={start('move')}>
        {!flat && !band && CORNERS.map(([x, y]) => <b key={`${x}${y}`} className="corner" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%` }} onPointerDown={start('size', x, y)} />)}
        {!flat && SIDES.filter(([x]) => !band || !x).map(([x, y]) => <b key={`${x}${y}`} className={cx('side', x ? 'v' : 'h')} style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%` }} onPointerDown={start('size', x, y)} />)}
        <b className="turn" style={flat || band ? { left: `calc(50% + ${Math.min(width, height) * 0.18}px)`, top: '50%' } : undefined} onPointerDown={start('turn')} />
        <b className="corner middle" style={{ left: '50%', top: '50%' }} onPointerDown={start('move')} />
      </div>
    </div>
  );
}

const Thirds = () => <svg viewBox="0 0 3 3" preserveAspectRatio="none" aria-hidden="true"><path d="M1 0V3M2 0V3M0 1H3M0 2H3" /></svg>;

/** The part of the picture that is seen in the end, in the whole picture. */
function ZoomFrame({ entry, width, height }: { entry: Entry; width: number; height: number }) {
  const time = cursor.value;
  const frame = finderOf().frame(entry.id, time);
  if (!frame) return null;
  const { x, y, size, tie } = frame;
  const crop = { l: x - size / 2, t: y - size / 2, r: 1 - x - size / 2, b: 1 - y - size / 2 };
  const write = (c: Crop) => (p: Project): Project => mapItems(p, new Set([entry.id]), (e) => {
    const now = 1 - c.l - c.r;
    const [ox, oy] = untied(tie, c.l + now / 2, c.t + (1 - c.t - c.b) / 2, p.width / p.height);
    const values: [string, number][] = [['zoom:x', clamp(ox, 0, 1)], ['zoom:y', clamp(oy, 0, 1)], ...(Math.abs(now - size) > 1e-3 ? [['zoom:by', clamp((tie?.scale ?? 1) / now, 1, LARGEST_ZOOM)] as [string, number]] : [])];
    return values.reduce((item, [prop, value]) => withValue({ ...e, item }, prop, round(value, 4), time), e.item);
  });
  const start = (hx: -1 | 0 | 1, hy: -1 | 0 | 1) => (e: React.PointerEvent) => startCrop(e, crop, { w: width, h: height }, hx, hy, write, { least: 1 / LARGEST_ZOOM, shape: 1, label: 'Change zoom' });
  return (
    <div className="crop zoomframe" style={{ inset: 0 }}>
      <div className="cropbox" style={{ left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, width: `${size * 100}%`, height: `${size * 100}%` }} onPointerDown={start(0, 0)}>
        <Thirds />
        <em className="mono">{timesOf(1 / size)}</em>
        {CORNERS.map(([hx, hy]) => <b key={`${hx}${hy}`} className="corner" style={{ left: `${(hx + 1) * 50}%`, top: `${(hy + 1) * 50}%`, cursor: hx === hy ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={start(hx, hy)} />)}
      </div>
      <div className="markhint" onPointerDown={(e) => e.stopPropagation()}>
        <ScanSearch size={14} />
        <span>This part fills the picture</span>
        <Button small onClick={() => store.set({ handles: 'box' })}>Done</Button>
      </div>
    </div>
  );
}

function CropHandles({ clip, media, width, height }: { clip: Clip; media: { width: number | null; height: number | null }; width: number; height: number }) {
  const finder = finderOf();
  const placed = finder.clip(clip.id);
  if (!placed) return null;
  const { frame } = shotAt(placed, cursor.value);
  // If the part moves with something, this is where it is now.
  const crop = mirrored(finder.crop(placed, frame), clip);
  const write = (c: Crop) => (p: Project): Project => {
    const own = mirrored(c, clip);
    const [w, h] = [1 - own.l - own.r, 1 - own.t - own.b];
    const at = finder.gaze(placed, frame, w, h);
    const part = (v: number) => round(clamp(v, 0, 1), 4);
    const hold = at && { ...clip.hold!, x: part((at[0] - (clip.flipX ? own.r : own.l)) / w), y: part((at[1] - (clip.flipY ? own.b : own.t)) / h) };
    return patchItem(p, clip.id, { crop: own, ...(hold ? { hold } : {}) });
  };
  const size = clipSize({}, media, width, height);
  const box = { left: (width - size.w) / 2, top: (height - size.h) / 2, width: size.w, height: size.h };
  const start = (hx: -1 | 0 | 1, hy: -1 | 0 | 1) => (e: React.PointerEvent) => startCrop(e, crop, size, hx, hy, write);
  return (
    <div className="crop" style={box}>
      <div className="cropbox" style={{ left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, right: `${crop.r * 100}%`, bottom: `${crop.b * 100}%` }} onPointerDown={start(0, 0)}>
        <Thirds />
        {CORNERS.map(([x, y]) => <b key={`${x}${y}`} className="corner" style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%`, cursor: x === y ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={start(x, y)} />)}
        {SIDES.map(([x, y]) => <b key={`${x}${y}`} className={cx('side', x ? 'v' : 'h')} style={{ left: `${(x + 1) * 50}%`, top: `${(y + 1) * 50}%` }} onPointerDown={start(x, y)} />)}
      </div>
    </div>
  );
}

import { AlignCenter, AlignLeft, AlignRight, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowLeft, ArrowRight, CaseUpper, Check, ChevronDown, Crop, FlipHorizontal2, FlipVertical2, Italic, Plus, Wand2, X } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ANIMS_IN, ANIMS_LOOP, ANIMS_OUT, type AnimDef } from '../../../shared/anim.ts'
import { curveFn, LOOKS } from '../../../shared/color.ts'
import { fittedSize, placementAt } from '../../../shared/compose.ts'
import { fontFace, FONTS } from '../../../shared/fonts.ts'
import { FX } from '../../../shared/fx.ts'
import { isStroke, SHAPES } from '../../../shared/shapes.ts'
import { clamp, durationOf, endOf, exactFps, keyValue, projectDuration, sourceTime, speedOf, timecode } from '../../../shared/time.ts'
import { TRANSITIONS } from '../../../shared/transitions.ts'
import type { AudioClip, Caption, Clip, CurvePoint, Ease, Grade, MediaItem, Project, Shape, SpeedPoint, TextStyle, Title } from '../../../shared/types.ts'
import { api } from '../api.ts'
import * as ops from '../model/ops.ts'
import { BLENDS, FORMATS, RATES, SPEED_CURVES } from '../model/presets.ts'
import * as act from '../state/actions.ts'
import { ensureSaved, openProject } from '../state/session.ts'
import { edit, get, live, set, toast, useStore } from '../state/store.ts'
import { Btn, ColorField, Drop, KeyBtn, newGesture, NumberField, Pop, Section, Seg, Select, Slider, Toggle, useDrag } from './controls.tsx'
import { boxOf, setProp, useTime } from './Viewer.tsx'

// The right side: everything about what is selected. A change goes to all selected
// items that have the same thing.

type Tab = 'look' | 'colour' | 'motion' | 'sound' | 'speed' | 'text'
const lastTab: Partial<Record<ops.Kind, Tab>> = {}

export function Inspector() {
  const project = useStore((s) => s.project), sel = useStore((s) => s.sel), cut = useStore((s) => s.cut), media = useStore((s) => s.media)
  const found = useMemo(() => sel.map((id) => ops.find(project, id)).filter((x): x is ops.Found => !!x), [sel, project]), first = found[0]
  const cutClip = cut ? project.clips.find((c) => c.id === cut) : undefined
  if (cutClip?.transition) return <div className="insp"><Head title="Transition" sub={TRANSITIONS.find((t) => t.id === cutClip.transition?.type)?.name} /><div className="insp-b"><TransitionFields c={cutClip} /></div></div>
  if (!first) return <div className="insp"><Head title="Video" sub="Settings of the whole project" /><div className="insp-b"><ProjectFields p={project} /></div></div>
  if (first.kind === 'caption') return <div className="insp"><Head title={found.length > 1 ? `${found.length} captions` : 'Caption'} /><div className="insp-b"><CaptionFields c={first.item as Caption} p={project} /></div></div>
  return <Item key={first.kind} f={first} found={found} m={ops.isTimed(first.kind) ? media[(first.item as Clip).mediaId] : undefined} />
}
const Head = ({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) => <header className="insp-h"><div><h2>{title}</h2>{sub && <p title={sub}>{sub}</p>}</div>{children}</header>

const NAMES: Record<ops.Kind, [string, string]> = { clip: ['Clip', 'clips'], overlay: ['Overlay', 'overlays'], audio: ['Sound', 'sounds'], title: ['Text', 'texts'], shape: ['Shape', 'shapes'], effect: ['Effect layer', 'effect layers'], caption: ['Caption', 'captions'] }
function Item({ f, found, m }: { f: ops.Found; found: ops.Found[]; m?: MediaItem }) {
  const { kind, item } = f, sound = kind === 'audio' || !!m?.hasAudio, pic = ops.hasPicture(kind)
  const tabs: { v: Tab; label: string }[] = pic ? [{ v: 'look', label: m?.type === 'image' ? 'Image' : 'Video' }, { v: 'colour', label: 'Colour' }, { v: 'motion', label: 'Motion' }, ...(sound ? [{ v: 'sound' as Tab, label: 'Sound' }] : []), ...(m?.type === 'video' ? [{ v: 'speed' as Tab, label: 'Speed' }] : [])]
    : kind === 'audio' ? [{ v: 'sound', label: 'Sound' }, { v: 'speed', label: 'Speed' }] : kind === 'title' ? [{ v: 'text', label: 'Text' }, { v: 'look', label: 'Place' }, { v: 'motion', label: 'Motion' }] : kind === 'shape' ? [{ v: 'look', label: 'Shape' }, { v: 'motion', label: 'Motion' }] : [{ v: 'colour', label: 'Colour' }]
  const [want, setWant] = useState<Tab | undefined>(lastTab[kind]), tab: Tab = want && tabs.some((t) => t.v === want) ? want : tabs[0].v
  const same = found.every((x) => x.kind === kind), name = kind === 'title' ? (item as Title).text.split('\n')[0] : kind === 'shape' ? SHAPES.find((s) => s.id === (item as Shape).kind)?.name : kind === 'effect' ? (item as { name?: string }).name ?? 'Changes everything below it' : m?.name ?? 'The file is missing'
  const off = !!(item as Clip).off
  return (
    <div className="insp">
      <Head title={found.length > 1 ? `${found.length} ${same ? NAMES[kind][1] : 'items'}` : NAMES[kind][0]} sub={found.length > 1 ? 'Changes go to all of them' : name}><Btn small kind="line" on={!off} title={off ? 'Show it again' : 'Leave it out without deleting it'} keys="V" onClick={act.toggleOff}>{off ? 'Off' : 'On'}</Btn></Head>
      {tabs.length > 1 && <Seg value={tab} onChange={(v) => { lastTab[kind] = v; setWant(v) }} items={tabs} />}
      <div className="insp-b" key={tab}>
        {tab === 'text' && <TextFields i={item as Title} />}
        {tab === 'look' && pic && <PictureFields i={item as Clip} m={m} kind={kind} />}
        {tab === 'look' && kind === 'shape' && <ShapeFields i={item as Shape} />}
        {tab === 'look' && kind === 'title' && <><Place i={item} kind={kind} /></>}
        {tab === 'colour' && <ColourFields i={item as Clip} m={m} kind={kind} />}
        {tab === 'motion' && <MotionFields i={item as Clip} kind={kind} />}
        {tab === 'sound' && <SoundFields i={item as AudioClip} kind={kind} />}
        {tab === 'speed' && <SpeedFields i={item as Clip} m={m} />}
        {(tab === 'look' || tab === 'text' || (tab === 'sound' && kind === 'audio') || kind === 'effect') && found.length === 1 && <TimeFields f={f} />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- helpers

/** Changes a value of every selected item. A drag is one step. */
const put = (label: string, x: object | ((i: any, k: ops.Kind) => object), key?: string) => act.setAll(label, (i, k) => clean({ ...i, ...(typeof x === 'function' ? x(i, k) : x) }), key)
const clean = (o: any) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o }

/** A slider for something that can have keyframes. */
function Keyed({ i, prop, label, value, min, max, step, digits, unit, scale, from, reset }: { i: any; prop: string; label: string; value: number; min: number; max: number; step?: number; digits?: number; unit?: string; scale?: number; from?: number; reset: number }) {
  const t = useTime(true), fps = exactFps(useStore((s) => s.project.fps)), keys = i.keys?.[prop] as { t: number; v: number; e?: Ease }[] | undefined, at = clamp(t - i.start, 0, Infinity), here = !!keys?.some((k) => Math.abs(k.t - at) < 0.5 / fps)
  const len = 'out' in i ? durationOf(i) : i.end - i.start, inside = t >= i.start - 1e-4 && t <= i.start + len + 1e-4
  const now = keys?.length ? keyValue(keys, at, value) : value
  const change = (v: number, g: number) => { if (keys?.length && !inside) { toast('Move the playhead over the clip to set a keyframe.'); return } act.setAll(label, (x) => setProp(x, prop, v, live.player.time, fps), `${prop}${g}`) }
  const flip = () => {
    if (!inside) { toast('Move the playhead over the clip first.'); return }
    if (live.player.playing) live.player.pause()
    act.setAll(here ? 'Remove keyframe' : 'Keyframe', (x) => {
      const u = clamp(live.player.time - x.start, 0, Infinity)
      if (!here) return { ...x, keys: ops.setKey(x, prop, u, keyValue(x.keys?.[prop], u, x[prop] ?? reset), fps) }
      const last = x.keys?.[prop]?.length === 1 ? { [prop]: x.keys[prop][0].v } : {}
      return clean({ ...x, ...last, keys: ops.dropKey(x.keys, prop, u, fps) })
    })
  }
  const cur = keys?.find((k) => Math.abs(k.t - at) < 0.5 / fps)
  return (
    <>
      <Slider label={label} value={now} min={min} max={max} step={step} digits={digits} unit={unit} scale={scale} from={from} reset={reset} onChange={change} extra={<KeyBtn on={!!keys?.length} here={here} onClick={flip} />} />
      {!!keys?.length && (
        <div className="keyrow">
          <Btn kind="icon" small title="Previous keyframe" disabled={!keys.some((k) => k.t < at - 0.5 / fps)} onClick={() => { const k = keys.findLast((x) => x.t < at - 0.5 / fps); if (k) live.player.seek(i.start + k.t) }}><ArrowLeft size={12} /></Btn>
          <Btn kind="icon" small title="Next keyframe" disabled={!keys.some((k) => k.t > at + 0.5 / fps)} onClick={() => { const k = keys.find((x) => x.t > at + 0.5 / fps); if (k) live.player.seek(i.start + k.t) }}><ArrowRight size={12} /></Btn>
          {cur ? <Select value={cur.e ?? 'inOut'} onChange={(e) => act.setAll('Keyframe curve', (x) => ({ ...x, keys: { ...x.keys, [prop]: (x.keys?.[prop] ?? []).map((k: any) => (Math.abs(k.t - (live.player.time - x.start)) < 0.5 / fps ? { ...k, e } : k)) } }))} items={EASES} /> : <span className="dim">{keys.length} {keys.length === 1 ? 'keyframe' : 'keyframes'}</span>}
          <Btn kind="icon" small title="Remove all of these keyframes" onClick={() => act.setAll('Remove keyframes', (x) => { const { [prop]: gone, ...rest } = x.keys ?? {}; void gone; return clean({ ...x, [prop]: now, keys: Object.keys(rest).length ? rest : undefined }) })}><X size={12} /></Btn>
        </div>
      )}
    </>
  )
}
const EASES: { v: Ease; label: string }[] = [{ v: 'inOut', label: 'Smooth' }, { v: 'linear', label: 'Even' }, { v: 'in', label: 'Speeds up' }, { v: 'out', label: 'Slows down' }, { v: 'hold', label: 'Jump' }]

// ---------------------------------------------------------------- place on the picture

function align(where: 'l' | 'cx' | 'r' | 't' | 'cy' | 'b') {
  const s = get(), t = live.player.time, { width: W, height: H } = s.project
  act.setAll('Align', (i, kind) => {
    const at = clamp(t, i.start, ops.spanOf(kind, i)[1] - 0.001), b = boxOf(s.project, kind, i, s.media, at, W, H)
    if (!b) return i
    const m = ops.hasPicture(kind) ? 0 : 0.05, turned = Math.abs(Math.round(b.rot / 90)) % 2 === 1, w = turned ? b.h : b.w, h = turned ? b.w : b.h
    const to = where === 'l' ? W * m + w / 2 : where === 'r' ? W * (1 - m) - w / 2 : where === 't' ? H * m + h / 2 : where === 'b' ? H * (1 - m) - h / 2 : where === 'cx' ? W / 2 : H / 2, x = where === 'l' || where === 'r' || where === 'cx'
    const pl = placementAt(i, at - i.start)
    return setProp(i, x ? 'x' : 'y', Math.round(((x ? pl.x + (to - b.x) / W : pl.y + (to - b.y) / H)) * 1e4) / 1e4, at, exactFps(s.project.fps))
  })
}
function Place({ i, kind }: { i: any; kind: ops.Kind }) {
  const reset = () => put('Reset place', (x) => { const keys = { ...x.keys }; for (const k of ['x', 'y', 'scale', 'rotation', 'opacity']) delete keys[k]; return { x: kind === 'title' || kind === 'shape' ? 0.5 : undefined, y: kind === 'title' || kind === 'shape' ? 0.5 : undefined, scale: undefined, rotation: undefined, opacity: undefined, flipX: undefined, flipY: undefined, keys: Object.keys(keys).length ? keys : undefined } })
  return (
    <Section title="Place and size" reset={reset}>
      <Keyed i={i} prop="scale" label="Size" value={i.scale ?? 1} min={0.05} max={4} step={0.01} scale={100} unit="%" from={1} reset={1} />
      <Keyed i={i} prop="x" label="Left, right" value={i.x ?? 0.5} min={-0.25} max={1.25} step={0.001} scale={100} digits={1} unit="%" from={0.5} reset={0.5} />
      <Keyed i={i} prop="y" label="Up, down" value={i.y ?? 0.5} min={-0.25} max={1.25} step={0.001} scale={100} digits={1} unit="%" from={0.5} reset={0.5} />
      <Keyed i={i} prop="rotation" label="Turn" value={i.rotation ?? 0} min={-180} max={180} step={1} digits={1} unit="°" reset={0} />
      <Keyed i={i} prop="opacity" label="Opacity" value={i.opacity ?? 1} min={0} max={1} step={0.01} scale={100} unit="%" reset={1} />
      <div className="btns icons">
        <Btn kind="icon" title="To the left edge" onClick={() => align('l')}><AlignStartVertical size={15} /></Btn><Btn kind="icon" title="Centre sideways" onClick={() => align('cx')}><AlignCenterVertical size={15} /></Btn><Btn kind="icon" title="To the right edge" onClick={() => align('r')}><AlignEndVertical size={15} /></Btn>
        <Btn kind="icon" title="To the top" onClick={() => align('t')}><AlignStartHorizontal size={15} /></Btn><Btn kind="icon" title="Centre up and down" onClick={() => align('cy')}><AlignCenterHorizontal size={15} /></Btn><Btn kind="icon" title="To the bottom" onClick={() => align('b')}><AlignEndHorizontal size={15} /></Btn>
        {ops.hasPicture(kind) && <><i className="sep" /><Btn kind="icon" title="Mirror" on={!!i.flipX} onClick={() => put('Mirror', { flipX: !i.flipX || undefined })}><FlipHorizontal2 size={15} /></Btn><Btn kind="icon" title="Turn upside down" on={!!i.flipY} onClick={() => put('Flip', { flipY: !i.flipY || undefined })}><FlipVertical2 size={15} /></Btn></>}
      </div>
    </Section>
  )
}

/** Ready-made places for a picture in the picture. */
const LAYOUTS: { id: string; name: string; box: [number, number, number, number] }[] = [
  { id: 'full', name: 'Full', box: [0, 0, 1, 1] }, { id: 'left', name: 'Left half', box: [0, 0, 0.5, 1] }, { id: 'right', name: 'Right half', box: [0.5, 0, 0.5, 1] }, { id: 'top', name: 'Top half', box: [0, 0, 1, 0.5] }, { id: 'bottom', name: 'Bottom half', box: [0, 0.5, 1, 0.5] },
  { id: 'tl', name: 'Top left', box: [0.03, 0.03, 0.3, 0.3] }, { id: 'tr', name: 'Top right', box: [0.67, 0.03, 0.3, 0.3] }, { id: 'bl', name: 'Bottom left', box: [0.03, 0.67, 0.3, 0.3] }, { id: 'br', name: 'Bottom right', box: [0.67, 0.67, 0.3, 0.3] }, { id: 'mid', name: 'Middle', box: [0.2, 0.2, 0.6, 0.6] },
]
function layout(b: [number, number, number, number]) {
  const s = get(), { width: W, height: H } = s.project
  act.setAll('Layout', (i, kind) => {
    const m = ops.hasPicture(kind) ? s.media[i.mediaId] : null
    if (!m?.width || !m.height) return i
    const [x, y, w, h] = b, want = (w * W) / (h * H), have = m.width / m.height, n = { ...i, x: x + w / 2, y: y + h / 2 }
    for (const k of ['crop', 'scale', 'rotation', 'fit', 'keys'] as const) delete n[k]
    if (w === 1 && h === 1) { delete n.x; delete n.y; return n }
    n.crop = have > want ? { l: (1 - want / have) / 2, r: (1 - want / have) / 2, t: 0, b: 0 } : { l: 0, r: 0, t: (1 - have / want) / 2, b: (1 - have / want) / 2 }
    const [fw] = fittedSize(n, m.width, m.height, W, H)
    n.scale = Math.round(((w * W) / fw) * 1e4) / 1e4
    return n
  })
}

function PictureFields({ i, m, kind }: { i: Clip; m?: MediaItem; kind: ops.Kind }) {
  const ar = useStore((s) => s.project.width / s.project.height), fits = m?.width && m.height ? Math.abs(m.width / m.height - ar) < 0.01 : true, d = durationOf(i)
  const mask = i.mask, setMask = (x: object, k?: string) => put('Mask', (c) => ({ mask: { ...(c.mask ?? { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.6, h: 0.8, feather: 0 }), ...x } }), k)
  return (
    <>
      <Place i={i} kind={kind} />
      <Section title="Frame">
        <Seg label="Fill" value={i.fit ?? 'fit'} onChange={(fit) => put('Fit', { fit: fit === 'fit' ? undefined : fit })} items={[{ v: 'fit', label: 'Whole' }, { v: 'fill', label: 'Fill' }, { v: 'stretch', label: 'Stretch' }]} />
        {kind === 'clip' && (!fits || (i.scale ?? 1) < 1 || i.crop) && (i.fit ?? 'fit') === 'fit' && <><Seg label="Behind" value={i.backdrop ?? 'none'} onChange={(backdrop) => put('Background', { backdrop: backdrop === 'none' ? undefined : backdrop })} items={[{ v: 'none', label: 'Plain' }, { v: 'blur', label: 'Blurred' }, { v: 'color', label: 'Colour' }]} />{i.backdrop === 'color' && <ColorField label="Colour" value={i.backdropColor ?? '#000000'} onChange={(v, g) => put('Background', { backdropColor: v }, `bc${g}`)} />}</>}
        <div className="layouts">{LAYOUTS.map((l) => <button type="button" key={l.id} aria-label={l.name} data-tip={l.name} onClick={() => layout(l.box)}><i style={{ left: `${l.box[0] * 100}%`, top: `${l.box[1] * 100}%`, width: `${l.box[2] * 100}%`, height: `${l.box[3] * 100}%` }} /></button>)}</div>
        <div className="btns"><Btn small kind="line" onClick={() => { const t = live.player.time; if (t < i.start || t >= endOf(i)) live.player.seek(i.start); set({ cropping: i.id }) }}><Crop size={13} />Crop</Btn>{i.crop && <Btn small kind="line" onClick={() => put('Remove crop', { crop: undefined })}>Remove crop</Btn>}</div>
      </Section>
      <Section title="Fades"><Slider label="Fade in" value={i.fadeIn} min={0} max={Math.min(5, d)} step={0.05} digits={2} unit="s" reset={0} onChange={(v, g) => put('Fade in', { fadeIn: v }, `fi${g}`)} /><Slider label="Fade out" value={i.fadeOut} min={0} max={Math.min(5, d)} step={0.05} digits={2} unit="s" reset={0} onChange={(v, g) => put('Fade out', { fadeOut: v }, `fo${g}`)} /></Section>
      <Section title="Style" start={!!(i.radius || i.borderWidth || i.shadow || i.blend)} reset={(i.radius || i.borderWidth || i.shadow || i.blend) ? () => put('Reset style', { radius: undefined, borderWidth: undefined, borderColor: undefined, shadow: undefined, blend: undefined }) : false}>
        <Slider label="Corners" value={i.radius ?? 0} min={0} max={1} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => put('Corners', { radius: v || undefined }, `ra${g}`)} />
        <Slider label="Border" value={i.borderWidth ?? 0} min={0} max={0.05} step={0.001} scale={1000} reset={0} onChange={(v, g) => put('Border', { borderWidth: v || undefined }, `bw${g}`)} />
        {!!i.borderWidth && <ColorField label="Border colour" value={i.borderColor ?? '#ffffff'} onChange={(v, g) => put('Border colour', { borderColor: v }, `bo${g}`)} />}
        <Slider label="Shadow" value={i.shadow ?? 0} min={0} max={1} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => put('Shadow', { shadow: v || undefined }, `sh${g}`)} />
        <Select label="Blend" value={i.blend ?? 'normal'} onChange={(b) => put('Blend', { blend: b === 'normal' ? undefined : b })} items={BLENDS.map((b) => ({ v: b, label: b === 'lighter' ? 'Add' : b[0].toUpperCase() + b.slice(1).replace('-', ' ') }))} />
      </Section>
      <Section title="Mask" start={!!mask} reset={mask && (() => put('Remove mask', { mask: undefined }))}>
        <Seg value={mask?.shape ?? 'none'} onChange={(v) => (v === 'none' ? put('Remove mask', { mask: undefined }) : setMask({ shape: v }))} items={[{ v: 'none', label: 'None' }, { v: 'rect', label: 'Box' }, { v: 'ellipse', label: 'Oval' }, { v: 'linear', label: 'Half' }, { v: 'heart', label: 'Heart' }, { v: 'star', label: 'Star' }] as { v: any; label: string }[]} />
        {mask && <>
          <Slider label="Left, right" value={mask.x} min={0} max={1} step={0.005} scale={100} digits={1} unit="%" from={0.5} reset={0.5} onChange={(v, g) => setMask({ x: v }, `mx${g}`)} /><Slider label="Up, down" value={mask.y} min={0} max={1} step={0.005} scale={100} digits={1} unit="%" from={0.5} reset={0.5} onChange={(v, g) => setMask({ y: v }, `my${g}`)} />
          {mask.shape !== 'linear' && <><Slider label="Width" value={mask.w} min={0.02} max={1.5} step={0.005} scale={100} unit="%" onChange={(v, g) => setMask({ w: v }, `mw${g}`)} /><Slider label="Height" value={mask.h} min={0.02} max={1.5} step={0.005} scale={100} unit="%" onChange={(v, g) => setMask({ h: v }, `mh${g}`)} /></>}
          <Slider label="Turn" value={mask.rotation ?? 0} min={-180} max={180} unit="°" reset={0} onChange={(v, g) => setMask({ rotation: v || undefined }, `mr${g}`)} /><Slider label="Soft edge" value={mask.feather} min={0} max={1} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => setMask({ feather: v }, `mf${g}`)} />
          <Toggle label="Inside out" value={!!mask.invert} onChange={(v) => setMask({ invert: v || undefined })} />
        </>}
      </Section>
      {m?.type !== 'audio' && <ChromaFields i={i} m={m} />}
    </>
  )
}

// ---------------------------------------------------------------- reading the picture of a file

async function pixelsOf(i: Clip, m: MediaItem): Promise<Uint8ClampedArray | null> {
  const img = new Image()
  const t = clamp(sourceTime(i, clamp(live.player.time - i.start, 0, durationOf(i) - 0.01)), 0, m.duration ?? 0)
  img.src = m.type === 'image' ? `/api/media/${m.id}/poster` : `/api/media/${m.id}/thumb/${Math.floor(t / (m.thumbStep ?? 1))}`
  try { await img.decode() } catch { return null }
  const c = document.createElement('canvas'); c.width = 96; c.height = 54
  const g = c.getContext('2d') as CanvasRenderingContext2D; g.drawImage(img, 0, 0, 96, 54)
  return g.getImageData(0, 0, 96, 54).data
}
/** The colour that fills most of the edge: that is the screen behind a person. */
async function screenColour(i: Clip, m: MediaItem): Promise<string> {
  const d = await pixelsOf(i, m), votes = new Map<number, { n: number; r: number; g: number; b: number }>()
  if (!d) return '#00b140'
  for (let y = 0; y < 54; y++) for (let x = 0; x < 96; x++) {
    if (x > 8 && x < 88 && y > 7) continue
    const o = (y * 96 + x) * 4, r = d[o], g = d[o + 1], b = d[o + 2], sat = Math.max(r, g, b) - Math.min(r, g, b)
    if (sat < 40) continue
    const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5), v = votes.get(k) ?? { n: 0, r: 0, g: 0, b: 0 }
    v.n++; v.r += r; v.g += g; v.b += b; votes.set(k, v)
  }
  const best = [...votes.values()].sort((a, b) => b.n - a.n)[0]
  if (!best || best.n < 40) return '#00b140'
  return `#${[best.r, best.g, best.b].map((v) => Math.round(v / best.n).toString(16).padStart(2, '0')).join('')}`
}
function ChromaFields({ i, m }: { i: Clip; m?: MediaItem }) {
  const c = i.chroma, up = (x: object, k?: string) => put('Green screen', (o) => ({ chroma: { ...(o.chroma ?? { color: '#00b140', similarity: 0.35, smoothness: 0.25, spill: 0.5 }), ...x } }), k)
  const find = async () => { if (m) up({ color: await screenColour(i, m) }) }
  return (
    <Section title="Green screen" start={!!c}>
      <Toggle label="Take out one colour" value={!!c} onChange={(v) => (v ? find() : put('Green screen off', { chroma: undefined }))} />
      {c && <><ColorField label="Colour" value={c.color} onChange={(v, g) => up({ color: v }, `cc${g}`)} extra={<Btn small kind="line" title="Look at the edges of the picture" onClick={find}>Find it</Btn>} />
        <Slider label="How much" value={c.similarity} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(v, g) => up({ similarity: v }, `cs${g}`)} /><Slider label="Soft edge" value={c.smoothness} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(v, g) => up({ smoothness: v }, `cm${g}`)} /><Slider label="Remove glow" value={c.spill} min={0} max={1} step={0.01} scale={100} unit="%" onChange={(v, g) => up({ spill: v }, `cp${g}`)} title="Takes the reflection of the screen off hair and shoulders" /></>}
    </Section>
  )
}

// ---------------------------------------------------------------- colour

const LIGHT: [keyof Grade, string][] = [['exposure', 'Exposure'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['whites', 'Whites'], ['blacks', 'Blacks'], ['fade', 'Faded blacks']]
const TINTS: [keyof Grade, string][] = [['temperature', 'Warmth'], ['tint', 'Tint'], ['saturation', 'Saturation'], ['vibrance', 'Vibrance'], ['hue', 'Hue']]
/** Balances light and colour of one picture. */
async function autoColour(i: Clip, m: MediaItem) {
  const d = await pixelsOf(i, m)
  if (!d) return
  const ys: number[] = []
  let r = 0, g = 0, b = 0, n = 0
  for (let o = 0; o < d.length; o += 4) { const y = 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2]; ys.push(y / 255); if (y > 30 && y < 230 && Math.max(d[o], d[o + 1], d[o + 2]) - Math.min(d[o], d[o + 1], d[o + 2]) < 90) { r += d[o]; g += d[o + 1]; b += d[o + 2]; n++ } }
  ys.sort((x, y) => x - y)
  const lo = ys[Math.floor(ys.length * 0.02)], hi = ys[Math.floor(ys.length * 0.98)], mid = ys[ys.length >> 1], span = hi - lo, grade: Grade = {}
  const R = (v: number) => Math.round(clamp(v, -45, 45))
  grade.exposure = R((0.46 - mid) * 60); grade.contrast = R((0.86 - span) * 60); grade.vibrance = 14
  if (lo > 0.08) grade.blacks = R(-(lo - 0.04) * 160)
  if (hi < 0.9) grade.whites = R((0.94 - hi) * 90)
  if (n > 200) { const k = (r + g + b) / 3 / n; grade.temperature = R(((b - r) / n / k) * 45); grade.tint = R(((g - (r + b) / 2) / n / k) * 45) }
  put('Automatic colour', (x) => ({ grade: clean({ ...x.grade, ...grade }) }))
}
function ColourFields({ i, m, kind }: { i: Clip; m?: MediaItem; kind: ops.Kind }) {
  const g = i.grade ?? {}, look = i.look, change = (k: keyof Grade, v: number, ge: number) => put('Colour', (x) => { const n = { ...x.grade, [k]: v || undefined }; clean(n); return { grade: Object.keys(n).length ? n : kind === 'effect' ? {} : undefined } }, `g${k}${ge}`)
  const rows = (l: [keyof Grade, string][]) => l.map(([k, label]) => <Slider key={k} label={label} value={(g[k] as number | undefined) ?? 0} min={k === 'fade' ? 0 : k === 'hue' ? -180 : -100} max={k === 'hue' ? 180 : 100} reset={0} onChange={(v, ge) => change(k, v, ge)} />)
  const any = Object.keys(g).length > 0
  return (
    <>
      {m && <div className="btns pad"><Btn small kind="line" onClick={() => autoColour(i, m)}><Wand2 size={13} />Automatic</Btn>{any && <Btn small kind="line" onClick={() => put('Reset colour', { grade: kind === 'effect' ? {} : undefined })}>Reset</Btn>}</div>}
      <Section title="Look" extra={<Btn small kind="line" onClick={() => set({ panel: 'looks' })}>{look ? 'Change' : 'Choose'}</Btn>}>
        {look ? <><p className="named">{look.id.startsWith('lut:') ? 'Your LUT' : LOOKS.find((l) => l.id === look.id)?.name}<Btn small kind="icon" title="Remove look" onClick={() => put('Remove look', { look: undefined })}><X size={12} /></Btn></p><Slider label="Strength" value={look.amount} min={0} max={1} step={0.01} scale={100} unit="%" reset={1} onChange={(v, ge) => put('Strength of the look', (x) => (x.look ? { look: { ...x.look, amount: v } } : {}), `la${ge}`)} /></> : <p className="hint">No look.</p>}
      </Section>
      <Section title="Light">{rows(LIGHT)}</Section>
      <Section title="Colour">{rows(TINTS)}</Section>
      <Section title="Curves" start={!!(g.curve || g.curveR || g.curveG || g.curveB)}><Curves g={g} change={(k, v, ge) => put('Curves', (x) => { const n = { ...x.grade, [k]: v }; clean(n); return { grade: n } }, `cu${k}${ge}`)} /></Section>
      <FxList i={i} />
      {kind === 'effect' && <Section title="Strength"><Slider label="Opacity" value={i.opacity ?? 1} min={0} max={1} step={0.01} scale={100} unit="%" reset={1} onChange={(v, ge) => put('Opacity', { opacity: v }, `eo${ge}`)} /><Slider label="Fade in" value={i.fadeIn ?? 0} min={0} max={5} step={0.05} digits={2} unit="s" reset={0} onChange={(v, ge) => put('Fade in', { fadeIn: v || undefined }, `ei${ge}`)} /><Slider label="Fade out" value={i.fadeOut ?? 0} min={0} max={5} step={0.05} digits={2} unit="s" reset={0} onChange={(v, ge) => put('Fade out', { fadeOut: v || undefined }, `eu${ge}`)} /></Section>}
    </>
  )
}
function FxList({ i }: { i: Clip }) {
  const fx = i.fx ?? []
  return (
    <Section title="Effects" extra={<Drop title="Add an effect" kind="icon" items={() => [...new Set(FX.map((f) => f.group))].map((g) => ({ label: g, sub: FX.filter((f) => f.group === g).map((f) => ({ label: f.name, checked: fx.some((x) => x.type === f.id), run: () => put('Add effect', (x) => ({ fx: [...(x.fx ?? []).filter((y: any) => y.type !== f.id), { type: f.id, amount: f.start }] })) })) }))}><Plus size={14} /></Drop>}>
      {!fx.length && <p className="hint">No effects.</p>}
      {fx.map((f) => <Slider key={f.type} label={FX.find((x) => x.id === f.type)?.name ?? f.type} value={f.amount} min={0} max={1} step={0.01} scale={100} unit="%" reset={FX.find((x) => x.id === f.type)?.start} onChange={(v, g) => put('Effect', (x) => ({ fx: (x.fx ?? []).map((y: any) => (y.type === f.type ? { ...y, amount: v } : y)) }), `fx${f.type}${g}`)} extra={<Btn small kind="icon" title="Remove" onClick={() => put('Remove effect', (x) => { const n = (x.fx ?? []).filter((y: any) => y.type !== f.type); return { fx: n.length ? n : undefined } })}><X size={12} /></Btn>} />)}
    </Section>
  )
}

const CHANNELS = [['curve', 'All', '#e8e4dc'], ['curveR', 'Red', '#ff6a5a'], ['curveG', 'Green', '#5fcf7a'], ['curveB', 'Blue', '#6aa0ff']] as const
function Curves({ g, change }: { g: Grade; change: (k: 'curve' | 'curveR' | 'curveG' | 'curveB', v: CurvePoint[] | undefined, gesture: number) => void }) {
  const [ch, setCh] = useState<(typeof CHANNELS)[number][0]>('curve'), svg = useRef<SVGSVGElement>(null), S = 200
  const pts = g[ch] ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }], latest = useRef(pts)
  latest.current = pts
  const line = (p: CurvePoint[] | undefined) => { const f = curveFn(p); let d = ''; for (let n = 0; n <= 50; n++) { const x = n / 50, y = clamp(f ? f(x) : x, 0, 1); d += `${n ? 'L' : 'M'}${x * S} ${(1 - y) * S}` } return d }
  const grab = useRef(-1)
  const at = (e: { clientX: number; clientY: number }) => { const r = (svg.current as SVGSVGElement).getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp(1 - (e.clientY - r.top) / r.height, 0, 1) } }
  const drag = useDrag({
    start: (e) => {
      const p = at(e), l = [...latest.current], ge = newGesture(), near = l.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.07)
      if (near >= 0) { grab.current = near; return { l, ge } }
      const n = l.findIndex((q) => q.x > p.x), k = n < 0 ? l.length : n
      if ((l[k - 1] && p.x - l[k - 1].x < 0.02) || (l[k] && l[k].x - p.x < 0.02)) return false
      l.splice(k, 0, p); grab.current = k; change(ch, l, ge)
      return { l, ge }
    },
    move: (_x, _y, e, c) => { const p = at(e), k = grab.current, l = [...c.l], a = k === 0 ? 0 : l[k - 1].x + 0.02, b = k === l.length - 1 ? 1 : l[k + 1].x - 0.02; l[k] = { x: clamp(p.x, a, b), y: p.y }; change(ch, l, c.ge) },
  })
  return (
    <div className="curves">
      <Seg value={ch} onChange={setCh} items={CHANNELS.map(([v, label]) => ({ v, label }))} />
      <svg ref={svg} viewBox={`0 0 ${S} ${S}`} onPointerDown={drag} onDoubleClick={(e) => { const p = at(e), k = pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.07); if (k > 0 && k < pts.length - 1) change(ch, pts.filter((_, n) => n !== k), newGesture()) }}>
        {[1, 2, 3].map((n) => <path key={n} className="grid" d={`M${(n * S) / 4} 0V${S}M0 ${(n * S) / 4}H${S}`} />)}<path className="grid" d={`M0 ${S}L${S} 0`} />
        {CHANNELS.map(([k, , c]) => (k !== ch && g[k] ? <path key={k} d={line(g[k])} stroke={c} opacity={0.35} fill="none" /> : null))}
        <path d={line(g[ch])} stroke={CHANNELS.find((c) => c[0] === ch)?.[2]} strokeWidth={2} fill="none" />
        {pts.map((p, n) => <circle key={n} cx={p.x * S} cy={(1 - p.y) * S} r={5} />)}
      </svg>
      <p className="hint">Click to add a point, double-click to remove it.{g[ch] && <button type="button" className="linkish" onClick={() => change(ch, undefined, newGesture())}>Reset</button>}</p>
    </div>
  )
}

// ---------------------------------------------------------------- motion

function MotionFields({ i, kind }: { i: Clip; kind: ops.Kind }) {
  const len = kind === 'title' || kind === 'shape' ? (i as unknown as Title).end - i.start : durationOf(i), text = kind === 'title'
  const pick = (k: 'animIn' | 'animOut' | 'animLoop', label: string, defs: AnimDef[], max: number) => {
    const a = i[k]
    return (
      <Section title={label}>
        <div className="chips"><button type="button" className={a ? '' : 'on'} onClick={() => put(label, { [k]: undefined })}>None</button>{defs.filter((d) => text || !d.text).map((d) => <button type="button" key={d.id} className={a?.type === d.id ? 'on' : ''} onClick={() => { put(label, (x) => ({ [k]: { type: d.id, duration: x[k]?.duration ?? (k === 'animLoop' ? 1.5 : d.text ? 0.9 : 0.5) } })); show(k) }}>{d.name}</button>)}</div>
        {a && <Slider label={k === 'animLoop' ? 'One round' : 'Length'} value={a.duration} min={0.1} max={max} step={0.05} digits={2} unit="s" onChange={(v, g) => put('Length', (x) => (x[k] ? { [k]: { ...x[k], duration: v } } : {}), `${k}${g}`)} />}
      </Section>
    )
  }
  /** Plays the part that was just changed. */
  const show = (k: string) => { const end = i.start + len; live.player.seek(k === 'animOut' ? Math.max(i.start, end - 1.2) : i.start, true); if (!live.player.playing) live.player.play() }
  const ken = (a: number, b: number, x0 = 0.5, x1 = 0.5) => put('Slow camera move', (x) => { const d = durationOf(x), keys = { ...x.keys, scale: [{ t: 0, v: a, e: 'linear' as Ease }, { t: d, v: b }] }; if (x0 !== x1) (keys as any).x = [{ t: 0, v: x0, e: 'linear' }, { t: d, v: x1 }]; else delete (keys as any).x; return { keys, fit: x.fit ?? 'fill' } })
  return (
    <>
      {ops.hasPicture(kind) && <Section title="Slow camera move"><div className="chips"><button type="button" className={i.keys?.scale ? '' : 'on'} onClick={() => put('No camera move', (x) => { const { scale, x: xx, ...r } = x.keys ?? {}; void scale; void xx; return { keys: Object.keys(r).length ? r : undefined } })}>None</button><button type="button" onClick={() => ken(1, 1.18)}>Move in</button><button type="button" onClick={() => ken(1.18, 1)}>Move out</button><button type="button" onClick={() => ken(1.16, 1.16, 0.56, 0.44)}>Pan right</button><button type="button" onClick={() => ken(1.16, 1.16, 0.44, 0.56)}>Pan left</button></div></Section>}
      {pick('animIn', 'Comes in', ANIMS_IN, Math.max(0.2, Math.min(4, len)))}
      {pick('animOut', 'Goes out', ANIMS_OUT, Math.max(0.2, Math.min(4, len)))}
      {pick('animLoop', 'All the time', ANIMS_LOOP, 6)}
    </>
  )
}

// ---------------------------------------------------------------- sound

function SoundFields({ i, kind }: { i: AudioClip; kind: ops.Kind }) {
  const d = durationOf(i), slide = (label: string, k: string, max = 1) => <Slider label={label} value={((i as any)[k] as number | undefined) ?? 0} min={0} max={max} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => put(label, { [k]: v || undefined }, `${k}${g}`)} />
  const eq = (label: string, k: 'eqLow' | 'eqMid' | 'eqHigh') => <Slider label={label} value={i[k] ?? 0} min={-18} max={18} step={0.5} digits={1} unit="dB" reset={0} onChange={(v, g) => put(label, { [k]: v || undefined }, `${k}${g}`)} />
  return (
    <>
      <Section title="Volume">
        <Keyed i={i} prop="volume" label="Volume" value={i.volume} min={0} max={2} step={0.01} scale={100} unit="%" from={0} reset={1} />
        <Slider label="Fade in" value={i.fadeIn} min={0} max={Math.min(kind === 'audio' ? 15 : 5, d)} step={0.05} digits={2} unit="s" reset={0} onChange={(v, g) => put('Fade in', { fadeIn: v }, `fi${g}`)} /><Slider label="Fade out" value={i.fadeOut} min={0} max={Math.min(kind === 'audio' ? 15 : 5, d)} step={0.05} digits={2} unit="s" reset={0} onChange={(v, g) => put('Fade out', { fadeOut: v }, `fo${g}`)} />
        {kind !== 'audio' && !!(i.fadeIn || i.fadeOut) && <p className="hint">Fades change picture and sound together.</p>}
        <Slider label="Gain" value={i.gain ?? 0} min={-24} max={24} step={0.5} digits={1} unit="dB" reset={0} onChange={(v, g) => put('Gain', { gain: v || undefined }, `ga${g}`)} />
        <Keyed i={i} prop="pan" label="Left, right" value={i.pan ?? 0} min={-1} max={1} step={0.01} scale={100} reset={0} />
        <Toggle label="Mute" value={!!i.muted} onChange={(v) => put('Mute', { muted: v || undefined })} />
        <div className="btns"><Btn small kind="line" onClick={() => act.matchLoudness()}>Match loudness</Btn>{kind !== 'audio' && <Btn small kind="line" onClick={act.detach}>Detach sound</Btn>}</div>
      </Section>
      {kind === 'audio' && <Section title="Music under speech"><Seg label="This is" value={i.role ?? 'voice'} onChange={(role) => put('Kind of sound', { role })} items={[{ v: 'voice', label: 'Speech' }, { v: 'music', label: 'Music' }, { v: 'sfx', label: 'Effect' }]} />{slide('Get quieter', 'duck')}<p className="hint">When somebody speaks in another clip, this sound gets quieter by itself.</p></Section>}
      <Section title="Voice">{slide('Make clearer', 'enhance')}{slide('Less noise', 'denoise')}</Section>
      <Section title="Tone" start={!!(i.eqLow || i.eqMid || i.eqHigh || i.reverb)} reset={(i.eqLow || i.eqMid || i.eqHigh || i.reverb) ? () => put('Reset tone', { eqLow: undefined, eqMid: undefined, eqHigh: undefined, reverb: undefined }) : false}>
        {eq('Bass', 'eqLow')}{eq('Middle', 'eqMid')}{eq('Treble', 'eqHigh')}{slide('Room', 'reverb')}
        <div className="chips">{([['Phone', { eqLow: -18, eqMid: 8, eqHigh: -14 }], ['Radio', { eqLow: 3, eqMid: 2, eqHigh: 4, enhance: 0.6 }], ['Bass', { eqLow: 8, eqMid: undefined, eqHigh: undefined }], ['Hall', { reverb: 0.6 }]] as [string, object][]).map(([n, x]) => <button type="button" key={n} onClick={() => put(n, x)}>{n}</button>)}</div>
      </Section>
    </>
  )
}

// ---------------------------------------------------------------- speed

const retimeAll = (label: string, x: Partial<Clip> | ((c: Clip) => Partial<Clip>), key?: string) => { const ids = act.free(get().project, get().sel); edit(label, (p) => ids.reduce((q, id) => { const f = ops.find(q, id); return f && ops.isTimed(f.kind) && get().media[(f.item as Clip).mediaId]?.type !== 'image' ? ops.retime(q, id, typeof x === 'function' ? x(f.item as Clip) : x, act.opts()) : q }, p), { key: key && `${key}:${ids.join()}` }) }
function SpeedFields({ i, m }: { i: Clip; m?: MediaItem }) {
  const sp = speedOf(i), fps = useStore((s) => s.project.fps), slow = m?.fps && !i.speedCurve && sp < 1 && m.fps * sp < Math.min(24, fps) - 1
  return (
    <>
      <Section title="Speed" reset={!!(i.speed || i.reverse || i.speedCurve) && (() => retimeAll('Normal speed', { speed: undefined, speedCurve: undefined, reverse: undefined }))}>
        {!i.speedCurve && <Slider label="Speed" value={Math.log2(sp)} min={-3.33} max={4} step={0.001} onChange={(v, g) => { const s = 2 ** v, r = s < 2 ? Math.round(s * 20) / 20 : Math.round(s * 4) / 4; retimeAll('Speed', { speed: r === 1 ? undefined : Math.max(0.1, r) }, `sp${g}`) }} from={0} reset={0} digits={2} unit="×" shown={{ to: (v) => 2 ** v, from: (v) => Math.log2(Math.max(0.05, v)) }} />}
        <div className="row"><span className="row-l">{i.speedCurve ? 'Average' : 'Exactly'}</span><NumberField value={i.speedCurve ? (i.out - i.in) / durationOf(i) : sp} min={0.05} max={50} step={0.05} digits={2} unit="×" onChange={(v, g) => retimeAll('Speed', { speed: v === 1 ? undefined : v, speedCurve: undefined }, `sx${g}`)} title="Speed" /><span className="row-l r">Length</span><NumberField value={durationOf(i)} min={0.05} max={36000} step={0.1} digits={2} unit="s" onChange={(v, g) => retimeAll('Length', (c) => ({ speed: clamp((c.out - c.in) / v, 0.02, 50), speedCurve: undefined }), `sl${g}`)} title="Length" /></div>
        <div className="chips">{[0.25, 0.5, 1, 1.5, 2, 4, 8].map((v) => <button type="button" key={v} className={!i.speedCurve && sp === v ? 'on' : ''} onClick={() => retimeAll('Speed', { speed: v === 1 ? undefined : v, speedCurve: undefined })}>{v}×</button>)}</div>
        {slow && <p className="hint">Your video has {Math.round(m?.fps ?? 0)} pictures a second. This slow it will not look smooth.</p>}
        <Toggle label="Backwards" value={!!i.reverse} onChange={(v) => retimeAll('Backwards', { reverse: v || undefined })} />
        {m?.hasAudio && <Toggle label="Keep the voice natural" value={(i.pitch ?? 'keep') === 'keep'} onChange={(v) => put('Pitch', { pitch: v ? undefined : 'shift' })} hint="Otherwise the sound gets higher when it is faster" />}
      </Section>
      <Section title="Changing speed" start={!!i.speedCurve}>
        <div className="chips"><button type="button" className={i.speedCurve ? '' : 'on'} onClick={() => retimeAll('Even speed', { speedCurve: undefined })}>None</button>{SPEED_CURVES.map((c) => <button type="button" key={c.id} className={i.speedCurve && JSON.stringify(i.speedCurve) === JSON.stringify(c.points) ? 'on' : ''} onClick={() => retimeAll(c.name, { speedCurve: structuredClone(c.points), speed: undefined })}>{c.name}</button>)}</div>
        {i.speedCurve && <SpeedCurve pts={i.speedCurve} change={(p, g) => retimeAll('Changing speed', { speedCurve: p }, `sc${g}`)} />}
      </Section>
      {m?.type === 'video' && <div className="btns pad"><Btn small kind="line" onClick={() => act.freeze()}>Freeze this picture</Btn><Btn small kind="line" onClick={act.findScenes}>Split at its cuts</Btn></div>}
    </>
  )
}
function SpeedCurve({ pts, change }: { pts: SpeedPoint[]; change: (p: SpeedPoint[], g: number) => void }) {
  const svg = useRef<SVGSVGElement>(null), W = 260, H = 110, y = (s: number) => H / 2 - (Math.log10(s) * H) / 2.1, latest = useRef(pts)
  latest.current = pts
  const at = (e: { clientX: number; clientY: number }) => { const r = (svg.current as SVGSVGElement).getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), s: clamp(10 ** (((0.5 - (e.clientY - r.top) / r.height) * 2.1) / 1), 0.1, 10) } }
  const grab = useRef(-1)
  const drag = useDrag({
    start: (e) => {
      const p = at(e), l = [...latest.current], g = newGesture(); let near = -1
      l.forEach((q, n) => { if (Math.hypot((q.x - p.x) * W, y(q.s) - y(p.s)) < 12) near = n })
      if (near < 0) { const n = l.findIndex((q) => q.x > p.x); if (n < 1 || p.x - l[n - 1].x < 0.02 || l[n].x - p.x < 0.02) return false; l.splice(n, 0, p); near = n; change(l, g) }
      grab.current = near
      return { l, g }
    },
    move: (_a, _b, e, c) => { const p = at(e), k = grab.current, l = [...c.l], end = k === 0 ? 0 : k === l.length - 1 ? 1 : null; l[k] = { x: end ?? clamp(p.x, l[k - 1].x + 0.01, l[k + 1].x - 0.01), s: Math.abs(p.s - 1) < 0.06 ? 1 : Math.round(p.s * 100) / 100 }; change(l, c.g) },
  })
  return (
    <div className="curves speed">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} onPointerDown={drag} onDoubleClick={(e) => { const p = at(e), k = pts.findIndex((q) => Math.hypot((q.x - p.x) * W, y(q.s) - y(p.s)) < 12); if (k > 0 && k < pts.length - 1) change(pts.filter((_, n) => n !== k), newGesture()) }}>
        {[0.2, 0.5, 1, 2, 5].map((s) => <g key={s}><path className="grid" d={`M0 ${y(s)}H${W}`} /><text x={4} y={y(s) - 3}>{s}×</text></g>)}
        <path d={pts.map((p, n) => `${n ? 'L' : 'M'}${p.x * W} ${y(p.s)}`).join('')} stroke="var(--accent)" strokeWidth={2} fill="none" />
        {pts.map((p, n) => <circle key={n} cx={p.x * W} cy={y(p.s)} r={5} />)}
      </svg>
      <p className="hint">Up is faster. Click to add a point, double-click to remove it.</p>
    </div>
  )
}

// ---------------------------------------------------------------- text

function FontPick({ value, onChange }: { value: string | undefined; onChange: (v: string) => void }) {
  const [at, setAt] = useState<DOMRect | null>(null), cur = value ?? 'Inter'
  return (
    <>
      <button type="button" className="fontbtn" onClick={(e) => setAt(e.currentTarget.getBoundingClientRect())} aria-label="Font"><span style={{ fontFamily: `"${fontFace(cur, 400)}"` }}>{cur}</span><ChevronDown size={13} /></button>
      {at && <Pop at={at} close={() => setAt(null)} className="fonts">{(['Sans', 'Display', 'Serif', 'Script', 'Mono', 'Fun'] as const).map((g) => <div key={g}><h4>{g}</h4>{FONTS.filter((f) => f.group === g).map((f) => <button type="button" key={f.name} className={f.name === cur ? 'on' : ''} style={{ fontFamily: `"${fontFace(f.name, 400)}"` }} onClick={() => { onChange(f.name); setAt(null) }}>{f.name}{f.name === cur && <Check size={13} />}</button>)}</div>)}</Pop>}
    </>
  )
}
type Styled = TextStyle & { size?: number; color?: string; active?: string; mode?: string }
/** Used for texts and for the style of all captions. */
export function TextStyleFields({ v, change, caption }: { v: Styled; change: (x: object, key?: string) => void; caption?: boolean }) {
  const weights = (FONTS.find((f) => f.name === (v.font ?? 'Inter')) ?? FONTS[0]).files.map((f) => f.weight), S = (label: string, k: string, val: number, min: number, max: number, step: number, o: { scale?: number; unit?: string; reset?: number; digits?: number } = {}) => <Slider label={label} value={val} min={min} max={max} step={step} {...o} onChange={(x, g) => change({ [k]: x }, `${k}${g}`)} />
  return (
    <>
      <Section title="Letters" id={`letters${caption ? 'c' : ''}`}>
        <FontPick value={v.font} onChange={(font) => change({ font, weight: undefined })} />
        <div className="btns icons">
          {weights.length > 1 && <Seg value={String(weights.reduce((a, b) => (Math.abs(b - (v.weight ?? 700)) < Math.abs(a - (v.weight ?? 700)) ? b : a)))} onChange={(w) => change({ weight: Number(w) })} items={weights.map((w) => ({ v: String(w), label: w >= 900 ? 'Black' : w >= 700 ? 'Bold' : 'Normal' }))} />}
          <Btn kind="icon" title="Italic" on={!!v.italic} onClick={() => change({ italic: !v.italic || undefined })}><Italic size={14} /></Btn><Btn kind="icon" title="Capital letters" on={!!v.upper} onClick={() => change({ upper: !v.upper || undefined })}><CaseUpper size={16} /></Btn>
        </div>
        {!caption && <Seg value={v.align ?? 'center'} onChange={(align) => change({ align })} items={[{ v: 'left', label: <AlignLeft size={14} />, title: 'Left' }, { v: 'center', label: <AlignCenter size={14} />, title: 'Middle' }, { v: 'right', label: <AlignRight size={14} />, title: 'Right' }]} />}
        {S('Size', 'size', v.size ?? 0.05, 0.01, 0.5, 0.001, { scale: 100, unit: '%', digits: 1 })}
        {S('Letter gap', 'letterSpacing', v.letterSpacing ?? 0, -0.1, 0.8, 0.005, { scale: 100, reset: 0, digits: 1 })}
        {S('Line gap', 'lineHeight', v.lineHeight ?? 1.2, 0.7, 2.5, 0.01, { scale: 100, reset: 1.2 })}
        {S('Box width', 'width', v.width ?? 0.94, 0.05, 1.2, 0.005, { scale: 100, unit: '%', reset: 0.94 })}
      </Section>
      <Section title="Colours" id={`tcol${caption ? 'c' : ''}`}>
        <ColorField label="Text" value={v.color ?? '#ffffff'} onChange={(x, g) => change({ color: x }, `tc${g}`)} />
        {caption && v.mode !== 'plain' && <ColorField label="Spoken word" value={v.active ?? v.color ?? '#ffe14d'} onChange={(x, g) => change({ active: x }, `ta${g}`)} />}
        {caption && <Select label="Words" value={v.mode ?? 'plain'} onChange={(mode) => change({ mode })} items={[{ v: 'plain', label: 'Whole line' }, { v: 'highlight', label: 'Colour the spoken word' }, { v: 'box', label: 'Box on the spoken word' }, { v: 'reveal', label: 'Appear when spoken' }, { v: 'word', label: 'One word at a time' }]} />}
        <ColorField label="Second colour" value={v.color2} none="None" onChange={(x, g) => change({ color2: x }, `t2${g}`)} />
        {S('Glow', 'glow', v.glow ?? 0, 0, 1, 0.01, { scale: 100, unit: '%', reset: 0 })}
      </Section>
      <Section title="Outline" id={`tout${caption ? 'c' : ''}`} start={!!v.strokeWidth}>{S('Width', 'strokeWidth', v.strokeWidth ?? 0, 0, 0.4, 0.005, { scale: 100, reset: 0, digits: 1 })}<ColorField label="Colour" value={v.strokeColor ?? '#000000'} onChange={(x, g) => change({ strokeColor: x, ...(v.strokeWidth ? {} : { strokeWidth: 0.1 }) }, `ts${g}`)} /></Section>
      <Section title="Shadow" id={`tsh${caption ? 'c' : ''}`} start={!!v.shadowOpacity}>{S('Strength', 'shadowOpacity', v.shadowOpacity ?? 0, 0, 1, 0.01, { scale: 100, unit: '%', reset: 0 })}{!!v.shadowOpacity && <><ColorField label="Colour" value={v.shadowColor ?? '#000000'} onChange={(x, g) => change({ shadowColor: x }, `sc${g}`)} />{S('Soft', 'shadowBlur', v.shadowBlur ?? 0.2, 0, 1, 0.01, { scale: 100 })}{S('Sideways', 'shadowX', v.shadowX ?? 0, -0.5, 0.5, 0.01, { scale: 100, reset: 0 })}{S('Down', 'shadowY', v.shadowY ?? 0.05, -0.5, 0.5, 0.01, { scale: 100 })}</>}</Section>
      <Section title="Box" id={`tbox${caption ? 'c' : ''}`} start={!!v.bgColor && (v.bgOpacity ?? 1) > 0}>
        <ColorField label="Colour" value={v.bgColor} none="No box" onChange={(x, g) => change({ bgColor: x, ...(x && !v.bgOpacity ? { bgOpacity: 1 } : {}) }, `bg${g}`)} />
        {v.bgColor && <>{S('Opacity', 'bgOpacity', v.bgOpacity ?? 1, 0, 1, 0.01, { scale: 100, unit: '%' })}{S('Space', 'bgPad', v.bgPad ?? 0.3, 0, 1.5, 0.01, { scale: 100 })}{S('Corners', 'bgRadius', v.bgRadius ?? 0.15, 0, 1.2, 0.01, { scale: 100 })}<Seg label="Around" value={v.bgMode ?? 'block'} onChange={(bgMode) => change({ bgMode })} items={[{ v: 'block', label: 'All' }, { v: 'line', label: 'Each line' }]} /></>}
      </Section>
    </>
  )
}
function TextFields({ i }: { i: Title }) {
  const [text, setText] = useState<string | null>(null), c = i.counter
  return (
    <>
      <div className="pad"><textarea className="bigtext" rows={Math.min(6, Math.max(2, i.text.split('\n').length))} value={text ?? i.text} aria-label="Text" onFocus={() => setText(i.text)} onBlur={() => setText(null)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.blur() }} onChange={(e) => { setText(e.target.value); if (e.target.value.trim()) edit('Edit text', (p) => ops.patch(p, [i.id], (x) => ({ ...x, text: e.target.value })), { key: `tx${i.id}` }) }} /></div>
      <TextStyleFields v={i} change={(x, k) => put('Text style', x, k)} />
      <Section title="Counting number" start={!!c}>
        <Toggle label="Count up or down" value={!!c} onChange={(v) => put('Counter', (x) => (v ? { counter: { from: 0, to: 100, decimals: 0 }, text: x.text.includes('{n}') ? x.text : '{n}' } : { counter: undefined, text: x.text.replace('{n}', '100') }))} />
        {c && <div className="row"><span className="row-l">From</span><NumberField value={c.from} step={1} digits={2} onChange={(v, g) => put('Counter', { counter: { ...c, from: v } }, `cf${g}`)} title="From" /><span className="row-l r">To</span><NumberField value={c.to} step={1} digits={2} onChange={(v, g) => put('Counter', { counter: { ...c, to: v } }, `ct${g}`)} title="To" /><span className="row-l r">Digits</span><NumberField value={c.decimals} min={0} max={4} onChange={(v, g) => put('Counter', { counter: { ...c, decimals: Math.round(v) } }, `cd${g}`)} title="Digits after the point" /></div>}
        {c && <p className="hint">{'{n}'} in your text shows the number.</p>}
      </Section>
    </>
  )
}
function ShapeFields({ i }: { i: Shape }) {
  const line = isStroke(i.kind)
  return (
    <>
      <Section title="Shape">
        <Select label="Shape" value={i.kind} onChange={(kind) => put('Shape', { kind, ...(isStroke(kind) && !i.strokeWidth ? { strokeWidth: 0.012, stroke: i.fill } : {}) })} items={SHAPES.map((s) => ({ v: s.id, label: s.name }))} />
        {!line && <><ColorField label="Fill" value={i.fill} none="No fill" onChange={(v, g) => put('Fill', { fill: v ?? undefined, fillOpacity: v ? i.fillOpacity || undefined : 0 }, `sf${g}`)} /><Slider label="Fill opacity" value={i.fillOpacity ?? 1} min={0} max={1} step={0.01} scale={100} unit="%" reset={1} onChange={(v, g) => put('Fill', { fillOpacity: v }, `sa${g}`)} /></>}
        <ColorField label={line ? 'Colour' : 'Outline'} value={i.stroke ?? '#ffffff'} onChange={(v, g) => put('Outline', { stroke: v }, `ss${g}`)} /><Slider label="Line width" value={i.strokeWidth ?? 0} min={line ? 0.001 : 0} max={0.1} step={0.001} scale={1000} onChange={(v, g) => put('Line width', { strokeWidth: v }, `sw${g}`)} />
        <Slider label="Width" value={i.w} min={0.005} max={1.5} step={0.005} scale={100} digits={1} unit="%" onChange={(v, g) => put('Width', { w: v }, `ww${g}`)} /><Slider label="Height" value={i.h} min={0.005} max={1.5} step={0.005} scale={100} digits={1} unit="%" onChange={(v, g) => put('Height', { h: v }, `hh${g}`)} />
        {(i.kind === 'rect' || i.kind === 'bubble' || i.kind === 'frame' || i.kind === 'progress') && <Slider label="Corners" value={i.radius ?? 0} min={0} max={1} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => put('Corners', { radius: v || undefined }, `sr${g}`)} />}
        <Slider label="Shadow" value={i.shadow ?? 0} min={0} max={1} step={0.01} scale={100} unit="%" reset={0} onChange={(v, g) => put('Shadow', { shadow: v || undefined }, `sd${g}`)} />
        <Select label="Blend" value={i.blend ?? 'normal'} onChange={(b) => put('Blend', { blend: b === 'normal' ? undefined : b })} items={BLENDS.map((b) => ({ v: b, label: b === 'lighter' ? 'Add' : b[0].toUpperCase() + b.slice(1).replace('-', ' ') }))} />
      </Section>
      <Place i={i} kind="shape" />
    </>
  )
}
function CaptionFields({ c, p }: { c: Caption; p: Project }) {
  const styled = (x: object, key?: string) => edit('Caption style', (q) => ({ ...q, captions: { ...q.captions, items: q.captions?.items ?? [], style: clean({ ...q.captions?.style, ...x }) } }), { key }), style = p.captions?.style ?? {}
  return (
    <>
      <TimeFields f={{ kind: 'caption', item: c }} />
      <p className="hint pad">The style belongs to all captions of the video.</p>
      <Section title="Place"><Slider label="Height" value={1 - (style.y ?? 0.86)} min={0.02} max={0.98} step={0.005} scale={100} unit="%" onChange={(v, g) => styled({ y: Math.round((1 - v) * 1000) / 1000 }, `cy${g}`)} /></Section>
      <TextStyleFields v={style} change={styled} caption />
    </>
  )
}

// ---------------------------------------------------------------- time, transition, project

function TimeFields({ f }: { f: ops.Found }) {
  const media = useStore((s) => s.media), magnetic = useStore((s) => s.prefs.magnetic), fps = useStore((s) => s.project.fps), [a, b] = ops.spanOf(f.kind, f.item), id = f.item.id
  const end = (t: number, g: number) => edit('Length', (p) => (f.kind === 'clip' && magnetic ? ops.trimRipple(p, id, 'end', ops.quant(p, t), media, act.opts()) : ops.trimEdge(p, id, 'end', ops.quant(p, t), media)), { key: `len${g}` })
  return (
    <Section title="Time">
      <div className="row"><span className="row-l">Start</span>{f.kind === 'clip' && magnetic ? <span className="mono dim">{timecode(a, fps)}</span> : <NumberField value={a} min={0} step={0.1} digits={2} unit="s" onChange={(v, g) => edit('Move', (p) => ops.moveItems(p, [id], id, { dt: ops.quant(p, v) - (ops.find(p, id) as ops.Found).item.start, lane: null }, act.opts(), media), { key: `st${g}` })} title="Start" />}
        <span className="row-l r">Length</span><NumberField value={b - a} min={0.03} step={0.1} digits={2} unit="s" onChange={(v, g) => end(a + v, g)} title="Length" /></div>
    </Section>
  )
}
function TransitionFields({ c }: { c: Clip }) {
  const t = c.transition as { type: string; duration: number }
  return (
    <Section title="Transition">
      <Select label="Kind" value={t.type} onChange={(type) => act.setTransition([c.id], type)} items={TRANSITIONS.map((x) => ({ v: x.id, label: x.name }))} />
      <Slider label="Length" value={t.duration} min={0.1} max={3} step={0.05} digits={2} unit="s" onChange={(v, g) => edit('Transition length', (p) => ops.patch(p, [c.id], (x) => ({ ...x, transition: { ...x.transition, duration: v } })), { key: `tl${g}` })} />
      <div className="btns"><Btn small kind="line" onClick={() => { live.player.seek(Math.max(0, c.start - t.duration / 2 - 0.4), true); live.player.play() }}>Play it</Btn><Btn small kind="line" onClick={() => set({ panel: 'transitions' })}>Show all</Btn></div>
      <div className="btns"><Btn small kind="line" onClick={() => act.transitionEverywhere(t.type, t.duration)}>Use on every cut</Btn><Btn small kind="line" onClick={() => act.setTransition([c.id], null)}>Remove</Btn></div>
    </Section>
  )
}

export const setProject = (label: string, x: Partial<Project>, key?: string) => edit(label, (p) => ({ ...p, ...x }), { key })
/** A copy of this video for another place, for example a vertical one. */
export async function copyAs(f: { w: number; h: number; name: string }) {
  await act.working('Making the copy…', async () => {
    const id = await ensureSaved(), { id: _i, version: _v, createdAt: _c, updatedAt: _u, ...p } = await api.project(id), fill = (c: any) => (c.x !== undefined || c.scale !== undefined || c.crop ? c : { ...c, fit: 'fill' })
    void _i; void _v; void _c; void _u
    const made = await api.createProject({ ...p, name: `${p.name} ${f.name}`, width: f.w, height: f.h, clips: p.clips.map(fill), editorRev: 'fixed' })
    await openProject(made.id)
  })
}
function ProjectFields({ p }: { p: Project }) {
  const files = useMemo(() => new Set([...p.clips, ...(p.overlays ?? []), ...p.audio].map((c) => c.mediaId)).size, [p]), other = (get().media[p.clips[0]?.mediaId]?.width ?? 1) / (get().media[p.clips[0]?.mediaId]?.height ?? 1)
  const even = (v: number) => clamp(Math.round(v / 2) * 2, 16, 4096)
  return (
    <>
      <Section title="Format">
        <div className="formats">{FORMATS.map((f) => <button type="button" key={f.id} className={p.width === f.w && p.height === f.h ? 'on' : ''} onClick={() => setProject('Format', { width: f.w, height: f.h, editorRev: 'fixed' })} data-tip={`${f.w} × ${f.h}`}><i style={{ aspectRatio: `${f.w} / ${f.h}`, ...(f.w >= f.h ? { width: 26 } : { height: 26 }) }} /><b>{f.name}</b><span>{f.hint}</span></button>)}</div>
        <div className="row"><span className="row-l">Size</span><NumberField value={p.width} min={16} max={4096} step={2} onChange={(v, g) => setProject('Size', { width: even(v) }, `pw${g}`)} title="Width" /><span className="dim">×</span><NumberField value={p.height} min={16} max={4096} step={2} onChange={(v, g) => setProject('Size', { height: even(v) }, `ph${g}`)} title="Height" /></div>
        <Select label="Frame rate" value={p.fps} onChange={(fps) => edit('Frame rate', (q) => ops.normalize({ ...q, fps }))} items={(RATES.includes(p.fps) ? RATES : [...RATES, p.fps].sort((a, b) => a - b)).map((v) => ({ v, label: `${v} fps` }))} />
        {p.clips.length > 0 && Math.abs(other - p.width / p.height) > 0.02 && <><p className="hint">Your clips have another shape than the video.</p><div className="btns"><Btn small kind="line" onClick={() => edit('Fill the picture', (q) => ({ ...q, clips: q.clips.map((c) => clean({ ...c, fit: 'fill', backdrop: undefined })) }))}>Fill the picture</Btn><Btn small kind="line" onClick={() => edit('Blurred sides', (q) => ({ ...q, clips: q.clips.map((c) => clean({ ...c, fit: undefined, backdrop: 'blur' })) }))}>Blurred sides</Btn></div></>}
        <Drop kind="line" items={() => FORMATS.filter((f) => f.w !== p.width || f.h !== p.height).map((f) => ({ label: `${f.name}, ${f.hint}`, run: () => copyAs(f) }))}>Copy in another format<ChevronDown size={13} /></Drop>
      </Section>
      <Section title="Whole video"><ColorField label="Background" value={p.background ?? '#000000'} onChange={(v, g) => setProject('Background', { background: v }, `pb${g}`)} /><Slider label="Volume" value={p.masterVolume ?? 1} min={0} max={2} step={0.01} scale={100} unit="%" from={0} reset={1} onChange={(v, g) => setProject('Volume', { masterVolume: v }, `pv${g}`)} /></Section>
      <dl className="facts"><dt>Length</dt><dd className="mono">{timecode(projectDuration(p), p.fps)}</dd><dt>Clips</dt><dd>{p.clips.length + (p.overlays?.length ?? 0)}</dd><dt>Sounds</dt><dd>{p.audio.length}</dd><dt>Texts</dt><dd>{p.titles.length + (p.captions?.items.length ?? 0)}</dd><dt>Files used</dt><dd>{files}</dd></dl>
    </>
  )
}

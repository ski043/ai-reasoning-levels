import { durationOf } from './time.ts'
import type { MediaInfo, Project } from './types.ts'

type Obj = Record<string, unknown>
type Test = (v: any) => boolean
type Find = (id: string) => MediaInfo | undefined

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** How far a range may pass the end of a file, to forgive rounding. */
export const RANGE_SLACK = 0.02
const OVERLAP_SLACK = 0.001

class Invalid extends Error {}
const fail = (m: string): never => { throw new Invalid(m) }

// ---------------------------------------------------------------- the editor's own fields

// Everything that is not in the base format. A value that does not fit is saved like any
// other field of the project, but the preview and the export go on without it.

const n = (a: number, b: number): Test => (v) => isNum(v) && v >= a && v <= b
const text: Test = (v) => typeof v === 'string'
const flag: Test = (v) => typeof v === 'boolean'
const hex: Test = (v) => typeof v === 'string' && HEX.test(v)
const one = (...l: string[]): Test => (v) => l.includes(v)
const lane: Test = (v) => Number.isInteger(v) && v >= 0 && v <= 1000
const listOf = (f: Test): Test => (v) => Array.isArray(v) && v.every(f)
const all = (o: Record<string, Test>): Test => (v) => isObj(v) && Object.entries(o).every(([k, f]) => f(v[k]))
const maybe = (f: Test): Test => (v) => v === undefined || f(v)
const some = (o: Record<string, Test>): Test => (v) => isObj(v) && Object.entries(o).every(([k, f]) => maybe(f)(v[k]))

const motion = all({ type: text, duration: n(0, 3600) })
const keyframes = listOf(all({ t: isNum, v: isNum, e: maybe(one('linear', 'in', 'out', 'inOut', 'hold')) }))
const keys: Test = (v) => isObj(v) && Object.values(v).every((l: any) => keyframes(l) && l.every((f: any, i: number) => !i || f.t >= l[i - 1].t))
const points = listOf(all({ x: isNum, y: isNum }))
const LEVELS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'saturation', 'vibrance', 'hue', 'fade']
const grade = some({ ...Object.fromEntries(LEVELS.map((k) => [k, isNum])), curve: points, curveR: points, curveG: points, curveB: points })
const crop: Test = (v) => all({ l: n(0, 1), t: n(0, 1), r: n(0, 1), b: n(0, 1) })(v) && v.l + v.r < 1 && v.t + v.b < 1
const speedCurve: Test = (v) => listOf(all({ x: n(0, 1), s: n(0.01, 100) }))(v) && v.length > 1 && v[0].x === 0 && v[v.length - 1].x === 1 && v.every((q: any, i: number) => !i || q.x >= v[i - 1].x)
const angle = n(-1e6, 1e6), place = n(-100, 100)

const ANY = { name: text, off: flag, group: text }
const MOVES = { animIn: motion, animOut: motion, animLoop: motion, keys }
const LOOKS = {
  grade, look: all({ id: text, amount: n(0, 1) }), chroma: all({ color: hex, similarity: n(0, 1), smoothness: n(0, 1), spill: n(0, 1) }), crop,
  mask: all({ shape: text, x: n(-10, 10), y: n(-10, 10), w: n(-10, 10), h: n(-10, 10), feather: n(-10, 10), rotation: maybe(angle), invert: maybe(flag) }),
  fx: listOf(all({ type: text, amount: n(0, 1) })),
}
const HEARD = {
  muted: flag, gain: n(-60, 60), pan: n(-1, 1), eqLow: n(-40, 40), eqMid: n(-40, 40), eqHigh: n(-40, 40), enhance: n(0, 1), denoise: n(0, 1), reverb: n(0, 1), duck: n(0, 1),
  pitch: one('keep', 'shift'), speed: n(0.01, 100), reverse: flag, speedCurve,
}
const TYPE = {
  font: text, weight: n(1, 1000), italic: flag, align: one('left', 'center', 'right'), upper: flag, letterSpacing: n(-2, 10), lineHeight: n(0, 10),
  strokeWidth: n(0, 2), strokeColor: hex, shadowColor: hex, shadowOpacity: n(0, 1), shadowBlur: n(0, 10), shadowX: n(-10, 10), shadowY: n(-10, 10), glow: n(0, 1), color2: hex,
  bgColor: hex, bgOpacity: n(0, 1), bgPad: n(0, 10), bgRadius: n(0, 10), bgMode: one('block', 'line'), width: n(0.01, 10),
}
const EXTRA: Record<string, Record<string, Test>> = {
  clips: {
    ...ANY, ...MOVES, ...LOOKS, ...HEARD, color: text, transition: motion, x: place, y: place, scale: n(0, 100), rotation: angle, opacity: n(0, 1), flipX: flag, flipY: flag,
    fit: one('fit', 'fill', 'stretch'), backdrop: one('none', 'blur', 'color'), backdropColor: hex, blend: text, radius: n(0, 1), borderWidth: n(0, 1), borderColor: hex, shadow: n(0, 1),
  },
  audio: { ...ANY, ...HEARD, keys, color: text, track: lane, role: one('voice', 'music', 'sfx') },
  titles: { ...ANY, ...MOVES, ...TYPE, track: lane, rotation: angle, opacity: n(0, 1), scale: n(0, 100), counter: all({ from: isNum, to: isNum, decimals: n(0, 20) }) },
  shapes: { ...ANY, ...MOVES, fill: hex, fillOpacity: n(0, 1), stroke: hex, strokeWidth: n(0, 1), radius: n(0, 1), rotation: angle, opacity: n(0, 1), scale: n(0, 100), shadow: n(0, 1), blend: text },
  effects: { ...ANY, grade: LOOKS.grade, look: LOOKS.look, fx: LOOKS.fx, opacity: n(0, 1), fadeIn: n(0, 1e6), fadeOut: n(0, 1e6) },
  markers: { color: text, chapter: flag },
  captionStyle: { ...TYPE, preset: text, x: place, y: place, size: n(0.0001, 10), color: hex, active: hex, mode: one('plain', 'highlight', 'box', 'reveal', 'word') },
  project: {
    background: hex, masterVolume: n(0, 2), bin: listOf(text), folders: (v) => isObj(v) && Object.values(v).every(text), editorRev: text,
    tracks: (v) => isObj(v) && Object.values(v).every(some({ muted: flag, hidden: flag, locked: flag, solo: flag, name: text })),
  },
}
EXTRA.overlays = EXTRA.clips
/** The fields of a kind that do not fit. */
const wrong = (o: Obj, kind: string) => Object.keys(o).filter((k) => o[k] !== undefined && Object.hasOwn(EXTRA[kind], k) && !EXTRA[kind][k](o[k]))
function without<T extends Obj>(o: T, kind: string): T {
  const bad = wrong(o, kind)
  if (!bad.length) return o
  const c = { ...o }
  for (const k of bad) delete c[k]
  return c
}

// ---------------------------------------------------------------- the base format

function num(o: Obj, k: string, what: string, min = -Infinity, max = Infinity): number {
  const v = o[k]
  if (!isNum(v)) return fail(`${what}: "${k}" must be a number.`)
  if (v < min || v > max) fail(max === Infinity ? `${what}: "${k}" must be ${min} or more.` : `${what}: "${k}" must be between ${min} and ${max}.`)
  return v
}
function list(o: Obj, k: string): Obj[] {
  const v = o[k]
  if (!Array.isArray(v)) return fail(`"${k}" must be a list.`)
  v.forEach((x, i) => { if (!isObj(x)) fail(`"${k}" number ${i + 1} must be an object.`) })
  return v
}
function hasId(o: Obj, what: string, seen: Set<unknown>) {
  if (typeof o.id !== 'string' || !o.id) return fail(`${what}: "id" is missing.`)
  if (seen.has(o.id)) return fail(`${what}: the id "${o.id}" is used twice.`)
  seen.add(o.id)
}
function span(o: Obj, what: string) {
  const a = num(o, 'start', what, 0), b = num(o, 'end', what, 0)
  if (b <= a) fail(`${what}: "end" must be after "start".`)
}
function part(o: Obj, what: string, media: Find, picture: boolean) {
  if (typeof o.mediaId !== 'string') fail(`${what}: "mediaId" is missing.`)
  const m = media(o.mediaId as string)
  if (!m) return fail(`${what} uses media that does not exist.`)
  if (picture && m.type === 'audio') fail(`${what}: "${m.name}" is a sound. Only videos and images can be shown.`)
  if (!picture && m.type === 'image') fail(`${what}: "${m.name}" is an image and has no sound.`)
  if (!picture && !m.hasAudio) fail(`${what}: "${m.name}" has no sound.`)
  num(o, 'start', what, 0)
  const a = num(o, 'in', what, 0), b = num(o, 'out', what, 0)
  if (b <= a) fail(`${what}: "out" must be after "in".`)
  if (m.type === 'image') { if (a !== 0) fail(`${what}: "in" must be 0 for an image.`) } else if (m.duration !== null && b > m.duration + RANGE_SLACK) fail(`${what} uses a part after the end of "${m.name}", which is ${m.duration} seconds long.`)
  num(o, 'volume', what, 0, 2)
  num(o, 'fadeIn', what, 0)
  num(o, 'fadeOut', what, 0)
}
function title(t: Obj, w: string) {
  if (typeof t.text !== 'string') fail(`${w}: "text" must be a text.`)
  span(t, w); num(t, 'x', w, -100, 100); num(t, 'y', w, -100, 100); num(t, 'size', w, 0.0001, 10)
  if (!hex(t.color)) fail(`${w}: "color" must be a colour like #ffffff.`)
}
/** Items of the editor's own lists. */
const layer = (o: Obj, w: string) => { if (!lane(o.track)) fail(`${w}: "track" must be a whole number.`) }
const OWN: Record<string, (o: Obj, what: string, media: Find) => void> = {
  overlays: (o, w, media) => { part(o, w, media, true); layer(o, w) },
  shapes: (o, w) => { span(o, w); layer(o, w); if (typeof o.kind !== 'string') fail(`${w}: "kind" is missing.`); for (const k of ['x', 'y', 'w', 'h']) num(o, k, w, k === 'w' || k === 'h' ? 0 : -100, 100) },
  effects: (o, w) => { span(o, w); layer(o, w) },
  markers: (o, w) => { num(o, 'time', w, 0); if (typeof o.label !== 'string') fail(`${w}: "label" must be a text.`) },
  captions: (o, w) => { span(o, w); if (typeof o.text !== 'string') fail(`${w}: "text" must be a text.`); if (!maybe(listOf(all({ t: isNum, d: isNum, w: text })))(o.words)) fail(`${w}: the words are not valid.`) },
}
const NAMES: Record<string, string> = { clips: 'Clip', audio: 'Audio', titles: 'Title', overlays: 'Overlay', shapes: 'Shape', effects: 'Effect', markers: 'Marker', captions: 'Caption' }

function attempt(f: () => void): string | null {
  try { f(); return null } catch (e) { if (e instanceof Invalid) return e.message; throw e }
}

/**
 * A message for people if the project cannot be used, or null. `media` finds a media item.
 * `strict` also looks at the editor's own fields. The editor checks its own work that way.
 */
export function validateProject(p: unknown, media: Find, strict = false): string | null {
  return attempt(() => {
    if (!isObj(p)) return fail('The project must be a JSON object.')
    if (typeof p.name !== 'string') return fail('"name" must be a text.')
    if (p.name.length > 500) fail('"name" is too long.')
    for (const k of ['width', 'height']) { const v = num(p, k, 'Project', 16, 7680); if (!Number.isInteger(v) || v % 2) fail(`Project: "${k}" must be an even whole number.`) }
    if ((p.width as number) * (p.height as number) > 7680 * 4320) fail('The picture is larger than 8K.')
    num(p, 'fps', 'Project', 1, 240)
    const everywhere = new Set<unknown>()
    const each = (kind: string, items: Obj[], f: (o: Obj, what: string) => void) => {
      const seen = strict ? everywhere : new Set<unknown>()
      items.forEach((o, i) => {
        const w = `${NAMES[kind]} ${i + 1}`
        hasId(o, w, seen); f(o, w)
        if (strict && EXTRA[kind]) for (const k of wrong(o, kind)) fail(`${w}: "${k}" is not valid.`)
      })
    }
    each('clips', list(p, 'clips'), (o, w) => part(o, w, media, true))
    const spans = (p.clips as Obj[]).map((c, i) => ({ i, a: c.start as number, b: (c.start as number) + durationOf(without(c, 'clips') as never) })).sort((x, y) => x.a - y.a)
    for (let i = 1; i < spans.length; i++) if (spans[i].a < spans[i - 1].b - OVERLAP_SLACK) fail(`Clips ${spans[i - 1].i + 1} and ${spans[i].i + 1} overlap.`)
    each('audio', list(p, 'audio'), (o, w) => part(o, w, media, false))
    each('titles', list(p, 'titles'), title)
    if (!strict) {
      // The one thing in the editor's own fields that must not get lost quietly.
      if (Array.isArray(p.overlays)) p.overlays.forEach((o, i) => { if (typeof o?.mediaId === 'string' && !media(o.mediaId)) fail(`Overlay ${i + 1} uses media that does not exist.`) })
      return
    }
    for (const k of ['overlays', 'shapes', 'effects', 'markers']) if (p[k] !== undefined) each(k, list(p, k), (o, w) => OWN[k](o, w, media))
    if (p.captions !== undefined) {
      if (!isObj(p.captions) || !isObj(p.captions.style)) return fail('Captions need a style.')
      each('captions', list(p.captions, 'items'), (o, w) => OWN.captions(o, w, media))
      for (const k of wrong(p.captions.style, 'captionStyle')) fail(`Caption style: "${k}" is not valid.`)
    }
    for (const k of wrong(p, 'project')) fail(`Project: "${k}" is not valid.`)
  })
}

/** Stands in for media that is not known here, so that nothing is left out because of it. */
const unknown = (id: string): MediaInfo => ({ id, name: '', type: 'video', duration: null, width: null, height: null, hasAudio: true })

/**
 * The project as it can be shown: without parts of the editor's own fields that do not fit,
 * and with ids that are used only once. A project from the editor comes back as it is.
 */
export function usable(p: Project, find: Find = unknown): Project {
  const media = (id: string) => find(id) ?? unknown(id)
  const src = p as unknown as Obj, out = { ...without(src, 'project') }, seen = new Set<string>()
  const only = <T extends Obj>(o: T): T => {
    let id = typeof o.id === 'string' && o.id ? o.id : 'item'
    if (seen.has(id)) { let i = 2; while (seen.has(`${id}~${i}`)) i++; id = `${id}~${i}` }
    seen.add(id)
    return id === o.id ? o : { ...o, id }
  }
  const items = (v: unknown, kind: string) => (Array.isArray(v) ? v : []).filter((o) => isObj(o) && !attempt(() => OWN[kind](o, '', media)))
  for (const k of ['clips', 'audio', 'titles']) out[k] = (src[k] as Obj[]).map((o) => only(without(o, k)))
  for (const k of ['overlays', 'shapes', 'effects', 'markers']) if (src[k] !== undefined) out[k] = items(src[k], k).map((o) => only(without(o, k)))
  if (src.captions !== undefined) {
    const c = src.captions
    if (isObj(c)) out.captions = { ...c, ...(maybe(flag)(c.hidden) ? {} : { hidden: undefined }), items: items(c.items, 'captions').map(only), style: isObj(c.style) ? without(c.style, 'captionStyle') : {} }
    else delete out.captions
  }
  return out as unknown as Project
}

/** Every media item a project shows or plays. */
export function usedMedia(p: Project): Set<string> {
  const s = new Set<string>()
  for (const l of [p.clips, p.overlays, p.audio]) if (Array.isArray(l)) for (const c of l) if (typeof c?.mediaId === 'string') s.add(c.mediaId)
  return s
}

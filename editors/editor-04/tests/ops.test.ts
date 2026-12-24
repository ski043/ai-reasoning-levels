import assert from 'node:assert/strict'
import { it } from 'node:test'
import { durationOf, endOf, projectDuration, sourceTime } from '../shared/time.ts'
import type { Clip, MediaItem, Project } from '../shared/types.ts'
import { validateProject } from '../shared/validate.ts'
import * as o from '../web/src/model/ops.ts'

const media: Record<string, MediaItem> = { v: { id: 'v', name: 'v', type: 'video', duration: 20, width: 100, height: 100, hasAudio: true }, i: { id: 'i', name: 'i', type: 'image', duration: null, width: 9, height: 9, hasAudio: false }, s: { id: 's', name: 's', type: 'audio', duration: 60, width: null, height: null, hasAudio: true } }
const c = (id: string, start: number, a: number, b: number, x: Partial<Clip> = {}): Clip => ({ id, mediaId: 'v', start, in: a, out: b, volume: 1, fadeIn: 0, fadeOut: 0, ...x })
const t = (id: string, start: number, end: number, track = 1) => ({ id, text: id, start, end, x: 0.5, y: 0.5, size: 0.1, color: '#ffffff', track })
const P = (x: Partial<Project>): Project => ({ id: 'p', version: 1, name: '', width: 1920, height: 1080, fps: 30, clips: [], audio: [], titles: [], ...x })
const M = { magnetic: true, linked: true }, F = { magnetic: false, linked: true }
const base = () => P({ clips: [c('a', 0, 2, 6), c('b', 4, 0, 3), c('d', 7, 10, 15)], titles: [t('ta', 1, 2), t('tb', 4.5, 6), t('td', 8, 9)], audio: [{ ...c('m', 0, 0, 12), mediaId: 's', track: 0 }] })
const lay = (p: Project) => p.clips.map((x) => `${x.id}@${+x.start.toFixed(3)}-${+endOf(x).toFixed(3)}`).join(' ')
const ok = (p: Project) => { assert.equal(validateProject(p, (id) => media[id]), null); return p }
const T = (p: Project, id: string) => +(o.find(p, id)?.item.start ?? NaN).toFixed(3)

it('deletes with and without closing the hole', () => {
  const p = ok(o.removeItems(base(), ['b'], true, true))
  assert.equal(lay(p), 'a@0-4 d@4-9'); assert.equal(o.find(p, 'tb'), null); assert.equal(T(p, 'td'), 5); assert.equal(T(p, 'm'), 0)
  const q = ok(o.removeItems(base(), ['b'], false, true)); assert.equal(lay(q), 'a@0-4 d@7-12'); assert.equal(T(q, 'tb'), 4.5)
  assert.equal(lay(o.closeGap(q, 5, true)), 'a@0-4 d@4-9')
})
it('splits and keeps every frame', () => {
  const p = base(), r = o.split(p, 1.5, null)
  ok(r.project)
  assert.equal(r.right.length, 3); assert.equal(projectDuration(r.project), projectDuration(p)); assert.equal(r.project.clips[1].in, 3.5)
  for (const x of [{ reverse: true }, { speed: 2 }, { speedCurve: [{ x: 0, s: 1 }, { x: 0.4, s: 4 }, { x: 1, s: 0.5 }] }]) {
    const one = c('z', 0, 2, 14, x), at = 1.5, q = o.split(P({ clips: [one] }), at, null).project
    ok(q)
    assert.ok(Math.abs(endOf(q.clips[1]) - endOf(one)) < 1e-6, `${endOf(q.clips[1])} ${endOf(one)}`)
    for (const u of [0.3, 1.2, 1.7, 2.5]) { const k = u < at ? q.clips[0] : q.clips[1]; assert.ok(Math.abs(sourceTime(k, u - k.start) - sourceTime(one, u)) < 1e-6) }
  }
})
it('trims with ripple', () => {
  const p = ok(o.trimRipple(base(), 'a', 'end', 3, media, M)); assert.equal(lay(p), 'a@0-3 b@3-6 d@6-11'); assert.equal(T(p, 'tb'), 3.5)
  const q = ok(o.trimRipple(base(), 'a', 'end', 6, media, M)); assert.equal(lay(q), 'a@0-6 b@6-9 d@9-14'); assert.equal(q.clips[0].out, 8)
  const r = ok(o.trimRipple(base(), 'b', 'start', 5, media, M)); assert.equal(lay(r), 'a@0-4 b@4-6 d@6-11'); assert.equal(r.clips[1].in, 1); assert.equal(T(r, 'td'), 7)
  const s = ok(o.trimRipple(base(), 'd', 'start', 5, media, M)); assert.equal(lay(s), 'a@0-4 b@4-7 d@7-14'); assert.equal(s.clips[2].in, 8); assert.equal(T(s, 'td'), 10)
  const u = ok(o.trimRipple(base(), 'b', 'start', 0, media, M)); assert.equal(u.clips[1].in, 0)
  const v = ok(o.trimRipple(base(), 'a', 'end', 6, media, F)); assert.equal(lay(v), lay(base()))
  assert.equal(ok(o.trimEdge(P({ clips: [c('a', 0, 0, 5)] }), 'a', 'end', 99, media)).clips[0].out, 20)
})
it('reorders the main track and takes attached items along', () => {
  const p = ok(o.moveItems(base(), ['d'], 'd', { dt: -7, lane: 'main' }, M, media)); assert.equal(lay(p), 'd@0-5 a@5-9 b@9-12'); assert.equal(T(p, 'td'), 1); assert.equal(T(p, 'ta'), 6); assert.equal(T(p, 'tb'), 9.5)
  const q = ok(o.moveItems(base(), ['a'], 'a', { dt: 5, lane: 'main' }, M, media)); assert.equal(lay(q), 'b@0-3 a@3-7 d@7-12'); assert.equal(T(q, 'ta'), 4)
  const r = ok(o.moveItems(base(), ['a'], 'a', { dt: 0.2, lane: 'main' }, M, media)); assert.equal(lay(r), lay(base())); assert.equal(T(r, 'ta'), 1)
  const s = ok(o.moveItems(base(), ['a', 'b'], 'a', { dt: 9, lane: 'main' }, M, media)); assert.equal(lay(s), 'd@0-5 a@5-9 b@9-12')
  assert.equal(lay(ok(o.moveItems(base(), ['a'], 'a', { dt: 0, lane: 'main', pointer: 5.6 }, M, media))), 'b@0-3 a@3-7 d@7-12'); assert.equal(lay(ok(o.moveItems(base(), ['a'], 'a', { dt: 5, lane: 'main', pointer: 5.4 }, M, media))), lay(base()))
  const u = ok(o.moveItems(base(), ['d'], 'd', { dt: 3, lane: 'main' }, F, media)); assert.equal(lay(u), 'a@0-4 b@4-7 d@10-15')
})
it('moves between the main track and lanes', () => {
  const p = ok(o.moveItems(base(), ['b'], 'b', { dt: 0, lane: 'v1' }, M, media)); assert.equal(lay(p), 'a@0-4 d@4-9'); assert.equal(p.overlays?.[0].start, 4); assert.equal(p.overlays?.length, 1)
  const q = ok(o.moveItems(p, ['b'], 'b', { dt: -4, lane: 'main' }, M, media)); assert.equal(lay(q), 'b@0-3 a@3-7 d@7-12'); assert.equal(q.overlays?.length, 0)
})
it('never puts two items of a lane on top of each other', () => {
  const p = ok(o.moveItems(base(), ['ta'], 'ta', { dt: 3.6, lane: 'v1' }, M, media))
  const l = o.laneItems(p, 'v'); assert.notEqual(l.find((x) => x.id === 'ta')?.lane, l.find((x) => x.id === 'tb')?.lane)
})
it('pastes, retimes, rolls, slips', () => {
  const p = base(), r = o.paste(p, [o.find(p, 'b') as o.Found, o.find(p, 'tb') as o.Found], 12, M)
  ok(r.project); assert.equal(projectDuration(r.project), 15); assert.equal(+(o.find(r.project, r.ids[1])?.item.start as number).toFixed(3), 12.5)
  const s = ok(o.retime(p, 'a', { speed: 2 }, M)); assert.equal(lay(s), 'a@0-2 b@2-5 d@5-10'); assert.equal(T(s, 'ta'), 0.5); assert.equal(T(s, 'tb'), 2.5)
  const u = ok(o.roll(p, 'b', 4.5, media)); assert.equal(u.clips[0].out, 6.5); assert.equal(u.clips[1].in, 0.5); assert.equal(projectDuration(u), 12)
  assert.equal(ok(o.roll(p, 'b', 3, media)).clips[1].in, 0)
  const v = ok(o.slip(p, 'd', -3, media)); assert.equal(v.clips[2].in, 13); assert.equal(durationOf(v.clips[2]), 5); assert.equal(ok(o.slip(p, 'd', -30, media)).clips[2].out, 20)
})
it('removes silences', () => {
  const p = ok(o.keepParts(base(), 'a', [[2.5, 3.5], [4, 5]], M)); assert.equal(p.clips.length, 4); assert.equal(lay(p).replace(/\w+@/g, ''), '0-1 1-2 2-5 5-10'); assert.equal(p.clips[1].in, 4)
})
it('gives lanes to projects from outside', () => {
  const x = P({ titles: [t('1', 0, 5), t('2', 1, 3), t('3', 6, 7)].map(({ track, ...r }) => r), audio: [c('a', 0, 0, 5), c('b', 1, 0, 5), c('d', 6, 0, 1)] })
  const n = ok(o.normalize(x))
  assert.deepEqual(n.titles.map((q) => q.track), [1, 2, 1]); assert.deepEqual(n.audio.map((q) => q.track), [0, 1, 0])
})

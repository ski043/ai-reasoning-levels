import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, rmSync, existsSync, readdirSync, renameSync, openSync, fsyncSync, closeSync } from 'node:fs'
import path from 'node:path'
import { duration, end, fonts, lanes, shapes, motions, transitions } from '../shared/edit.js'

export const dir = path.resolve(process.env.DATA_DIR || './data')
export const file = (folder, name) => path.join(dir, folder, name)
for (const folder of ['sources', 'derived', 'renders', 'staging'])
  mkdirSync(file(folder, ''), { recursive: true })
export const db = new DatabaseSync(path.join(dir, 'studio.sqlite'))
db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, info TEXT, meta TEXT, removed INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, data TEXT);
  CREATE TABLE IF NOT EXISTS exports(id TEXT PRIMARY KEY, data TEXT, snapshot TEXT);`)
export const getProject = (id) =>
  JSON.parse(db.prepare('SELECT data FROM projects WHERE id=?').get(id)?.data ?? 'null')
export const getJob = (id) =>
  JSON.parse(db.prepare('SELECT data FROM exports WHERE id=?').get(id)?.data ?? 'null')
export function getSource(id, deleted = false) {
  const row = db.prepare('SELECT * FROM media WHERE id=?').get(id)
  return row && (!row.removed || deleted) ? { ...JSON.parse(row.info), ...JSON.parse(row.meta) } : null
}
export function references(p) {
  return new Set(['clips', 'overlays', 'audio'].flatMap((key) => (p[key] || []).map((i) => i.mediaId)))
}
export function sweep() {
  const pinned = new Set()
  for (const { snapshot } of db
    .prepare("SELECT snapshot FROM exports WHERE json_extract(data,'$.status') IN ('queued','running')")
    .iterate()) {
    for (const id of references(JSON.parse(snapshot))) pinned.add(id)
  }
  for (const { id } of db.prepare('SELECT id FROM media WHERE removed=1').all()) {
    if (pinned.has(id)) continue
    rmSync(file('sources', id), { force: true })
    rmSync(file('derived', id), { force: true, recursive: true })
    db.prepare('DELETE FROM media WHERE id=?').run(id)
  }
}
export function recover() {
  for (const f of readdirSync(file('staging', ''))) {
    if (/^(?:job-[A-Za-z0-9]{6}|[0-9a-f-]{36}(?:\.[a-z0-9]+)?)$/.test(f))
      rmSync(file('staging', f), { recursive: true, force: true })
  }
  for (const { data } of db.prepare('SELECT data FROM exports').all()) {
    let job = JSON.parse(data)
    if (['running', 'queued'].includes(job.status)) {
      if (existsSync(file('renders', job.id + '.mp4'))) Object.assign(job, { status: 'done', progress: 1 })
      else job.status = 'queued'
      db.prepare('UPDATE exports SET data=? WHERE id=?').run(JSON.stringify(job), job.id)
    }
  }
  sweep()
}
export function publish(from, to) {
  const sync = (f) => {
    const fd = openSync(f, 'r')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
  sync(from)
  renameSync(from, to)
  sync(path.dirname(to))
}
export function fail(message, status = 400) {
  throw Object.assign(Error(message), { status })
}
export const required = (v) => v || fail('This item could not be found.', 404)
function num(v, lo, hi, name) {
  if (!Number.isFinite(v) || v < lo || v > hi)
    fail('Check ' + name + '. Enter a number between ' + lo + ' and ' + hi + '.')
}
function choice(v, allowed) {
  if (v != null && !allowed.includes(v)) fail('Unsupported setting: ' + String(v).slice(0, 60))
}
const validText = (s, n) => typeof s === 'string' && s.length <= n && !!s.trim()
const color = (s) => typeof s === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(s)
export function validate(p) {
  if (!validText(p?.name, 512)) fail('Please enter a project name.')
  for (const k of ['width', 'height']) {
    if (!Number.isInteger(p[k])) fail('Frame dimensions must be whole numbers.')
    num(p[k], 1, 8192, k)
  }
  num(p.fps, 1, 240, 'frame rate')
  for (const key of ['hidden', 'muted', 'locked']) {
    if (p[key] != null && (!Array.isArray(p[key]) || !p[key].every((l) => lanes.includes(l))))
      fail('Check the track settings.')
  }
  if (
    p.markers != null &&
    (!Array.isArray(p.markers) ||
      p.markers.some((m) => !m || !Number.isFinite(m.time) || typeof m.name !== 'string'))
  )
    fail('Invalid marker.')
  const ids = new Set()
  for (const lane of lanes) {
    if (lane === 'overlays' && p[lane] === undefined) continue
    if (!Array.isArray(p[lane])) fail('Missing ' + lane + ' list.')
    for (const a of p[lane]) {
      if (!a || !validText(a.id, 512) || ids.has(a.id)) fail('Every item needs a unique ID.')
      ids.add(a.id)
      num(a.start, 0, 864000, 'start time')
      if (['pushIn', 'pushOut', 'mixIn', 'mixOut', 'tail'].some((key) => Object.hasOwn(a, key)))
        fail('Invalid playback settings.')
      choice(a.transition, transitions)
      if (a.transitionTime != null) num(a.transitionTime, 0.01, 10, 'transition duration')
      if (a.speed != null) num(a.speed, 0.125, 8, 'speed')
      if (lane === 'titles') {
        if (!validText(a.text, 10000)) fail('Enter some title text.')
        num(a.end, a.start + 0.000001, 864000, 'title end')
        num(a.x, 0, 1, 'horizontal position')
        num(a.y, 0, 1, 'vertical position')
        num(a.size, 0.0001, 2, 'text size')
        if (!color(a.color) || (a.background && !color(a.background)) || (a.stroke && !color(a.stroke)))
          fail('Use a hex color like #ffffff.')
        choice(a.font, fonts)
        choice(a.shape, shapes)
        choice(a.align, ['left', 'center', 'right'])
        const bound = (a.size * p.height) / (a.shape ? 1 : 0.72)
        if (
          bound *
            bound *
            (a.shape ? (a.ratio ?? 1) + 2 : Math.max(...a.text.split('\n').map((l) => l.length)) + 2) *
            (a.text.split('\n').length + 1) >
          100000000
        )
          fail('Reduce the graphic size or split the text.')
      } else {
        const m = typeof a.mediaId === 'string' && getSource(a.mediaId)
        if (!m) fail('A source file was not found in the media library.')
        if (lane === 'audio' ? !m.hasAudio : m.type === 'audio')
          fail('This file does not belong on this track.')
        num(a.in, 0, 864000, 'source in point')
        num(a.out, a.in + 0.000001, 864000, 'source out point')
        if (m.type === 'image' ? a.in !== 0 || (a.speed && a.speed !== 1) : a.out > m.duration + 0.00001)
          fail('The selected range lies outside ' + m.name + '.')
        num(a.volume, 0, 2, 'volume')
        if (a.end != null) fail('Use in and out points to set clip length.')
      }
      for (const key of ['cropTop', 'cropBottom', 'cropLeft', 'cropRight']) {
        if (a[key] != null) num(a[key], 0, 0.98, 'crop')
      }
      if ((a.cropTop ?? 0) + (a.cropBottom ?? 0) > 0.981 || (a.cropLeft ?? 0) + (a.cropRight ?? 0) > 0.981)
        fail('Leave a visible area inside the crop.')
      const d = duration(a)
      for (const k of ['fadeIn', 'fadeOut'])
        if (lane !== 'titles' || a[k] != null) num(a[k], 0, d + 0.00001, 'fade duration')
      for (const [key, min, max] of [
        ['opacity', 0, 1],
        ['contrast', 0, 2],
        ['brightness', 0, 2],
        ['saturation', 0, 2],
        ['sepia', 0, 1],
        ['scale', 0.01, 10],
        ['rotation', -360, 360],
        ['x', -2, 3],
        ['y', -2, 3],
        ['ratio', 0.01, 40],
        ['radius', 0, 1],
        ['tracking', -0.1, 1],
        ['outline', 0, 0.25],
      ])
        if (a[key] != null) num(a[key], min, max, key)
      choice(a.fit, ['contain', 'cover', 'stretch'])
      choice(a.motion, motions)
    }
  }
  let last = 0
  for (const i of [...p.clips].sort((a, b) => a.start - b.start)) {
    if (i.start < last - 1e-7) fail('Clips on the main video track cannot overlap.')
    last = end(i)
  }
}

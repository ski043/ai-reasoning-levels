import { randomUUID } from 'node:crypto'
import { copyFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type Asset, type Clip, type Project, type Title, blank } from '../shared/model'
import { missing } from '../shared/validation'
import { original, publish, scratch, sidecar, Storage } from './storage'

const dir = join(process.cwd(), 'starter')
const catalog: { file: string; asset: Asset }[] = JSON.parse(
  readFileSync(join(dir, 'catalog.json'), 'utf8'),
)
export function soundFile(key: string) {
  const entry = catalog.find(m => m.asset.sound === key)
  if (!entry) throw missing('Sound')
  return join(dir, entry.file)
}
function install(db: Storage, code: string, existing: Asset[]) {
  const entry = catalog.find(e => e.asset.id === code)
  if (!entry) throw missing('Sample media')
  const reused = existing.find(e =>
    entry.asset.sound ? e.sound === entry.asset.sound : e.starter && e.name === entry.asset.name,
  )
  if (reused) return reused
  const id = randomUUID(),
    temp = join(scratch, id + '.sample')
  const asset = { ...entry.asset, id }
  for (const kind of asset.type === 'audio' ? ['wave.json'] : ['poster.jpg', 'strip.jpg']) {
    copyFileSync(join(dir, 'thumbs', code + '.' + kind), sidecar(id, kind))
  }
  try {
    copyFileSync(join(dir, entry.file), temp)
    publish(temp, original(id))
  } finally {
    rmSync(temp, { force: true })
  }
  return db.addMedia(asset)
}
export function addSound(db: Storage, key: string) {
  return db.atomic(() => install(db, 'sound-' + key, db.listMedia()))
}
export function starter(db: Storage, copy = false): Project {
  return db.atomic(() => {
    if (!copy) {
      const projects = db.listProjects()
      if (projects.length) return projects[projects.length - 1]
      if (db.db.prepare("SELECT value FROM settings WHERE key='firstRun'").get())
        return db.storeProject(blank())
    }
    const existing = db.listMedia()
    const files = catalog.filter(e => e.asset.starter).map(e => install(db, e.asset.id, existing))
    const music = install(db, 'sound-alpenglow', existing)
    const wind = install(db, 'sound-wind', existing)
    const p = blank('Alpine Escape')
    p.starter = true
    const cuts = [0, 6.25, 10, 15, 18.75, 25, 30]
    p.clips = files.slice(0, 6).map((m, j): Clip => ({
      id: randomUUID(),
      mediaId: m.id,
      start: cuts[j],
      in: 0,
      out: cuts[j + 1] - cuts[j],
      volume: 1,
      fadeIn: 0,
      fadeOut: j === 5 ? 0.85 : 0,
      ...(j === 3 || j === 5 ? { transition: { type: 'dissolve', duration: 0.8 } } : {}),
    }))
    const title = (text: string, start: number, end: number, size: number, y: number): Title => ({
      id: randomUUID(),
      text,
      start,
      end,
      x: 0.5,
      y,
      size,
      color: '#ffffff',
      font: 'inter',
      bold: true,
      tracking: 0.22,
      shadow: 0.42,
      fadeIn: 0.48,
      fadeOut: 0.47,
    })
    p.titles = [
      { ...title('ALPINE', 0.5, 5.75, 0.142, 0.475), animation: 'drift' },
      { ...title('A FIELD JOURNAL', 0.8, 5.6, 0.026, 0.635), track: 'sub', tracking: 0.57 },
      {
        ...title('Into the wild', 10.45, 14.5, 0.062, 0.83),
        font: 'playfair-display',
        italic: true,
        tracking: 0.02,
        bold: false,
        x: 0.25,
        animation: 'rise',
      },
      { ...title('THE END', 26, 29.25, 0.071, 0.5), tracking: 0.37 },
    ]
    p.audio = [
      {
        id: randomUUID(),
        mediaId: music.id,
        start: 0,
        in: 0,
        out: 30,
        volume: 0.74,
        fadeIn: 0.65,
        fadeOut: 1.5,
      },
      {
        id: randomUUID(),
        mediaId: wind.id,
        start: 0,
        in: 0,
        out: 14.8,
        volume: 0.16,
        fadeIn: 0.7,
        fadeOut: 3,
        track: 'ambient',
      },
      {
        id: randomUUID(),
        mediaId: wind.id,
        start: 17.5,
        in: 15,
        out: 27.5,
        volume: 0.15,
        fadeIn: 3,
        fadeOut: 1,
        track: 'ambient',
      },
    ]
    p.tracks = [
      { id: 'sub', group: 'titles', name: 'Subtitle' },
      { id: 'titles', group: 'titles', name: 'Titles' },
      { id: 'clips', group: 'clips', name: 'Video' },
      { id: 'audio', group: 'audio', name: 'Music' },
      { id: 'ambient', group: 'audio', name: 'Wind' },
    ]
    db.db.prepare("INSERT OR REPLACE INTO settings VALUES('firstRun','yes')").run()
    return db.storeProject(p)
  })
}

// Regenerate the built-in media descriptors after changing the sample artwork.
import fs from 'node:fs'
import path from 'node:path'

fs.mkdirSync('.work', { recursive: true })
const temp = fs.mkdtempSync(path.resolve('.work', 'catalog-'))
process.env.DATA_DIR = temp
const { db, getSource, file } = await import('../server/store.mjs')
const { studio, addStock, derive } = await import('../server/media.mjs')
try {
  for (const name of studio) {
    const { id, ...info } = await addStock(name, false)
    const m = getSource(id)
    const dest = path.join('server', 'stock', name)
    fs.mkdirSync(dest, { recursive: true })
    if (m.type === 'video') await derive(m, 'strip')
    if (m.hasAudio) await derive(m, 'peaks')
    const meta = JSON.parse(db.prepare('SELECT meta FROM media WHERE id=?').get(id).meta)
    const entry = { bytes: fs.statSync(file('sources', id)).size, info, meta }
    fs.writeFileSync(path.join(dest, 'media.json'), JSON.stringify(entry, null, 2) + '\n')
    fs.cpSync(file('derived', id), dest, { recursive: true })
  }
} finally {
  db.close()
  fs.rmSync(temp, { recursive: true, force: true })
}

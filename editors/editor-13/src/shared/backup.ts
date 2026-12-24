import { type Media, type Project } from './model'
import { validateProject } from './validation'

// CUTROOM1, uint32 LE index length, UTF-8 JSON index, then original files in
// order. Offsets use JS numbers and Blob.slice, not 32-bit ZIP size fields.
export const magic = 'CUTROOM1'
export const prefixLength = 12
export type Contents = { project: Project; media: (Media & { bytes: number })[] }

export async function inspectBackup(file: File) {
  const prefix = await file.slice(0, prefixLength).arrayBuffer()
  if (prefix.byteLength !== prefixLength || new TextDecoder().decode(prefix.slice(0, 8)) !== magic)
    throw Error('Choose a Cutroom project backup.')
  const length = new DataView(prefix).getUint32(8, true)
  const data = prefixLength + length
  if (!length || length > 64 * 1024 ** 2 || data > file.size) throw Error('The backup index is incomplete.')
  let contents: Contents
  try {
    contents = JSON.parse(await file.slice(prefixLength, data).text())
  } catch {
    throw Error('Could not read the backup index.')
  }
  const { project, media } = contents
  if (!Array.isArray(media)) throw Error('The media list in this backup is missing.')
  const entries = new Map<string, Media>()
  let size = data
  for (const m of media) {
    if (
      !m ||
      typeof m.id !== 'string' ||
      entries.has(m.id) ||
      typeof m.name !== 'string' ||
      !m.name.length ||
      !Number.isInteger(m.bytes) ||
      m.bytes < 1 ||
      m.bytes > 2 * 1024 ** 3 ||
      !['video', 'audio', 'image'].includes(m.type)
    )
      throw Error('A media record in this backup is invalid.')
    entries.set(m.id, m)
    size += m.bytes
  }
  if (size !== file.size)
    throw Error('The backup size does not match its contents. Check that the download finished.')
  validateProject(project, id => entries.get(id))
  return { project, media, data }
}
export function relinkProject(src: Project, ids: Map<string, string>) {
  const p = structuredClone(src)
  for (const c of [...p.clips, ...(p.overlays || []), ...p.audio]) {
    const mapped = ids.get(c.mediaId)
    if (!mapped) throw Error('A source file is missing from the backup.')
    c.mediaId = mapped
  }
  const relink = (list: string[]) => list.map(id => ids.get(id)).filter((s): s is string => !!s)
  for (const bin of p.bins || []) bin.items = relink(bin.items)
  if (p.library) p.library = relink(p.library)
  if (p.favorites) p.favorites = relink(p.favorites)
  p.name = p.name.slice(0, 480) + ' (restored)'
  return p
}

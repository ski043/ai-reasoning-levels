import { type Item, type Project, allItems, groups, trackId, uid } from './model'

// Group IDs describe timeline selection, independent of track or render order.
// A deliberate single-item edit (trim, inspector or Alt-click) can still address
// one member. The clicked member stays last so it remains the primary item.
export function includeGroups(p: Project, ids: string[]) {
  const selected = new Set(ids)
  const items = allItems(p)
  const groups = new Set(items.filter(i => i.groupId && selected.has(i.id)).map(i => i.groupId))
  if (!groups.size) return ids
  return [
    ...items.filter(i => i.groupId && groups.has(i.groupId) && !selected.has(i.id)).map(i => i.id),
    ...ids,
  ]
}
export function selectionDetails(p: Project, ids: string[]) {
  const selected = new Set(ids)
  const links = new Set<string>()
  const lockedTracks = new Set(p.tracks?.filter(t => t.locked).map(t => t.id))
  const items: Item[] = []
  const locked = new Set<string>()
  for (const g of groups)
    for (const item of p[g] || []) {
      if (lockedTracks.has(trackId(item, g))) locked.add(item.id)
      if (!selected.has(item.id)) continue
      if (item.groupId) links.add(item.groupId)
      items.push(item)
    }
  const related = links.size ? allItems(p).filter(i => i.groupId && links.has(i.groupId)) : []
  const blocked = items.some(i => locked.has(i.id)) || related.some(i => locked.has(i.id))
  return {
    items,
    links,
    locked,
    blocked,
    singleGroup: links.size === 1 && items.length === related.length && items.every(i => i.groupId),
    canGroup: items.length > 1 && !blocked,
    canUngroup: links.size > 0 && !blocked,
  }
}
// Remove dangling singletons after an isolated deletion or a split.
export function pruneGroups(p: Project, changed: Set<string>) {
  if (!changed.size) return
  const first = new Map<string, Item | null>()
  for (const item of allItems(p)) {
    if (item.groupId && changed.has(item.groupId))
      first.set(item.groupId, first.has(item.groupId) ? null : item)
  }
  for (const item of first.values()) if (item) delete item.groupId
}
export function groupCopies(items: Item[]) {
  const next = new Map<string, string>()
  const seen = new Set<string>()
  for (const i of items) {
    if (!i.groupId) continue
    if (seen.has(i.groupId) && !next.has(i.groupId)) next.set(i.groupId, uid())
    seen.add(i.groupId)
  }
  for (const i of items) {
    if (!i.groupId) continue
    const link = next.get(i.groupId)
    if (link) i.groupId = link
    else delete i.groupId
  }
}

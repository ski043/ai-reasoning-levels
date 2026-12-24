import type { Project } from '../shared/model'

export type Journal = { p: Project; base: number; sent?: Project; at: number }
type Entry = [string, Journal]
let db: Promise<IDBDatabase> | undefined
const overflow = new Set<string>()
const table = 'drafts'
function open() {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('cutroom-recovery', 1)
    r.onupgradeneeded = () => r.result.createObjectStore(table)
    r.onerror = () => reject(r.error)
    r.onsuccess = () => {
      const handle = r.result
      handle.onversionchange = () => {
        handle.close()
        db = undefined
      }
      resolve(handle)
    }
  })
  return db
}
async function transact<T>(write: boolean, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const handle = await open()
  return new Promise((resolve, reject) => {
    const t = handle.transaction(table, write ? 'readwrite' : 'readonly')
    const r = fn(t.objectStore(table))
    t.oncomplete = () => resolve(r.result)
    t.onabort = () => reject(t.error)
  })
}
function dropOverflow(key: string) {
  if (overflow.delete(key)) void transact(true, s => s.delete(key)).catch(() => {})
}
// Web Storage writes are synchronous, including in pagehide. With a full
// origin or a document larger than its quota, keep a tab copy if possible
// and commit the same snapshot to IndexedDB for recovery in a new tab.
export function writeDraft(key: string, value: Journal): boolean | Promise<boolean> {
  const data = JSON.stringify(value)
  try {
    localStorage.setItem(key, data)
    try {
      sessionStorage.removeItem(key)
    } catch {}
    dropOverflow(key)
    return true
  } catch {
    let copied = false
    try {
      sessionStorage.setItem(key, data)
      copied = true
    } catch {}
    overflow.add(key)
    const stored = transact(true, s => s.put(data, key)).then(
      () => true,
      () => false,
    )
    return copied || stored
  }
}
export function removeDraft(key: string) {
  try {
    sessionStorage.removeItem(key)
  } catch {}
  try {
    localStorage.removeItem(key)
  } catch {}
  dropOverflow(key)
}
export async function draftsFor(prefix: string): Promise<Entry[]> {
  const values = new Map<string, Journal>()
  function add(key: string, data: string | null) {
    if (!data) return
    try {
      const j = JSON.parse(data) as Journal
      if (j?.p?.id && j.at > (values.get(key)?.at ?? 0)) values.set(key, j)
    } catch {}
  }
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const s = window[name]
      for (const key of Object.keys(s)) if (key.startsWith(prefix)) add(key, s.getItem(key))
    } catch {}
  }
  try {
    const keys = await transact(false, s => s.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')))
    await Promise.all(
      keys.map(async key => {
        overflow.add(String(key))
        add(String(key), await transact(false, s => s.get(key)))
      }),
    )
  } catch {
    /* IndexedDB may be unavailable in a private browsing window. */
  }
  return [...values].sort((a, b) => b[1].at - a[1].at)
}

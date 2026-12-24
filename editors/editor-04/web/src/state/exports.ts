import { create } from 'zustand'
import type { ExportInfo, ExportOptions } from '../../../shared/types.ts'
import { api } from '../api.ts'
import { ensureSaved } from './session.ts'
import { get, toast } from './store.ts'

/** The exports of this project. They run on the server, also when this page is closed. */
export const useExports = create<{ list: ExportInfo[]; loaded: string }>()(() => ({ list: [], loaded: '' }))
const runs = (e: ExportInfo) => e.status === 'queued' || e.status === 'running'
let timer = 0
export async function watchExports() {
  clearTimeout(timer)
  const { id } = get().project
  if (!id) { useExports.setState({ list: [], loaded: '' }); return }
  const before = useExports.getState()
  try {
    const list = await api.exports(id)
    if (get().project.id !== id) return
    if (before.loaded === id) for (const e of list) {
      const old = before.list.find((x) => x.id === e.id)
      if (old && runs(old) && e.status === 'done' && get().dialog !== 'export') toast('Your video is ready.', 'good', { label: 'Download', run: () => download(e) })
      if (old && runs(old) && e.status === 'failed') toast(`The export did not work: ${e.error ?? 'unknown reason'}`, 'error')
    }
    useExports.setState({ list, loaded: id })
  } catch { /* the next look will tell */ }
  if (useExports.getState().list.some(runs)) timer = window.setTimeout(watchExports, 500)
}
export function download(e: ExportInfo) { const a = document.createElement('a'); a.href = `/api/exports/${e.id}/file?download=1`; a.download = ''; document.body.append(a); a.click(); a.remove() }
export async function startExport(o: ExportOptions) {
  const id = await ensureSaved()
  const e = await api.startExport(id, o)
  useExports.setState({ list: [e, ...useExports.getState().list], loaded: id })
  watchExports()
  return e
}
export const active = () => useExports.getState().list.find(runs)

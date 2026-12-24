import { Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Project } from '../../../shared/types.ts'
import { projectDuration } from '../../../shared/time.ts'
import { api } from '../api.ts'
import { FORMATS } from '../model/presets.ts'
import { openProject } from '../state/session.ts'
import { edit, set, useStore } from '../state/store.ts'
import { Btn } from './controls.tsx'
import { importDialog } from './Library.tsx'
import { posterOf } from './strips.tsx'

export const coverOf = (p: Project) => { const c = p.clips[0] ?? p.overlays?.[0]; return c ? posterOf(c.mediaId) : null }
export const ago = (s?: string) => {
  if (!s) return ''
  const m = (Date.now() - new Date(s).getTime()) / 60000
  return m < 1 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 60 * 20 ? `${Math.round(m / 60)} h ago` : new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: m > 60 * 24 * 300 ? 'numeric' : undefined })
}
export const lengthText = (s: number) => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}` }

/** What the viewer shows while there is nothing to see. */
export function Empty() {
  const project = useStore((s) => s.project), files = useStore((s) => (s.project.bin?.length ?? 0) + s.uploads.length > 0), [recent, setRecent] = useState<Project[]>([])
  useEffect(() => { if (!project.id) api.projects().then((l) => setRecent(l.filter((p) => projectDuration(p) > 0).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, 4)), () => {}) }, [project.id])
  return (
    <div className="empty">
      {files ? <><h1>Now put your clips in order</h1><p>Drag them to the timeline, or double-click them in the library.</p></> : <>
        <h1>Drop your footage anywhere</h1>
        <p>Videos, sounds and images, straight from your camera or phone.</p>
        <Btn kind="main" onClick={importDialog}><Upload size={16} />Choose files</Btn>
      </>}
      <div className="empty-f" role="group" aria-label="Format">{FORMATS.slice(0, 4).map((f) => <button type="button" key={f.id} className={project.width === f.w && project.height === f.h ? 'on' : ''} onClick={() => edit('Format', (p) => ({ ...p, width: f.w, height: f.h, editorRev: 'fixed' }))}><i style={{ aspectRatio: `${f.w} / ${f.h}`, ...(f.w >= f.h ? { width: 24 } : { height: 24 }) }} />{f.name}<span>{f.hint}</span></button>)}</div>
      {!files && recent.length > 0 && <div className="recent"><div className="recent-h"><h2>Go on with</h2><button type="button" className="linkish" onClick={() => set({ dialog: 'projects' })}>All projects</button></div><div className="recent-l">{recent.map((p) => <button type="button" key={p.id} onClick={() => openProject(p.id)}><span className="cover">{coverOf(p) && <img src={coverOf(p) as string} alt="" />}<em>{lengthText(projectDuration(p))}</em></span><b>{p.name}</b><i>{ago(p.updatedAt)}</i></button>)}</div></div>}
    </div>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AudioLines,
  Check,
  CircleAlert,
  Copy,
  Download,
  FileVideo2,
  Film,
  Layers,
  LoaderCircle,
  Plus,
  Settings2,
  Trash2,
  X
} from 'lucide-react'
import { api, fileURL, projectURL, type Job } from './api'
import { clamp, clockTime, newProject, projectDuration, timecode, type Media, type Project } from './model'
import { MiniWave } from './Library'
export function Modal({
  title,
  children,
  close,
  wide
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
}) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section className={'modal ' + (wide ? 'large' : '')} role="dialog" aria-label={title} aria-modal>
        <div className="modal-header">
          <h2>{title}</h2>
          <button title="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
type Base = { close: () => void; p: Project; flush: () => Promise<boolean>; notify: (s: string) => void }
export function ProjectForm({
  p,
  create,
  close,
  flush,
  notify,
  apply
}: Base & { create: boolean; apply: (p: Project) => void }) {
  const [doc, set] = useState(create ? { ...p, ...newProject() } : p)
  const [pending, setPending] = useState(false)
  const presets = [
    [1920, 1080],
    [1080, 1920],
    [1080, 1080],
    [1280, 720],
    [3840, 2160],
    [1080, 1350]
  ]
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!doc.name.trim()) return
    if (!create) {
      apply({ ...doc, name: doc.name.trim() })
      close()
      return
    }
    setPending(true)
    try {
      if (!(await flush())) {
        close()
        return
      }
      const created = await api<Project>(
        'projects',
        'POST',
        newProject(doc.name.trim(), doc.width, doc.height, doc.fps)
      )
      location.assign(projectURL(created.id))
    } catch (e) {
      notify((e as Error).message)
      setPending(false)
    }
  }
  return (
    <Modal close={close} title={create ? 'New project' : 'Project settings'}>
      <form onSubmit={submit} className="project-form">
        <label>
          Project name
          <input
            required
            maxLength={200}
            value={doc.name}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => set({ ...doc, name: e.target.value })}
          />
        </label>
        <h4>Canvas</h4>
        <div className="format-grid">
          {presets.map(([width, height], i) => (
            <button
              type="button"
              className={doc.width === width && doc.height === height ? 'chosen' : ''}
              key={i}
              onClick={() => set({ ...doc, width, height })}
            >
              <span
                style={{
                  aspectRatio: width + '/' + height,
                  width: width > height ? 26 : 'auto',
                  height: width <= height ? 20 : 'auto'
                }}
              />
              {['1080p', 'Portrait', 'Square', '720p', '4K UHD', 'Social'][i]}
            </button>
          ))}
        </div>
        <div className="form-fields">
          {(['width', 'height'] as const).map((k) => (
            <label key={k}>
              {k === 'width' ? 'Width' : 'Height'}
              <input
                required
                type="number"
                min="1"
                max="16384"
                value={doc[k] || ''}
                onChange={(e) => set({ ...doc, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
          <label>
            Frame rate
            <select value={doc.fps} onChange={(e) => set({ ...doc, fps: +e.target.value })}>
              {[...new Set([23.976, 24, 25, 29.97, 30, 50, 59.94, 60, p.fps])].map((n) => (
                <option key={n} value={n}>
                  {n} fps
                </option>
              ))}
            </select>
          </label>
        </div>
        {doc.width * doc.height > 33554432 && <p>Choose a canvas with fewer than 33.6 million pixels.</p>}
        <footer>
          <button type="button" className="chip" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!doc.name.trim() || pending || doc.width * doc.height > 33554432}
          >
            {create ? 'Create project' : 'Apply changes'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
export function Projects({
  p,
  create,
  settings,
  close,
  flush,
  notify,
  duplicate
}: Base & { create: () => void; settings: () => void; duplicate: () => void }) {
  const [projects, set] = useState<Project[]>([]),
    [confirm, ask] = useState('')
  useEffect(() => {
    api<{ projects: Project[] }>('projects')
      .then((data) => set([...data.projects].reverse()))
      .catch((e) => notify(e.message))
  }, [])
  async function remove(id: string) {
    try {
      if (confirm !== id) {
        ask(id)
        return
      }
      if (!(await flush())) return close()
      await api('projects/' + id, 'DELETE')
      if (id === p.id) {
        location.assign('/')
        return
      }
      set((v) => v.filter((x) => x.id !== id))
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <Modal close={close} title="Projects" wide>
      <div className="row project-actions">
        <button className="primary" onClick={create}>
          <Plus />
          New project
        </button>
        <button className="chip" onClick={duplicate}>
          <Copy />
          Save a copy
        </button>
        <button className="chip" onClick={settings}>
          <Settings2 />
          Settings
        </button>
      </div>
      <div className="project-list scroll">
        {projects.map((d) => {
          const doc = d.id === p.id ? p : d
          return (
            <div key={doc.id} className="project-row">
              <button
                onClick={async () => {
                  if (doc.id !== p.id && (await flush())) location.assign(projectURL(doc.id))
                  else close()
                }}
              >
                {doc.clips.length ? <img src={fileURL(doc.clips[0].mediaId, 'thumb')} alt="" /> : <Film />}
                <div>
                  <b>{doc.name}</b>
                  <small>
                    {doc.width} × {doc.height} · {doc.fps} fps · {clockTime(projectDuration(doc))}
                  </small>
                </div>
                {doc.id === p.id && <Check />}
              </button>
              <button title="Delete project" className="danger" onClick={() => remove(doc.id)}>
                {confirm === doc.id ? 'Confirm delete' : <Trash2 />}
              </button>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
export function Source({
  source: m,
  add,
  close,
  remove
}: {
  source: Media
  close: () => void
  remove: () => Promise<void>
  add: (kind: 'audio' | 'overlay' | undefined, from: number, to: number) => void
}) {
  const [confirm, ask] = useState(false)
  const video = useRef<HTMLVideoElement>(null),
    audio = useRef<HTMLAudioElement>(null)
  const [from, markIn] = useState(0),
    [to, markOut] = useState(m.duration ?? 5)
  function mark(isIn: boolean) {
    const player = video.current ?? audio.current
    if (!player) return
    if (isIn) markIn(clamp(player.currentTime, 0, to - 0.001))
    else markOut(clamp(player.currentTime, from + 0.001, m.duration!))
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key.toLowerCase() === 'i') mark(true)
      if (e.key.toLowerCase() === 'o') mark(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <Modal title={m.name} close={close} wide>
      <div className="source-player">
        {m.type === 'image' ? (
          <img src={fileURL(m.id)} />
        ) : m.type === 'video' ? (
          <video controls ref={video} src={fileURL(m.id)} />
        ) : (
          <>
            <MiniWave id={m.id} />
            <audio ref={audio} src={fileURL(m.id)} controls />
          </>
        )}
      </div>
      {m.duration !== null && (
        <div className="source-range">
          <div className="source-highlight">
            <i
              style={{ left: (100 * from) / m.duration + '%', width: (100 * (to - from)) / m.duration + '%' }}
            />
          </div>
          <div className="row">
            <button className="chip" onClick={() => mark(true)} title="Mark in (I)">
              In · {from.toFixed(2)}s
            </button>
            <button className="chip" onClick={() => mark(false)} title="Mark out (O)">
              Out · {to.toFixed(2)}s
            </button>
            <button
              onClick={() => {
                markIn(0)
                markOut(m.duration!)
              }}
            >
              Reset
            </button>
            <span className="flex" />
            <span>{(to - from).toFixed(2)} s selected</span>
          </div>
        </div>
      )}
      <div className="detail">
        <span>
          {m.width ? m.width + ' × ' + m.height : 'Audio'}
          {m.duration ? ' · ' + m.duration.toFixed(2) + ' s' : ''}
        </span>
        <a className="chip" download href={fileURL(m.id, 'file')}>
          <Download />
          Original
        </a>
      </div>
      <footer>
        <button className="danger" title="Delete media" onClick={() => (confirm ? remove() : ask(true))}>
          {confirm ? 'Delete permanently' : <Trash2 />}
        </button>
        <i />
        {m.hasAudio && m.type === 'video' && (
          <button className="chip" onClick={() => add('audio', from, to)}>
            <AudioLines />
            Audio only
          </button>
        )}
        {m.type !== 'audio' && (
          <button className="chip" onClick={() => add('overlay', from, to)}>
            <Layers />
            Overlay
          </button>
        )}
        <button className="primary" onClick={() => add(undefined, from, to)}>
          <Plus />
          Add to timeline
        </button>
      </footer>
    </Modal>
  )
}
export const running = (j: Job) => j.status === 'queued' || j.status === 'running'
export function Exports({
  p,
  close,
  flush,
  notify,
  jobs,
  refresh,
  settings
}: Base & { jobs: Job[]; refresh: () => void; settings: () => void }) {
  const [pending, setPending] = useState(false)
  async function start() {
    setPending(true)
    try {
      if (!(await flush())) return close()
      await api('projects/' + p.id + '/exports', 'POST')
      refresh()
    } catch (e) {
      notify((e as Error).message)
    } finally {
      setPending(false)
    }
  }
  async function cancel(j: Job) {
    try {
      await api('exports/' + j.id, 'DELETE')
      refresh()
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return (
    <Modal title="Export video" close={close} wide>
      <div className="export-info">
        {p.clips.length ? <img src={fileURL(p.clips[0].mediaId, 'thumb')} /> : <FileVideo2 />}
        <div>
          <b>{p.name}.mp4</b>
          <small>
            {p.width} × {p.height} · {p.fps} fps · {timecode(projectDuration(p), p.fps)}
          </small>
          <small>H.264 · AAC stereo</small>
        </div>
        <button title="Project settings" onClick={settings}>
          <Settings2 />
        </button>
      </div>
      <button className="primary wide" onClick={start} disabled={!projectDuration(p) || pending}>
        <Download />
        {pending ? 'Starting…' : 'Export MP4'}
      </button>
      <p className="subtle">Exports continue on the server while you edit or close this tab.</p>
      {jobs.length > 0 && (
        <>
          <h4>Export history</h4>
          <div className="jobs scroll">
            {jobs.map((j) => (
              <div key={j.id} className="job">
                {running(j) ? (
                  <LoaderCircle className="spin" />
                ) : j.status === 'done' ? (
                  <Check className="ok" />
                ) : j.status === 'failed' ? (
                  <CircleAlert className="danger" />
                ) : (
                  <X />
                )}
                <div>
                  <b>{j.name}</b>
                  <small>
                    {new Date(j.createdAt).toLocaleString()} ·{' '}
                    {running(j)
                      ? (j.status === 'queued' ? 'Queued' : 'Rendering') +
                        ' ' +
                        Math.floor(j.progress * 100) +
                        '%'
                      : j.status === 'done'
                        ? 'Ready'
                        : j.error || 'Cancelled'}
                  </small>
                  {running(j) && <progress value={j.progress} max={1} />}
                </div>
                {running(j) && (
                  <button className="chip" onClick={() => cancel(j)}>
                    Cancel
                  </button>
                )}
                {j.status === 'done' && (
                  <a className="chip" href={'/api/exports/' + j.id + '/file'} download>
                    <Download />
                    Download
                  </a>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
export function Shortcuts({ close }: { close: () => void }) {
  const rows = [
    ['Play / pause', 'Space'],
    ['Step one frame', '←  →'],
    ['Step one second', '⇧ ←  →'],
    ['Start / end', 'Home  End'],
    ['Select tool', 'V'],
    ['Blade tool', 'B'],
    ['Split at playhead', 'S'],
    ['Add marker', 'M'],
    ['Snapping', 'N'],
    ['Add text', 'T'],
    ['Undo', '⌘ Z'],
    ['Redo', '⌘ ⇧ Z'],
    ['Copy / paste', '⌘ C / V'],
    ['Duplicate', '⌘ D'],
    ['Delete', '⌫'],
    ['Ripple delete', '⇧ ⌫'],
    ['Zoom in / out', '+  −'],
    ['Fit timeline', '⇧ Z'],
    ['Import files', '⌘ I'],
    ['Export video', '⌘ E'],
    ['Save now', '⌘ S'],
    ['Slip source', '⇧ Drag'],
    ['Ripple trim', '⇧ Trim'],
    ['Bypass snap', 'Alt Drag'],
    ['Shortcuts', '?']
  ]
  return (
    <Modal title="Keyboard shortcuts" close={close} wide>
      <div className="shortcut-list">
        {rows.map(([name, key]) => (
          <div className="detail" key={name}>
            <span>{name}</span>
            <kbd>{navigator.platform.includes('Mac') ? key : key.replace('⌘', 'Ctrl')}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  )
}

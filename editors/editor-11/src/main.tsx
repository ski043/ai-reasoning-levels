import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpFromLine,
  ChevronDown,
  ChevronRight,
  CloudCheck,
  CloudOff,
  Copy,
  Download,
  Film,
  FolderOpen,
  History,
  Keyboard,
  LoaderCircle,
  Mic,
  Plus,
  Settings2,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import './styles.css'
import { Preview } from './Monitor'
import { Timeline } from './Timeline'
import { Inspector } from './Inspector'
import { Library, Nav } from './Library'
import { api, clock, makeClip, s, snap, useStudio, type Project } from './model'
import { clamp, end } from '../shared/edit.js'

const modKey = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'
const shortcuts = [
  ['Play / pause', 'Space'],
  ['Previous / next frame', '←  →'],
  ['Previous / next cut', '↑  ↓'],
  ['Skip one second', 'Shift  ←  →'],
  ['Start / end', 'Home  End'],
  ['Play faster / stop', 'L  K'],
  ['Jump back one second', 'J'],
  ['Loop playback', 'R'],
  ['Fullscreen preview', 'F'],
  ['Undo', modKey + ' Z'],
  ['Redo', modKey + ' Shift Z'],
  ['Import files', modKey + ' I'],
  ['Save project', modKey + ' S'],
  ['Export', modKey + ' E'],
  ['Select / blade', 'V  B'],
  ['Split at playhead', 'S'],
  ['Delete', 'Backspace'],
  ['Ripple delete', 'Shift Backspace'],
  ['Duplicate', modKey + ' D'],
  ['Copy / paste', modKey + ' C / V'],
  ['Add text', 'T'],
  ['Close video gaps', 'G'],
  ['Toggle marker', 'M'],
  ['Toggle snapping', 'N'],
  ['Zoom timeline', '−  +'],
  ['Fit timeline', 'Shift Z'],
  ['Keyboard shortcuts', '?'],
]
function keydown(e: KeyboardEvent) {
  if (!s.p) return
  if (e.key === 'Escape' && s.modal) {
    s.show(null)
    return
  }
  if (
    (e.target instanceof HTMLInputElement && !(e.target.type === 'range' && e.key === ' ')) ||
    e.target instanceof HTMLSelectElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return
  const key = e.key.toLowerCase()
  if (key === 'escape') {
    if (s.modal) s.show(null)
    else {
      s.select(null)
      s.tool = 'pointer'
      s.update()
    }
    return
  }
  if (s.modal) return
  if (e.metaKey || e.ctrlKey) {
    switch (key) {
      case 'z':
        s.undo(e.shiftKey)
        break
      case 'y':
        s.undo(true)
        break
      case 's':
        s.flush()
          .then(() => s.toast('Project saved.'))
          .catch(s.handle)
        break
      case 'i':
        s.openFile?.()
        break
      case 'e':
        s.show('exports')
        break
      case 'd':
        s.duplicate()
        break
      case 'c':
        if (s.selected && s.current) s.clipboard = { lane: s.selected.lane, item: s.current }
        break
      case 'v':
        s.duplicate(true)
        break
      case 'x':
        if (s.selected && s.current) {
          s.clipboard = { lane: s.selected.lane, item: s.current }
          s.remove()
        }
        break
      default:
        return
    }
  } else {
    switch (key) {
      case ' ':
        if (!e.repeat) s.toggle()
        break
      case 'k':
        s.pause()
        break
      case 'l':
        s.play(s.playing ? Math.min(2, s.speed + 0.5) : 1)
        break
      case 'j':
        s.seek(s.time - 1, true)
        break
      case 'r':
        s.loop = !s.loop
        s.update()
        break
      case 'arrowleft':
      case 'arrowright':
        s.pause()
        s.seek(snap(s.time + (key === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / s.p.fps), s.p.fps), true)
        break
      case 'arrowup':
      case 'arrowdown': {
        const times = [0, ...s.p.clips.flatMap((c) => [c.start, end(c)]), s.total].sort((a, b) => a - b)
        const next =
          key === 'arrowup'
            ? times.reverse().find((t) => t < s.time - 0.0001)
            : times.find((t) => t > s.time + 0.0001)
        if (next != null) s.seek(next, true)
        break
      }
      case 'home':
        s.seek(0, true)
        break
      case 'end':
        s.seek(s.total, true)
        break
      case 'f':
        s.fullScreen?.()
        break
      case 'b':
        s.tool = 'blade'
        s.update()
        break
      case 'v':
        s.tool = 'pointer'
        s.update()
        break
      case 's':
        s.split()
        break
      case 't':
        s.addTitle()
        break
      case 'g':
        s.compact()
        break
      case 'm':
        s.marker()
        break
      case 'n':
        s.magnetic = !s.magnetic
        s.update()
        break
      case 'delete':
      case 'backspace':
        s.remove(e.shiftKey)
        break
      case '?':
        s.show('keys')
        break
      case 'z':
        if (e.shiftKey) {
          s.zoom = 0
          s.update()
        } else return
        break
      case '-':
      case '=':
      case '+': {
        const btn = document.querySelector<HTMLButtonElement>(
          '[title^="Zoom ' + (key === '-' ? 'out' : 'in') + ' ("]',
        )
        btn?.click()
        break
      }
      default:
        return
    }
  }
  e.preventDefault()
}
function Header() {
  const { p } = useStudio()
  const running = s.running[0]
  return (
    <header>
      <button className="brand" title="Projects" onClick={() => s.show('projects')}>
        <img src="/vela.svg" />
        Vela
      </button>
      <div className="header-split" />
      <button className="project-picker" onClick={() => s.show('projects')} title="Open projects">
        <FolderOpen size={17} />
        Projects
      </button>
      <ChevronRight className="crumb" size={14} />
      <button
        className="project-name"
        title="Rename or change project settings"
        onClick={() => s.show('settings')}
      >
        <span>{p.name}</span>
        <ChevronDown size={14} />
      </button>
      <button
        className="saved"
        title="Save now (⌘ S)"
        onClick={() =>
          s
            .flush()
            .then(() => s.toast('Project saved.'))
            .catch(s.handle)
        }
      >
        {s.dirty ? s.status === 'Saving…' ? <LoaderCircle className="spin" /> : <CloudOff /> : <CloudCheck />}
        {s.status}
      </button>
      <div className="flex-end header-end">
        <button title="Keyboard shortcuts (?)" onClick={() => s.show('keys')}>
          <Keyboard size={19} />
        </button>
        <button title="Export history" onClick={() => s.show('exports')}>
          <History />
        </button>
        <div className="header-split" />
        <button className="secondary" onClick={() => s.show('create')}>
          <Plus />
          New project
        </button>
        <button
          className="primary export-btn"
          onClick={() => {
            s.show('exports')
            s.poll()
          }}
        >
          {running ? <LoaderCircle className="spin" /> : <ArrowUpFromLine />}
          {running ? 'Exporting ' + Math.round(running.progress * 100) + '%' : 'Export'}
        </button>
      </div>
    </header>
  )
}
function Settings({ create = false }: { create?: boolean }) {
  const [name, setName] = useState(create ? 'Untitled project' : s.p.name)
  const [width, setWidth] = useState(create ? 1920 : s.p.width),
    [height, setHeight] = useState(create ? 1080 : s.p.height),
    [fps, setFPS] = useState(create ? 30 : s.p.fps)
  const resolutions: [[number, number], ...Array<[number, number]>] = [
    [1920, 1080],
    [1080, 1920],
    [1080, 1080],
    [1080, 1350],
    [1280, 720],
    [3840, 2160],
  ]
  return (
    <form
      className="settings"
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        const props = { name: name.trim(), width, height, fps }
        if (create) void s.open(undefined, props)
        else {
          s.commit({ ...s.p, ...props })
          s.show(null)
        }
      }}
    >
      <label>
        Name
        <input
          placeholder="Untitled project"
          maxLength={200}
          required
          autoFocus
          onFocus={(e) => e.target.select()}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="resolution-grid">
        {resolutions.map(([a, b], k) => (
          <button
            type="button"
            className={a === width && b === height ? 'on' : ''}
            key={k}
            onClick={() => {
              setWidth(a)
              setHeight(b)
            }}
          >
            <i style={{ width: 26 * Math.min(1.35, a / b), height: 26 * Math.min(1, (b / a) * 1.35) }} />
            {['16:9 · HD', '9:16 · Reel', '1:1 · Square', '4:5 · Social', '16:9 · 720p', '16:9 · 4K'][k]}
          </button>
        ))}
      </div>
      <div className="split-buttons">
        <label>
          Width
          <input
            type="number"
            min={1}
            max={8192}
            required
            value={width || ''}
            onChange={(e) => setWidth(+e.target.value)}
          />
        </label>
        <label>
          Height
          <input
            type="number"
            min={1}
            max={8192}
            required
            value={height || ''}
            onChange={(e) => setHeight(+e.target.value)}
          />
        </label>
        <label>
          Frame rate
          <input
            type="number"
            min={1}
            max={240}
            step="any"
            list="rates"
            value={fps || ''}
            onChange={(e) => setFPS(+e.target.value)}
            required
          />
          <datalist id="rates">
            {[23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </datalist>
        </label>
      </div>
      <div className="dialog-actions">
        <button type="button" className="secondary" onClick={() => s.show(null)}>
          Cancel
        </button>
        <button className="primary" disabled={!name.trim()}>
          {create ? 'Create project' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}
function ProjectList() {
  const [projects, setProjects] = useState<Project[]>([])
  const [removing, remove] = useState('')
  const load = () =>
    s
      .flush()
      .then(() => api<{ projects: Project[] }>('projects'))
      .then((r) => setProjects(r.projects.reverse()))
      .catch(s.handle)
  useEffect(() => {
    void load()
  }, [])
  const del = async (p: Project) => {
    await api('projects/' + p.id, 'DELETE')
    if (p.id === s.p.id) await s.open(projects.find((q) => q.id !== p.id)?.id)
    else await load()
  }
  return (
    <>
      <div className="project-actions">
        <button className="primary" onClick={() => s.show('create')}>
          <Plus />
          New project
        </button>
        <button className="secondary" onClick={() => s.sample().catch(s.handle)}>
          <Film />
          Open sample
        </button>
      </div>
      <div className="scroll-list">
        {projects.map((p) => (
          <div key={p.id} className="row">
            <button className="row-info" onClick={() => s.open(p.id)}>
              <b>
                {p.name}
                {p.id === s.p.id ? ' · Current' : ''}
              </b>
              <small>
                {p.width} × {p.height} · {p.fps} fps
              </small>
            </button>
            {removing === p.id ? (
              <>
                <button className="danger" onClick={() => del(p).catch(s.handle)}>
                  Confirm delete
                </button>
                <button onClick={() => remove('')}>
                  <X />
                </button>
              </>
            ) : (
              <>
                <button
                  title="Duplicate project"
                  onClick={() => s.open(undefined, { ...p, name: p.name + ' copy' })}
                >
                  <Copy />
                </button>
                <button title="Delete project" onClick={() => remove(p.id)}>
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
function Exports() {
  const { p } = s
  return (
    <>
      <div className="export-summary">
        <Film size={24} />
        <div className="row-info">
          <b>{p.name}.mp4</b>
          <small>H.264 · AAC · {clock(s.total, p.fps)}</small>
        </div>
        <button className="secondary" onClick={() => s.show('settings')}>
          {p.width} × {p.height} · {p.fps} fps <Settings2 />
        </button>
      </div>
      <button className="primary wide" disabled={!s.total || s.busy} onClick={s.export}>
        <ArrowUpFromLine />
        {s.total ? 'Export MP4' : 'Add media or text to export'}
      </button>
      {s.jobs.length > 0 && (
        <>
          <h3>Export history</h3>
          <div className="scroll-list">
            {s.jobs.map((j) => {
              const running = ['queued', 'running'].includes(j.status)
              return (
                <div className="row export-row" key={j.id}>
                  <div className="row-info">
                    <b>{j.name}.mp4</b>
                    <small>
                      {j.status === 'done' ? 'Ready' : j.error || j.status}
                      {running ? ' · ' + Math.round(j.progress * 100) + '%' : ''}
                    </small>
                    {running && <progress value={j.progress} max={1} />}
                  </div>
                  {running && (
                    <button
                      className="secondary"
                      onClick={() =>
                        api('exports/' + j.id, 'DELETE')
                          .then(s.poll)
                          .catch(s.handle)
                      }
                    >
                      Cancel
                    </button>
                  )}
                  {j.status === 'done' && (
                    <a className="secondary" href={'/api/exports/' + j.id + '/file'} download>
                      <Download />
                      Download
                    </a>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
function Record() {
  const [recording, setRecording] = useState(false),
    [elapsed, setElapsed] = useState(0)
  const recorder = useRef<MediaRecorder | null>(null)
  const [error, setError] = useState('')
  const live = useRef(true)
  useEffect(
    () => () => {
      live.current = false
      const r = recorder.current
      if (r && r.state !== 'inactive') r.stop()
      r?.stream.getTracks().forEach((t) => t.stop())
      s.pause()
    },
    [],
  )
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!live.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const r = new MediaRecorder(stream)
      const at = s.time,
        now = Date.now(),
        chunks: Blob[] = []
      const timer = setInterval(() => setElapsed((Date.now() - now) / 1000), 100)
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
        if (!live.current) return
        const file = new File(
          chunks,
          'Voiceover ' + new Date().toLocaleTimeString() + (/mp4/.test(r.mimeType) ? '.m4a' : '.webm'),
          { type: r.mimeType },
        )
        s.pause()
        s.show(null)
        void s.import([file], (m) => s.addMedia(m, 'audio', at))
      }
      r.start()
      recorder.current = r
      setRecording(true)
      if (s.total > s.time) s.play()
    } catch {
      setError('Microphone unavailable. Allow microphone access on localhost or HTTPS and try again.')
    }
  }
  return (
    <div className="record">
      <div className="mic">
        <Mic size={30} />
      </div>
      <h2>{recording ? clock(elapsed) : 'Record at ' + clock(s.time, s.p.fps)}</h2>
      <p>
        {error ||
          'Use headphones to keep playback out of your recording. Closing this window discards the take.'}
      </p>
      {recording ? (
        <button className="primary" onClick={() => recorder.current?.stop()}>
          <Square fill="currentColor" />
          Stop and add
        </button>
      ) : (
        <button className="primary" onClick={start}>
          Start recording
        </button>
      )}
    </div>
  )
}
function Modal() {
  const key = s.modal
  if (!key) return null
  const title = {
    projects: 'Projects',
    create: 'New project',
    settings: 'Project settings',
    exports: 'Export video',
    keys: 'Keyboard shortcuts',
    record: 'Voiceover',
    rename: 'Rename',
  }[key]
  return (
    <div
      className="dialog-shade"
      onPointerDown={(e) => {
        if (e.currentTarget === e.target) s.show(null)
      }}
    >
      <div className={'dialog ' + key} role="dialog" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          <button title="Close" onClick={() => s.show(null)}>
            <X />
          </button>
        </div>
        {key === 'projects' ? (
          <ProjectList />
        ) : key === 'create' || key === 'settings' ? (
          <Settings create={key === 'create'} />
        ) : key === 'exports' ? (
          <Exports />
        ) : key === 'record' ? (
          <Record />
        ) : (
          <div className="shortcut-list">
            {shortcuts.map(([label, key]) => (
              <div key={label}>
                {label}
                <kbd>{key}</kbd>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
function App() {
  useStudio()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dropping, setDrop] = useState(false)
  const [size, setSize] = useState(Number(localStorage.getItem('vela.trackHeight')) || 0)
  useEffect(() => {
    s.openFile = () => fileInput.current?.click()
    void s.init()
    addEventListener('keydown', keydown)
    return () => removeEventListener('keydown', keydown)
  }, [])
  if (s.failure)
    return (
      <div className="loading">
        {s.failure}
        <a href="/">Open the editor</a>
      </div>
    )
  if (!s.p)
    return (
      <div className="loading">
        <img width="48" src="/vela.svg" />
        <LoaderCircle className="spin" />
      </div>
    )
  return (
    <main
      style={size ? ({ '--timeline': size + 'vh' } as React.CSSProperties) : undefined}
      onDragOverCapture={(e) => {
        if (e.dataTransfer.types.includes('Files')) setDrop(!(e.target as Element).closest('.lane'))
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrop(false)
      }}
      onDropCapture={() => setDrop(false)}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) void s.import([...e.dataTransfer.files])
        const picture = (e.target as Element).closest('.picture')
        if (!picture) return
        const r = picture.getBoundingClientRect()
        const x = clamp((e.clientX - r.x) / r.width, 0, 1),
          y = clamp((e.clientY - r.y) / r.height, 0, 1)
        const text = e.dataTransfer.getData('vela/text')
        if (text) s.addTitle({ ...JSON.parse(text), x, y })
        const m = s.assets.get(e.dataTransfer.getData('vela/media'))
        if (m) {
          if (m.type === 'audio' || !s.p.clips.length) s.addMedia(m)
          else if (s.canEdit('overlays'))
            s.insert('overlays', { ...makeClip(m, snap(s.time, s.p.fps)), x, y, scale: 0.4 })
        }
      }}
    >
      <input
        hidden
        type="file"
        multiple
        ref={fileInput}
        accept="image/*,video/*,audio/*,.mov,.mkv,.m4a,.avi,.heic,.flac"
        onChange={(e) => {
          void s.import([...e.target.files!])
          e.target.value = ''
        }}
      />
      <Header />
      <div className="workspace">
        <Nav />
        <Library />
        <Preview />
        <Inspector />
      </div>
      <div
        className="resizer"
        onPointerDown={() => {
          const move = (v: PointerEvent) => {
            const n = clamp(((innerHeight - v.clientY - 8) / innerHeight) * 100, 23, 60)
            localStorage.setItem('vela.trackHeight', '' + n)
            setSize(n)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
            once: true,
          })
        }}
        onDoubleClick={() => {
          setSize(0)
          localStorage.removeItem('vela.trackHeight')
        }}
      />
      <Timeline />
      {dropping && (
        <div className="file-drop">
          <UploadCloud size={35} />
          Drop files to import
        </div>
      )}
      <Modal key={s.modal} />
      {s.notice && (
        <div role="status" className="toast">
          {s.notice}
          <button
            onClick={() => {
              s.notice = ''
              s.update()
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

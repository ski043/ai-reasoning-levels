import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Plus,
  ChevronDown,
  CloudCheck,
  CloudUpload,
  CloudOff,
  Settings2,
  Keyboard,
  History,
  Download,
  ArrowUpFromLine,
  Trash2,
  Copy,
  Scissors,
  AudioLines,
  Music,
  Layers,
  Play,
  Check,
  LoaderCircle,
  X,
  Upload,
  Folder,
  FileVideo,
  Film,
} from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/jetbrains-mono/index.css'
import {
  S,
  init,
  api,
  emit,
  flush,
  jobs,
  openProject,
  createProject,
  importFiles,
  useStudio,
  media,
  find,
  addMedia,
  addTitle,
  laneOf,
  commit,
  select,
  detach,
  patch,
  toast,
  toggle,
  pause,
  step,
  jump,
  seek,
  time,
  tc,
  undo,
  duplicate,
  split,
  remove,
  source,
  refreshMedia,
} from './store'
import { fonts, duration, blank, length, end, active } from '../shared/model'
import Player from './Player'
import Timeline, { marker, zoomTo, trimPatch } from './Timeline'
import Library, { SourceDialog } from './Library'
import Inspector from './Inspector'
import { Dialog, Button, drag, ratio } from './ui'
import './style.css'
import regular from '@fontsource/inter/files/inter-latin-400-normal.woff2?url'
import modern from '@fontsource/inter/files/inter-latin-700-normal.woff2?url'
import heavy from '@fontsource/montserrat/files/montserrat-latin-900-normal.woff2?url'
import display from '@fontsource/anton/files/anton-latin-400-normal.woff2?url'
import serif from '@fontsource/lora/files/lora-latin-600-normal.woff2?url'
import mono from '@fontsource/roboto-mono/files/roboto-mono-latin-500-normal.woff2?url'
import script from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url'
for (const [key, url] of Object.entries({
  Regular: regular,
  Modern: modern,
  Heavy: heavy,
  Display: display,
  Serif: serif,
  Mono: mono,
  Script: script,
})) {
  const face = new FontFace('Rivet' + key, 'url("' + url + '")')
  document.fonts.add(face)
  face.load()
}
const modal = (name) => {
  pause()
  emit({ modal: name, menu: null })
}
function Header() {
  const { p, saved } = S
  const running = S.jobs.find((j) => ['running', 'queued'].includes(j.status))
  return (
    <header className="topbar">
      <button className="brand" onClick={() => modal('projects')} aria-label="Projects">
        <svg viewBox="0 0 34 34" width="31" height="31" fill="currentColor">
          <path d="M7.2 3.5h15.1C31 3.5 34.4 13.1 28 19l-4.2 3.8 5.7 7.7H18.7l-6.2-8.9 9.4-8.5c.9-.9.5-1.8-.7-1.8H2.4Z" />
          <path d="M7.9 15.9h8.6L4.3 28.3H.8Z" />
        </svg>
        Rivet
      </button>
      <i />
      <button className="project-title" title="Open projects" onClick={() => modal('projects')}>
        <Folder size={16} />
        <span>{p.name}</span>
        <ChevronDown size={14} />
      </button>
      <Button label="Project settings and rename" icon={Settings2} onClick={() => modal('settings')} />
      <Button
        className="saved"
        label="Save now (⌘ S)"
        icon={saved === 'Saved' ? CloudCheck : saved === 'Saving' ? CloudUpload : CloudOff}
        onClick={() => flush().catch(() => {})}
      >
        {saved}
      </Button>
      <div className="spacer" />
      <Button className="new-project" label="New project" icon={Plus} onClick={() => modal('new')}>
        New project
      </Button>
      <i />
      <Button icon={Keyboard} size={19} label="Keyboard shortcuts (?)" onClick={() => modal('keys')} />
      <Button icon={History} size={18} label="Export history" onClick={() => modal('jobs')}>
        {running ? Math.floor(running.progress * 100) + '%' : null}
      </Button>
      <Button
        className="primary export"
        icon={ArrowUpFromLine}
        label="Export"
        onClick={() => modal('export')}
      >
        Export
      </Button>
    </header>
  )
}
function Settings({ create }) {
  const [data, set] = useState(create ? blank() : S.p)
  const change = (props) => set({ ...data, ...props })
  function submit(e) {
    e.preventDefault()
    if (!data.name.trim()) return toast('Enter a project name.')
    const config = { name: data.name.trim(), width: +data.width, height: +data.height, fps: +data.fps }
    if (create) createProject({ ...data, ...config }).catch((e) => toast(e.message))
    else {
      commit({ ...S.p, ...config })
      document.title = config.name + ' — Rivet'
      modal('')
    }
  }
  return (
    <Dialog title={create ? 'New project' : 'Project settings'}>
      <form onSubmit={submit}>
        <label className="form-label">
          Project name
          <input
            autoFocus
            required
            maxLength={180}
            value={data.name}
            onFocus={(e) => e.target.select()}
            onChange={(e) => change({ name: e.target.value })}
          />
        </label>
        <h4>Canvas</h4>
        <div className="formats">
          {[
            [1920, 1080],
            [1080, 1920],
            [1080, 1080],
            [1080, 1350],
            [3840, 2160],
          ].map(([width, height], i) => (
            <button
              type="button"
              key={i}
              onClick={() => change({ width, height })}
              className={+data.width === width && +data.height === height ? 'current' : ''}
            >
              <span style={{ aspectRatio: width / height, [width > height ? 'width' : 'height']: 26 }} />
              {i === 4 ? '4K' : ratio({ width, height })}
            </button>
          ))}
        </div>
        <div className="row">
          {['width', 'height', 'fps'].map((k) => (
            <label className="form-label" key={k}>
              {k === 'fps' ? 'Frame rate' : k[0].toUpperCase() + k.slice(1)}
              <input
                required
                type="number"
                min={1}
                max={k === 'fps' ? 240 : 8192}
                step={k === 'fps' ? 0.001 : 1}
                value={data[k]}
                onChange={(e) => change({ [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <footer>
          <Button label="Cancel" onClick={() => modal('')}>
            Cancel
          </Button>
          <button type="submit" className="button primary">
            {create ? 'Create project' : 'Apply changes'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
function Projects() {
  const [projects, set] = useState([])
  useEffect(() => {
    flush()
      .then(() => api('projects'))
      .then((data) => set(data.projects))
      .catch((e) => toast(e.message))
  }, [])
  async function del(p) {
    if (!confirm('Delete “' + p.name + '”? This cannot be undone.')) return
    await api('projects/' + p.id, 'DELETE')
    const updated = projects.filter((x) => x !== p)
    set(updated)
    if (p.id === S.p.id) updated.length ? openProject(updated.at(-1)) : createProject(blank())
  }
  return (
    <Dialog title="Projects" width={530}>
      <div className="project-list scroll">
        {projects.map((p) => (
          <div key={p.id} className="record">
            <button onClick={() => openProject(p)}>
              <Film />
              <div>
                <b>{p.name}</b>
                <small>
                  {p.width} × {p.height} · {p.fps} fps · {tc(duration(p), p.fps)}
                </small>
              </div>
              {p.id === S.p.id && <Check size={15} />}
            </button>
            <Button
              label="Duplicate project"
              icon={Copy}
              onClick={() => createProject({ ...p, name: p.name + ' copy' })}
            />
            <Button label="Delete project" icon={Trash2} onClick={() => del(p)} />
          </div>
        ))}
      </div>
      <footer>
        <Button label="Rename or resize" icon={Settings2} onClick={() => modal('settings')}>
          Settings
        </Button>
        <Button label="New project" icon={Plus} className="primary" onClick={() => modal('new')}>
          New project
        </Button>
      </footer>
    </Dialog>
  )
}
function Exports() {
  const { p } = S,
    [busy, set] = useState(false)
  async function start() {
    try {
      set(true)
      await flush()
      await api('projects/' + S.p.id + '/exports', 'POST')
      await jobs()
      modal('jobs')
    } catch (e) {
      toast(e.message)
    } finally {
      set(false)
    }
  }
  if (S.modal === 'export')
    return (
      <Dialog title="Export video">
        <h3>{p.name}</h3>
        <section className="summary">
          {[
            ['Format', 'MP4 · H.264 + AAC'],
            ['Resolution', p.width + ' × ' + p.height],
            ['Frame rate', p.fps + ' fps'],
            ['Duration', tc(duration(p))],
          ].map(([k, v]) => (
            <div key={k} className="row">
              <span>{k}</span>
              {v}
            </div>
          ))}
        </section>
        <p className="help">
          {duration(p)
            ? 'Rendering continues on the server. Find your downloads in Export history.'
            : 'Add something to the timeline to export.'}
        </p>
        <footer>
          <Button label="Edit settings" onClick={() => modal('settings')}>
            Edit settings
          </Button>
          <Button
            className="primary"
            icon={ArrowUpFromLine}
            label="Export MP4"
            disabled={busy || !duration(p)}
            onClick={start}
          >
            Export MP4
          </Button>
        </footer>
      </Dialog>
    )
  return (
    <Dialog title="Export history" width={520}>
      <div className="scroll project-list">
        {!S.jobs.length && <p className="help">No exports yet.</p>}
        {S.jobs.map((j) => (
          <div className="record" key={j.id}>
            <FileVideo />
            <div className="job">
              <b>{j.name}.mp4</b>
              <small>{j.status === 'done' ? 'Ready' : j.error || j.status}</small>
              {['running', 'queued'].includes(j.status) && <progress value={j.progress} />}
            </div>
            {j.status === 'done' && (
              <a className="button primary" download href={'/api/exports/' + j.id + '/file'}>
                <Download size={15} /> Download
              </a>
            )}
            {['running', 'queued'].includes(j.status) && (
              <>
                {Math.floor(j.progress * 100)}%
                <Button
                  icon={X}
                  label="Cancel export"
                  onClick={async () => {
                    await api('exports/' + j.id, 'DELETE')
                    jobs()
                  }}
                />
              </>
            )}
          </div>
        ))}
      </div>
      <footer>
        <Button label="Close" className="subtle" onClick={() => modal('')}>
          Close
        </Button>
      </footer>
    </Dialog>
  )
}
const shortcuts = [
  ['Space', 'Play / pause'],
  ['←  →', 'Step one frame'],
  ['⇧ ←  →', 'Step ten frames'],
  ['↑  ↓', 'Previous / next edit'],
  ['Home  End', 'Go to start / end'],
  ['L', 'Loop playback'],
  ['S  /  ⌘ B', 'Split at playhead'],
  ['V  /  B', 'Select / blade tool'],
  ['Q  /  W', 'Trim start / end to playhead'],
  ['⌫', 'Delete selection'],
  ['⇧ ⌫', 'Ripple delete'],
  ['R', 'Ripple delete mode'],
  ['T', 'Add text'],
  ['M', 'Toggle marker'],
  ['N', 'Toggle snapping'],
  ['⌘ D', 'Duplicate'],
  ['⌘ C  /  V', 'Copy / paste at playhead'],
  ['⌘ Z  /  ⇧ ⌘ Z', 'Undo / redo'],
  ['−  /  +', 'Timeline zoom'],
  ['⇧ Z', 'Fit timeline'],
  ['⌘ S', 'Save now'],
  ['⌘ E', 'Export'],
]
function Keys() {
  return (
    <Dialog title="Keyboard shortcuts" width={640}>
      <div className="keys">
        {shortcuts.map(([key, msg]) => (
          <div key={key}>
            <span>{msg}</span>
            <kbd>{key}</kbd>
          </div>
        ))}
      </div>
      <p className="help">On Windows and Linux, use Ctrl in place of ⌘.</p>
    </Dialog>
  )
}
function GoTo() {
  const ref = useRef()
  return (
    <Dialog title="Go to timecode">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const parts = ref.current.value.split(':').map(Number)
          const frames = parts.length === 4 ? parts.pop() : 0
          const t = parts.reduce((a, b) => 60 * a + b, 0) + frames / S.p.fps
          if (isFinite(t)) {
            seek(t)
            modal('')
          } else toast('Use HH:MM:SS:FF or seconds.')
        }}
      >
        <input ref={ref} autoFocus onFocus={(e) => e.target.select()} defaultValue={tc(time.now)} />
        <footer>
          <button className="button primary">Go to time</button>
        </footer>
      </form>
    </Dialog>
  )
}
function Modals() {
  if (S.modal === 'source') return <SourceDialog />
  if (['new', 'settings'].includes(S.modal)) return <Settings create={S.modal === 'new'} />
  if (S.modal === 'projects') return <Projects />
  if (['export', 'jobs'].includes(S.modal)) return <Exports />
  if (S.modal === 'keys') return <Keys />
  if (S.modal === 'time') return <GoTo />
  return null
}
function Menu() {
  const { x, y, clip: c, asset: m } = S.menu,
    k = laneOf(c)
  const action = (Icon, label, fn) => (
    <Button
      icon={Icon}
      label={label}
      onClick={() => {
        emit({ menu: null })
        fn()
      }}
    >
      {label}
    </Button>
  )
  return (
    <div
      className="context"
      onPointerDown={(e) => e.stopPropagation()}
      style={{ left: Math.min(x, innerWidth - 208), top: Math.min(y, innerHeight - 250) }}
    >
      {m ? (
        <>
          {action(Play, 'Preview & trim', () => {
            pause()
            emit({ asset: m, modal: 'source' })
          })}
          {action(Plus, 'Add to timeline', () => addMedia(m))}
          {m.type !== 'audio' && action(Layers, 'Add as overlay', () => addMedia(m, 'overlays'))}
          {m.type === 'video' &&
            m.hasAudio &&
            action(Music, 'Add audio only', () => addMedia(m, 'audio'))}
          <a className="button" download={m.name} href={source(m)}>
            <Download size={16} />
            Download original
          </a>
          {action(Trash2, 'Delete media', async () => {
            if (!confirm('Remove ' + m.name + ' from the media library?')) return
            try {
              await flush()
              await api('media/' + m.id, 'DELETE')
              await refreshMedia()
              S.undo = []
              S.redo = []
              emit()
            } catch (e) {
              toast(e.message)
            }
          })}
        </>
      ) : (
        <>
          {action(Scissors, 'Split at playhead', () => split(c))}
          {action(Copy, 'Duplicate', () => duplicate(c))}
          {['clips', 'overlays'].includes(k) &&
            media(c.mediaId).hasAudio &&
            action(AudioLines, 'Detach audio', () => detach(c))}
          {action(Trash2, 'Delete', () => remove(c))}
          {k === 'clips' && action(Trash2, 'Ripple delete', () => remove(c, true))}
        </>
      )}
    </div>
  )
}
let clipboard
function keys(e) {
  if (!S.p || e.target.closest('input,textarea,select,[contenteditable]')) return
  const key = e.key.toLowerCase(),
    cmd = e.metaKey || e.ctrlKey,
    c = find()
  if (key === 'escape') return emit({ menu: null, modal: '', tool: 'select' })
  if (S.modal) return
  const action = cmd
    ? {
        z: () => undo(e.shiftKey),
        y: () => undo(true),
        s: () => flush().catch(() => {}),
        e: () => modal('export'),
        b: () => split(),
        d: () => duplicate(),
        c: () => {
          if (c) clipboard = [c, laneOf(c)]
        },
        v: () => {
          if (clipboard && (!clipboard[0].mediaId || media(clipboard[0].mediaId)))
            duplicate(clipboard[0], time.now, clipboard[1])
        },
      }[key]
    : {
        ' ': toggle,
        arrowleft: () => step(e.shiftKey ? -10 : -1),
        arrowright: () => step(e.shiftKey ? 10 : 1),
        arrowup: () => jump(-1),
        arrowdown: () => jump(1),
        home: () => seek(0),
        end: () => seek(duration(S.p)),
        s: () => split(),
        t: () => {
          emit({ tab: 'Text' })
          addTitle()
        },
        n: () => emit({ snap: !S.snap }),
        m: marker,
        r: () => emit({ ripple: !S.ripple }),
        v: () => emit({ tool: 'select' }),
        b: () => emit({ tool: 'blade' }),
        l: () => emit({ loop: !S.loop }),
        delete: () => remove(c, e.shiftKey || S.ripple),
        backspace: () => remove(c, e.shiftKey || S.ripple),
        '-': () => zoomTo(0.75),
        '=': () => zoomTo(1.35),
        '+': () => zoomTo(1.35),
        z: () => {
          if (e.shiftKey) zoomTo(0)
        },
        '?': () => modal('keys'),
        q: () => {
          if (c && active(c, time.now)) patch(c, trimPatch(c, 'left', time.now))
        },
        w: () => {
          if (c && active(c, time.now)) patch(c, trimPatch(c, 'right', time.now))
        },
      }[key]
  if (action) {
    e.preventDefault()
    action()
  }
}
window.addEventListener('keydown', keys)
window.addEventListener('pointerdown', () => {
  if (S.menu) emit({ menu: null })
})
function App() {
  const { p, fatal, notice } = useStudio()
  const [h, set] = useState(null),
    [dropping, drop] = useState(false)
  if (!p)
    return (
      <div className="splash">
        {fatal ? (
          <>
            <h3>{fatal}</h3>
            <button onClick={init}>Retry</button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </div>
    )
  return (
    <div
      className="studio"
      style={{ '--timeline': h ? h + 'px' : undefined }}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) drop(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) drop(false)
      }}
      onDropCapture={() => drop(false)}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files)
      }}
    >
      <Header />
      <div className="workspace">
        <Library />
        <Player />
        <Inspector />
      </div>
      <div
        className="resize"
        onPointerDown={(e) => {
          const initial = document.querySelector('.timeline').offsetHeight
          drag(e, (_, y) => set(Math.max(170, Math.min(innerHeight - 360, initial - y))))
        }}
        onDoubleClick={() => set(null)}
      />
      <Timeline />
      <Modals />
      {S.menu && <Menu />}
      {dropping && (
        <div className="drop">
          <Upload />
          Drop files to import
        </div>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
init()

import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  ChevronDown,
  CloudCheck,
  CloudUpload,
  FolderClosed,
  Keyboard,
  LoaderCircle,
  PanelRight,
  Settings2,
  UploadCloud,
  X
} from 'lucide-react'
import {
  active,
  allItems,
  byId,
  changeItem,
  clamp,
  duration,
  end,
  insertShot,
  isTitle,
  makeClip,
  makeTitle,
  projectDuration,
  snapFrame,
  splitItem,
  timing,
  trackOf,
  uid,
  type Clip,
  type Item,
  type Media,
  type Title,
  type Track
} from './model'
import { api, loadWorkspace, upload, type Job } from './api'
import { useProject } from './useProject'
import Voiceover from './Voiceover'
import Player, { useTransport } from './Player'
import Inspector from './Inspector'
import Library, { type ImportProgress } from './Library'
import Timeline from './Timeline'
import { Exports, ProjectForm, Projects, Shortcuts, Source, running } from './Dialogs'
import starter from './starter.json'
import { parseCaptions } from './captions'
import './style.css'

type Dialog = 'voiceover' | 'settings' | 'projects' | 'create' | 'shortcuts' | 'export' | Media | null
type Workspace = Awaited<ReturnType<typeof loadWorkspace>>
const fit = () => requestAnimationFrame(() => window.dispatchEvent(new Event('timeline:fit')))

function App({ workspace }: { workspace: Workspace }) {
  const {
    project: p,
    change,
    status,
    flush,
    problem,
    undo,
    canUndo,
    canRedo,
    saveCopy,
    current
  } = useProject(workspace.project, workspace.dirty)
  const [media, setMedia] = useState(workspace.media)
  const [selected, select] = useState<string | null>(
    p.clips[0]?.id ?? p.titles[0]?.id ?? p.audio[0]?.id ?? null
  )
  const [volume, setVolume] = useState(1)
  const recordingStart = useRef(0)
  const [dialog, setDialog] = useState<Dialog>(null),
    [message, setMessage] = useState('')
  const [showInspector, showPanel] = useState(true),
    [dragging, drag] = useState(false),
    [jobs, showJobs] = useState<Job[]>([])
  const [uploads, progress] = useState<(ImportProgress & { file: File })[]>([])
  const [timelineHeight, resize] = useState(+(localStorage.getItem('forma:height') || 37))
  const [initial] = useState(() => {
    const saved = sessionStorage.getItem('forma:time:' + p.id)
    const time = saved ? Number(saved) : p.id === starter.id && p.version === 1 ? 2.2 : 0
    return clamp(time, 0, projectDuration(p))
  })
  const transport = useTransport(p, initial)
  const { playing, time, seek, total, pause } = transport
  const playhead = useRef(time)
  playhead.current = time
  const clipboard = useRef<{ item: Item; track: Track } | null>(null)
  const notice = useRef<number>(0)
  const open = (d: Dialog) => {
    if (d) pause()
    setDialog(d)
  }
  const close = () => setDialog(null)
  const settings = () => open('settings')
  function notify(s: string) {
    clearTimeout(notice.current)
    setMessage(s)
    notice.current = window.setTimeout(() => setMessage(''), 4800)
  }
  function refresh() {
    api<{ exports: Job[] }>('exports')
      .then((d) => showJobs(d.exports.reverse()))
      .catch(() => {})
  }
  const activeJob = jobs.find((j) => j.projectId === p.id && running(j))
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, jobs.some(running) ? 850 : 12000)
    return () => clearInterval(id)
  }, [!!jobs.find(running), dialog === 'export'])
  useEffect(() => {
    document.title = p.name + ' — Forma'
  }, [p.name])
  useEffect(() => {
    if (!playing) sessionStorage.setItem('forma:time:' + p.id, String(time))
  }, [time, playing])
  useEffect(() => {
    if (selected && !byId(p, selected)) select(null)
  }, [p, selected])
  function addItem(item: Item, track: Track) {
    const project = current.current
    if (track === 'clips') {
      const beneath = project.clips.find((c) => active(c, item.start))
      const base = beneath ? splitItem(project, beneath.id, item.start, media) : project
      change({ ...base, clips: insertShot(base.clips, item as Clip) })
    } else change({ ...project, [track]: [...(project[track] ?? []), item] })
    select(item.id)
    seek(item.start, Math.max(projectDuration(project), end(item)))
    if (!total || item.start >= total - 0.01) fit()
  }
  function addMedia(m: Media, kind?: 'overlay' | 'audio', at?: number, from = 0, to = m.duration ?? 5) {
    const track = kind === 'audio' || m.type === 'audio' ? 'audio' : kind === 'overlay' ? 'overlays' : 'clips'
    const project = current.current
    let start =
      at ??
      (track === 'clips'
        ? project.clips.reduce((n, c) => Math.max(n, end(c)), 0)
        : snapFrame(playhead.current, p.fps))
    if (track === 'clips' && at !== undefined) {
      const on = project.clips.find((c) => active(c, start))
      if (on) start = start < on.start + duration(on) / 2 ? on.start : end(on)
    }
    const clip = { ...makeClip(m, Math.max(0, start)), in: from, out: to }
    addItem(track === 'overlays' ? { ...clip, scale: 0.4, x: 0.75, y: 0.73 } : clip, track)
  }
  function dropMedia(id: string, at: number, overlay: boolean, audio = false) {
    const m = media.find((m) => m.id === id)
    if (m) addMedia(m, audio && m.hasAudio ? 'audio' : overlay ? 'overlay' : undefined, at)
  }
  function addTitle(style: Partial<Title> = {}) {
    showPanel(true)
    addItem(makeTitle(snapFrame(playhead.current, p.fps), style), 'titles')
  }
  function importCaptions(titles: Title[]) {
    if (!titles.length) return notify('No valid subtitles were found.')
    const project = current.current
    change({ ...project, titles: [...project.titles, ...titles] })
    select(titles[0].id)
    seek(titles[0].start, Math.max(total, titles[0].end))
    fit()
    notify('Imported ' + titles.length + ' captions.')
  }
  function action(name: string, id = selected ?? '', at?: number) {
    const item = byId(p, id),
      track = trackOf(p, id)
    const t = snapFrame(at ?? time, p.fps)
    if (name === 'undo' || name === 'redo') {
      pause()
      undo(name === 'redo')
      return
    }
    if (name === 'marker') {
      change({
        ...p,
        markers: [
          ...(p.markers ?? []),
          { id: uid(), label: 'Marker ' + ((p.markers?.length ?? 0) + 1), time: t }
        ]
      })
      return
    }
    if (name === 'split') {
      const target =
        item && active(item, t)
          ? item
          : (p.clips.find((c) => active(c, t)) ?? allItems(p).find((i) => active(i, t)))
      const next = target ? splitItem(p, target.id, t, media) : p
      if (next === p) return notify('Move the playhead inside a clip to split it.')
      pause()
      change(next)
      const right = allItems(next).find((i) => !byId(p, i.id))
      if (right) select(right.id)
      if (at != null) seek(at)
      return
    }
    if (name === 'paste' && clipboard.current) {
      const { item, track } = clipboard.current
      if (!isTitle(item) && !media.some((m) => m.id === item.mediaId))
        return notify('The source file has been removed.')
      addItem({ ...timing(item, t), id: uid() }, track)
      return
    }
    if (!item || !track) return
    if (name === 'transition') {
      select(id)
      window.dispatchEvent(new Event('library:cuts'))
    }
    if (name === 'copy') {
      clipboard.current = { item, track }
      notify('Copied to clipboard.')
    }
    if (name === 'duplicate') addItem({ ...timing(item, end(item)), id: uid() }, track)
    if (name === 'delete' || name === 'ripple') {
      pause()
      const rest = p[track]!.filter((i) => i.id !== item.id)
      if (name === 'ripple' && track === 'clips') {
        change({
          ...p,
          clips: (rest as Clip[]).map((c) =>
            c.start >= end(item) - 1e-7 ? { ...c, start: c.start - duration(item) } : c
          )
        })
        seek(item.start)
      } else change({ ...p, [track]: rest })
      select(null)
    }
    if (!isTitle(item) && name === 'detach') {
      const audio = { ...item, id: uid(), muted: false }
      change({ ...changeItem(p, id, { muted: true }), audio: [...p.audio, audio] })
      select(audio.id)
    }
    if (!isTitle(item) && track === 'overlays' && name === 'front')
      change({ ...p, overlays: [...(p.overlays ?? []).filter((i) => i.id !== id), item] })
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && dialog) {
        pause()
        close()
        return
      }
      if (
        dialog ||
        e.defaultPrevented ||
        (e.target as Element).closest?.('input:not([type=range]),textarea,select,[contenteditable=true]')
      )
        return
      const k = e.key.toLowerCase(),
        cmd = e.metaKey || e.ctrlKey
      if (cmd) {
        if (k === 'z' || k === 'y') action(e.shiftKey || k === 'y' ? 'redo' : 'undo')
        else if (k === 's') void flush()
        else if (k === 'd') action('duplicate')
        else if (k === 'c') action('copy')
        else if (k === 'v') action('paste')
        else if (k === 'e') open('export')
        else if (k === 'i') document.querySelector<HTMLInputElement>('[aria-label="Import files"]')?.click()
        else if (k === 'b') action('split')
        else return
      } else if (e.altKey) return
      else if (k === ' ') transport.toggle()
      else if (k === 'arrowright' || k === 'arrowleft')
        transport.step((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? p.fps : 1))
      else if (k === 'home') seek(0)
      else if (k === 'end') seek(total)
      else if (k === 's') action('split')
      else if (k === 't') addTitle()
      else if (k === 'm') action('marker')
      else if (k === 'backspace' || k === 'delete') action(e.shiftKey ? 'ripple' : 'delete')
      else if (k === '?') open('shortcuts')
      else if (k === 'escape') select(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function importFiles(files: File[], target?: { at: number; overlay: boolean; audio: boolean }) {
    drag(false)
    const imported: Media[] = []
    if (!files.length) return
    window.dispatchEvent(new Event('library:media'))
    let index = 0
    async function worker() {
      while (index < files.length) {
        const slot = index++,
          file = files[slot]
        if (/\.(srt|vtt)$/i.test(file.name)) {
          importCaptions(parseCaptions(await file.text()))
          continue
        }
        const ctrl = new AbortController()
        progress((v) => [...v, { file, name: file.name, progress: 0, cancel: () => ctrl.abort() }])
        try {
          const m = await upload(
            file,
            (n) => progress((v) => v.map((d) => (d.file === file ? { ...d, progress: n } : d))),
            ctrl.signal
          )
          imported[slot] = m
          setMedia((prev) => [m, ...prev])
          notify('Imported ' + file.name)
        } catch (e) {
          if (!ctrl.signal.aborted) notify(file.name + ' — ' + (e as Error).message)
        } finally {
          progress((v) => v.filter((d) => d.file !== file))
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (target && imported.length) {
      // Keep file order independent of the upload and probe completion order.
      const original = current.current
      let next = original,
        first: Clip | undefined
      let visualStart = target.at,
        audioStart = target.at
      for (const m of imported.filter(Boolean)) {
        const audio = m.type === 'audio' || (target.audio && m.hasAudio)
        const clip = makeClip(m, audio ? audioStart : visualStart)
        first ??= clip
        if (audio) {
          next = { ...next, audio: [...next.audio, clip] }
          audioStart = end(clip)
        } else {
          if (target.overlay) {
            next = {
              ...next,
              overlays: [...(next.overlays ?? []), { ...clip, scale: 0.4, x: 0.75, y: 0.73 }]
            }
          } else {
            const under = next.clips.find((c) => active(c, visualStart))
            if (under) next = splitItem(next, under.id, visualStart, media)
            next = { ...next, clips: insertShot(next.clips, clip) }
          }
          visualStart = end(clip)
        }
      }
      change(next)
      select(first!.id)
      seek(target.at, projectDuration(next))
      fit()
    }
  }
  const base = { p, close, flush, notify }
  const height = 'clamp(232px, ' + timelineHeight + 'vh, calc(100vh - 338px))'
  return (
    <main
      style={{ gridTemplateRows: '55px minmax(0,1fr) 5px ' + height }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          drag(!(e.target as Element).closest('.tl-row'))
        }
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        if (e.dataTransfer.files.length) void importFiles([...e.dataTransfer.files])
      }}
    >
      <header className="topbar">
        <button className="brand" onClick={() => open('projects')} title="Browse projects">
          <img src="/forma.svg" />
          Forma
        </button>
        <i className="sep" />
        <button className="project-name" title="Projects" onClick={() => open('projects')}>
          <FolderClosed />
          <b>{p.name}</b>
          <ChevronDown />
        </button>
        <button className="save-status" onClick={() => void flush()} title="Save now (⌘S)">
          {status === 'Saved' ? <CloudCheck /> : <CloudUpload />}
          {status}
        </button>
        <div className="flex" />
        <button className="format" title="Project settings" onClick={settings}>
          <Settings2 />
          {p.width} × {p.height}
          <span>·</span>
          {p.fps} fps
        </button>
        <i className="sep" />
        <button title="Keyboard shortcuts (?)" onClick={() => open('shortcuts')}>
          <Keyboard />
        </button>
        <button
          title="Toggle inspector"
          className={showInspector ? 'enabled' : ''}
          onClick={() => showPanel((v) => !v)}
        >
          <PanelRight />
        </button>
        <button className="primary export-btn" onClick={() => open('export')}>
          {activeJob ? (
            <>
              <LoaderCircle className="spin" />
              {Math.floor(activeJob.progress * 100)}%
            </>
          ) : (
            <>
              Export
              <ArrowUpRight />
            </>
          )}
        </button>
      </header>
      <div className={'workbench ' + (showInspector ? '' : 'no-inspector')}>
        {useMemo(
          () => (
            <Library
              project={p}
              media={media}
              selected={selected}
              onImport={importFiles}
              openSource={open}
              add={addMedia}
              addTitle={addTitle}
              importCaptions={importCaptions}
              notify={notify}
              uploads={uploads}
              voiceover={() => {
                recordingStart.current = playhead.current
                open('voiceover')
              }}
              select={select}
              transition={(id, fx) => {
                const clip = byId(p, id)!
                const old = !isTitle(clip) && clip.transition
                change(
                  changeItem(p, id, { transition: fx }),
                  fx && old && fx.type === old.type ? 'fx' + id : undefined
                )
                select(id)
                seek(clip.start - (fx ? fx.duration * (fx.type === 'dip' ? 0.22 : 0.5) : 0))
              }}
              look={(patch) => {
                if (selected) change(changeItem(p, selected, patch))
              }}
            />
          ),
          [p, media, selected, uploads]
        )}
        <Player
          project={p}
          media={media}
          transport={transport}
          selected={selected}
          select={select}
          change={change}
          settings={settings}
          volume={volume}
          setVolume={setVolume}
        />
        {useMemo(
          () =>
            showInspector && (
              <Inspector
                project={p}
                media={media}
                selected={selected}
                change={change}
                action={action}
                settings={settings}
              />
            ),
          [p, media, selected, showInspector]
        )}
      </div>
      <div
        className="resizer"
        onDoubleClick={() => {
          resize(37)
          localStorage.removeItem('forma:height')
        }}
        onPointerDown={(e) => {
          e.preventDefault()
          const move = (m: PointerEvent) => {
            const size = clamp(((innerHeight - m.clientY) / innerHeight) * 100, 23, 62)
            resize(size)
            localStorage.setItem('forma:height', String(size))
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), {
            once: true
          })
        }}
      />
      <Timeline
        project={p}
        media={media}
        time={time}
        playing={playing}
        selected={selected}
        select={select}
        seek={seek}
        change={change}
        action={action}
        canUndo={canUndo}
        canRedo={canRedo}
        dropMedia={dropMedia}
        dropFiles={importFiles}
      />
      {dialog === 'voiceover' && (
        <Voiceover
          time={recordingStart.current}
          fps={p.fps}
          close={() => {
            pause()
            close()
          }}
          onStart={() => {
            transport.setLoop(false)
            transport.playFrom(recordingStart.current)
          }}
          onStop={() => seek(recordingStart.current)}
          add={(m, start) => {
            setMedia((list) => [m, ...list])
            addMedia(m, 'audio', start)
          }}
        />
      )}
      {dialog === 'projects' && (
        <Projects {...base} create={() => open('create')} settings={settings} duplicate={saveCopy} />
      )}
      {(dialog === 'create' || dialog === 'settings') && (
        <ProjectForm {...base} create={dialog === 'create'} apply={change} />
      )}
      {dialog === 'shortcuts' && <Shortcuts close={close} />}
      {dialog === 'export' && <Exports {...base} jobs={jobs} refresh={refresh} settings={settings} />}
      {typeof dialog === 'object' && dialog && (
        <Source
          source={dialog}
          close={close}
          add={(kind, from, to) => {
            addMedia(dialog, kind, undefined, from, to)
            close()
          }}
          remove={async () => {
            try {
              if (!(await flush())) return close()
              await api('media/' + dialog.id, 'DELETE')
              setMedia((list) => list.filter((m) => m.id !== dialog.id))
              close()
            } catch (e) {
              notify((e as Error).message)
            }
          }}
        />
      )}
      {dragging && (
        <div className="file-target">
          <UploadCloud />
          Drop to import media or captions
        </div>
      )}
      {(problem || message) && (
        <div className="toast" role="status">
          {problem || message}
          {problem ? (
            <>
              <button onClick={() => void flush()}>Retry</button>
              <button onClick={saveCopy}>Save copy</button>
            </>
          ) : (
            <button title="Dismiss" onClick={() => setMessage('')}>
              <X />
            </button>
          )}
        </div>
      )}
    </main>
  )
}
const root = createRoot(document.getElementById('root')!)
root.render(
  <div className="boot">
    <img src="/forma.svg" />
    Opening workspace…
  </div>
)
loadWorkspace()
  .then((workspace) => root.render(<App workspace={workspace} />))
  .catch((e) =>
    root.render(
      <div className="boot">
        <img src="/forma.svg" />
        {e.message}
        <button className="primary" onClick={() => location.assign('/')}>
          Open workspace
        </button>
      </div>
    )
  )

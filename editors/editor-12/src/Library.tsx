import { useEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Captions,
  Check,
  Clapperboard,
  Ellipsis,
  FolderOpen,
  ImageIcon,
  Blend,
  Mic,
  LayoutGrid,
  List,
  Music2,
  Plus,
  Search,
  SlidersHorizontal,
  Type,
  Upload,
  Video,
  X
} from 'lucide-react'
import { api, fileURL } from './api'
import {
  byId,
  clockTime,
  isTitle,
  trackOf,
  sorted,
  end,
  duration,
  type Transition,
  type Clip,
  type Media,
  type Project,
  type Title
} from './model'
import starter from './starter.json'
import { parseCaptions, downloadCaptions } from './captions'

const tools = [
  ['Media', FolderOpen],
  ['Audio', Music2],
  ['Text', Type],
  ['Captions', Captions],
  ['Filters', SlidersHorizontal],
  ['Transitions', Blend]
] as const
type Tool = (typeof tools)[number][0]
const styles: Partial<Title>[] = [
  { text: 'Headline', size: 0.125 },
  { text: 'Film title', font: 'Lora', italic: true, bold: false, size: 0.12 },
  { text: 'THE STORY', font: 'Barlow Condensed', size: 0.14 },
  { text: 'Chapter 01', font: 'Space Mono', size: 0.075 },
  { text: 'Lower third', size: 0.066, y: 0.8, background: '#6948bc', shadow: false },
  { text: 'Spotlight', background: '#ffdd6d', color: '#181919', shadow: false, size: 0.08 },
  { text: 'Subtitle', size: 0.052, y: 0.86, background: '#12121bde', shadow: false },
  { text: 'A journal', font: 'Lora', color: '#fbd9a6', bold: false }
]
export const looks = [
  ['Original', 1, 1, 1],
  ['Vivid', 1.05, 1.18, 1.42],
  ['Noir', 1, 1.33, 0],
  ['Faded', 1.09, 0.8, 0.74],
  ['Midnight', 0.73, 1.14, 0.88],
  ['High key', 1.32, 0.92, 1.14],
  ['Silver', 1.12, 0.97, 0],
  ['Deep color', 0.93, 1.31, 1.78]
] as const
export type ImportProgress = { name: string; progress: number; cancel: () => void }
type Props = {
  voiceover: () => void
  transition: (id: string, fx?: Transition) => void
  select: (id: string) => void
  project: Project
  selected: string | null
  media: Media[]
  onImport: (f: File[]) => void
  openSource: (m: Media) => void
  add: (m: Media, kind?: 'overlay' | 'audio') => void
  addTitle: (style: Partial<Title>) => void
  importCaptions: (ts: Title[]) => void
  look: (patch: Partial<Clip>) => void
  notify: (s: string) => void
  uploads: ImportProgress[]
}
export function MiniWave({ id }: { id: string }) {
  const [samples, setSamples] = useState<number[]>([])
  useEffect(() => {
    let live = true
    api<{ peaks: number[] }>('media/' + id + '/waveform')
      .then(({ peaks }) => {
        if (live)
          setSamples(
            Array.from({ length: 60 }, (_, i) => {
              const l = Math.floor((peaks.length * i) / 60),
                r = Math.ceil((peaks.length * (i + 1)) / 60)
              return Math.max(0.04, ...peaks.slice(l, r))
            })
          )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [id])
  return (
    <div className="mini-wave">
      <svg viewBox="0 0 120 56" preserveAspectRatio="none">
        {samples.map((n, i) => (
          <rect key={i} x={i * 2} width={1.15} y={28 - n * 27} height={n * 54} rx={0.5} />
        ))}
      </svg>
    </div>
  )
}
export default function Library({
  project,
  selected,
  media,
  onImport,
  add,
  openSource,
  addTitle,
  look,
  notify,
  uploads,
  importCaptions,
  voiceover,
  transition,
  select
}: Props) {
  const [tab, setTab] = useState<Tool>('Media'),
    [search, find] = useState(''),
    [list, toggleList] = useState(false)
  const [showStarter, toggleStarter] = useState(
    () =>
      project.id === starter.id ||
      [...project.clips, ...project.audio, ...(project.overlays ?? [])].some((c) =>
        starter.media.includes(c.mediaId)
      )
  )
  const timer = useRef(0)
  const [type, filter] = useState('All')
  const input = useRef<HTMLInputElement>(null),
    srt = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const show = () => setTab('Transitions')
    const showMedia = () => {
      setTab('Media')
      find('')
      filter('All')
    }
    window.addEventListener('library:cuts', show)
    window.addEventListener('library:media', showMedia)
    return () => {
      window.removeEventListener('library:cuts', show)
      window.removeEventListener('library:media', showMedia)
    }
  }, [])
  const item = byId(project, selected)
  const visual = item && !isTitle(item) && trackOf(project, item.id) !== 'audio' ? item : null
  const clips = sorted(project.clips)
  const cuts = clips.filter((c, i) => i > 0 && Math.abs(end(clips[i - 1]) - c.start) < 0.000001)
  const incoming =
    cuts.find((c) => c.id === selected) ??
    cuts.find((c) => c.start === clips[1]?.start && clips[0]?.id === selected) ??
    cuts[0]
  const outgoing = incoming ? clips[clips.indexOf(incoming) - 1] : null
  const maxFx = incoming && outgoing ? Math.min(5, duration(incoming), duration(outgoing)) : 5
  const [length, setLength] = useState(0.7)
  const fxDuration = Math.min(maxFx, incoming?.transition?.duration ?? length)
  const results = media.filter(
    (m) =>
      (showStarter || !starter.media.includes(m.id)) &&
      m.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (tab === 'Audio' ? m.hasAudio : type === 'All' || m.type === type.toLowerCase())
  )
  const isMedia = tab === 'Media' || tab === 'Audio'
  async function parse(file: File) {
    try {
      const titles = parseCaptions(await file.text())
      if (!titles.length) throw Error('No timed captions were found. Choose an SRT or WebVTT file.')
      importCaptions(titles)
    } catch (e) {
      notify((e as Error).message)
    }
  }
  function addFile(m: Media) {
    add(m, tab === 'Audio' ? 'audio' : undefined)
  }
  return (
    <div className="library">
      <nav>
        {tools.map(([label, Icon]) => (
          <button
            key={label}
            className={tab === label ? 'selected-tool' : ''}
            onClick={() => {
              setTab(label)
              find('')
              filter('All')
            }}
          >
            <Icon />
            {label}
          </button>
        ))}
      </nav>
      <aside className="assets">
        <input
          type="file"
          hidden
          multiple
          ref={input}
          aria-label="Import files"
          accept="image/*,video/*,audio/*,.mkv,.m4v,.mov,.heic,.mxf,.avi,.flac,.m4a,.ts"
          onChange={(e) => {
            onImport([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <input
          type="file"
          hidden
          ref={srt}
          accept=".srt,.vtt"
          aria-label="Import captions"
          onChange={(e) => {
            if (e.target.files?.[0]) void parse(e.target.files[0])
            e.target.value = ''
          }}
        />
        <div className="panel-head">
          <b>{tab === 'Media' ? 'Project media' : tab}</b>
          {isMedia && (
            <button className="import-btn" title="Import media (⌘I)" onClick={() => input.current?.click()}>
              <Plus />
              Import
            </button>
          )}
        </div>
        {isMedia && (
          <>
            {tab === 'Audio' && (
              <div className="record-btn">
                <button className="chip wide" onClick={voiceover}>
                  <Mic />
                  Record voice-over
                </button>
              </div>
            )}
            <div className="asset-tools">
              <label className="search">
                <Search />
                <input
                  placeholder="Search media"
                  aria-label="Search media"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
                {search && (
                  <button onClick={() => find('')}>
                    <X />
                  </button>
                )}
              </label>
              <button title={list ? 'Grid view' : 'List view'} onClick={() => toggleList(!list)}>
                {list ? <LayoutGrid /> : <List />}
              </button>
            </div>
            {tab === 'Media' && (
              <div className="filter-tabs">
                {['All', 'Video', 'Audio', 'Image'].map((k) => (
                  <button key={k} onClick={() => filter(k)} className={type === k ? 'chip active' : ''}>
                    {k}
                  </button>
                ))}
              </div>
            )}
            <div className="scroll asset-scroll">
              {uploads.map((u, i) => (
                <div className="upload-progress" key={i}>
                  <div className="row">
                    <span>
                      {u.progress === 1 ? 'Analyzing ' : ''}
                      {u.name}
                    </span>
                    <button title="Cancel import" onClick={u.cancel}>
                      <X />
                    </button>
                  </div>
                  <progress value={u.progress} max="1" />
                </div>
              ))}
              <div className={'media-grid ' + (list ? 'list' : '')}>
                {results.map((m) => {
                  const Icon =
                    tab === 'Audio' || m.type === 'audio'
                      ? AudioLines
                      : m.type === 'video'
                        ? Video
                        : ImageIcon
                  return (
                    <div
                      className="media-card"
                      key={m.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/x-media-id', m.id)
                        if (tab === 'Audio') e.dataTransfer.setData('application/x-audio', 'true')
                        e.dataTransfer.effectAllowed = 'copy'
                      }}
                      onClick={(e) => {
                        if ((e.target as Element).closest('button')) return
                        clearTimeout(timer.current)
                        if (e.detail === 1) timer.current = window.setTimeout(() => openSource(m), 240)
                      }}
                      onDoubleClick={() => {
                        clearTimeout(timer.current)
                        addFile(m)
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        openSource(m)
                      }}
                      title={m.name + ' · Double-click to add'}
                    >
                      <div
                        className="thumb"
                        onMouseMove={(e) => {
                          const skim = e.currentTarget.querySelector<HTMLElement>('.skim')
                          if (!skim) return
                          const r = skim.getBoundingClientRect(),
                            pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
                          skim.style.backgroundImage = 'url(' + fileURL(m.id, 'strip') + ')'
                          skim.style.backgroundPosition =
                            (Math.min(11, Math.floor(pct * 12)) / 11) * 100 + '% center'
                          skim.style.setProperty('--skim', pct * 100 + '%')
                        }}
                      >
                        {m.type === 'audio' || tab === 'Audio' ? (
                          <MiniWave id={m.id} />
                        ) : (
                          <img draggable={false} src={fileURL(m.id, 'thumb')} alt={m.name} />
                        )}
                        {tab === 'Media' && m.type === 'video' && <div className="skim" />}
                        <Icon className="media-kind" size={15} />
                        {m.duration && <span className="length">{clockTime(m.duration)}</span>}
                        <button
                          className="media-more"
                          title={'Preview and manage ' + m.name}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={() => openSource(m)}
                        >
                          <Ellipsis />
                        </button>
                        <button
                          className="media-add"
                          title={'Add ' + m.name + ' to timeline'}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onClick={() => addFile(m)}
                        >
                          <Plus />
                        </button>
                      </div>
                      <div className="media-label">
                        <span>{m.name}</span>
                        {list && <small>{m.width ? m.width + ' × ' + m.height : 'Audio'}</small>}
                      </div>
                      {list && (
                        <button title={'Manage ' + m.name} onClick={() => openSource(m)}>
                          <Ellipsis />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              {!results.length && (
                <div className="empty-assets">
                  <Clapperboard />
                  <b>{search || type !== 'All' ? 'No matches' : 'No files yet'}</b>
                  <span>
                    {search || type !== 'All'
                      ? 'Try a different search or filter.'
                      : 'Drag files here or import from your computer.'}
                  </span>
                </div>
              )}
              {!results.length && (
                <button className="chip wide" onClick={() => input.current?.click()}>
                  Import files
                </button>
              )}
              {results.length > 0 && (
                <button className="drop-zone" onClick={() => input.current?.click()}>
                  <Upload /> Drop files to import
                </button>
              )}
              {project.id !== starter.id && media.some((m) => starter.media.includes(m.id)) && (
                <button className="sample-toggle" onClick={() => toggleStarter(!showStarter)}>
                  {showStarter ? 'Hide' : 'Show'} sample media
                </button>
              )}
            </div>
          </>
        )}
        {tab === 'Text' && (
          <div className="scroll library-content">
            <button className="wide primary" onClick={() => addTitle({})}>
              <Plus />
              Add text
            </button>
            <h4>Text styles</h4>
            <div className="preset-grid">
              {styles.map((style) => (
                <button className="text-preset" key={style.text} onClick={() => addTitle(style)}>
                  <span
                    style={{
                      background: style.background,
                      fontFamily: style.font,
                      fontSize: style.font === 'Barlow Condensed' ? 22 : style.size! <= 0.08 ? 12 : 16,
                      fontWeight: style.bold === false ? 400 : 700,
                      fontStyle: style.italic ? 'italic' : 'normal',
                      color: style.color
                    }}
                  >
                    {style.text}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {tab === 'Captions' && (
          <div className="scroll library-content">
            <button className="wide primary" onClick={() => srt.current?.click()}>
              <Upload />
              Import SRT or VTT
            </button>
            <p className="subtle">
              Each cue becomes a timed title. Edit the text and placement directly in the preview.
            </p>
            <button className="wide chip" onClick={() => addTitle({ ...styles[6], text: 'New caption' })}>
              <Plus />
              Add caption
            </button>
            <h4>Subtitles</h4>
            <button
              className="wide chip"
              disabled={!project.titles.length}
              onClick={() => downloadCaptions(project)}
            >
              Download titles as SRT
            </button>
          </div>
        )}
        {tab === 'Transitions' && (
          <div className="scroll library-content">
            {!incoming || !outgoing || maxFx < 0.01 ? (
              <p className="subtle">
                Place two shots next to each other on the video track to add a transition.
              </p>
            ) : (
              <>
                <select
                  className="wide"
                  aria-label="Cut"
                  value={incoming.id}
                  onChange={(e) => select(e.target.value)}
                >
                  {cuts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {clockTime(c.start)} · Into {media.find((m) => m.id === c.mediaId)?.name}
                    </option>
                  ))}
                </select>
                <div className="detail">
                  <span>Duration</span>
                  {fxDuration.toFixed(2)} s
                </div>
                <input
                  aria-label="Transition duration"
                  type="range"
                  min={Math.min(0.1, maxFx)}
                  max={maxFx}
                  step=".01"
                  value={fxDuration}
                  onChange={(e) => {
                    const duration = +e.target.value
                    setLength(duration)
                    if (incoming.transition) transition(incoming.id, { ...incoming.transition, duration })
                  }}
                />
                <div className="preset-grid cuts">
                  {(['dissolve', 'wipe', 'dip', 'none'] as const).map((name, i) => (
                    <button
                      key={name}
                      className={
                        'cut ' + name + ((incoming.transition?.type ?? 'none') === name ? ' selected' : '')
                      }
                      onClick={() =>
                        transition(
                          incoming.id,
                          name === 'none' ? undefined : { type: name, duration: Math.max(0.01, fxDuration) }
                        )
                      }
                    >
                      <div>
                        <img src={fileURL(outgoing.mediaId, 'thumb')} alt="" />
                        <img src={fileURL(incoming.mediaId, 'thumb')} alt="" />
                      </div>
                      {['Dissolve', 'Wipe', 'Dip to black', 'Hard cut'][i]}
                    </button>
                  ))}
                </div>
                <p className="subtle">
                  Transitions keep each cut in place. Dissolve and Wipe use footage before the in point,
                  holding the first frame if needed.
                </p>
              </>
            )}
          </div>
        )}
        {tab === 'Filters' && (
          <div className="scroll library-content">
            <p className="subtle">
              {visual
                ? 'Choose a look for this clip. Fine-tune it in Color.'
                : 'Select a video or image on the timeline to use filters.'}
            </p>
            <div className="preset-grid">
              {looks.map(([name, brightness, contrast, saturation]) => (
                <button
                  key={name}
                  className="look"
                  disabled={!visual}
                  onClick={() => look({ brightness, contrast, saturation })}
                >
                  {visual && (
                    <img
                      src={fileURL(visual.mediaId, 'thumb')}
                      alt=""
                      style={{
                        filter:
                          'brightness(' +
                          brightness +
                          ') contrast(' +
                          contrast +
                          ') saturate(' +
                          saturation +
                          ')'
                      }}
                    />
                  )}
                  {visual &&
                    (visual.brightness ?? 1) === brightness &&
                    (visual.contrast ?? 1) === contrast &&
                    (visual.saturation ?? 1) === saturation && <Check />}
                  {name}
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  )
}

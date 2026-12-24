import React, { useRef, useState } from 'react'
import {
  FolderClosed,
  Music2,
  Type,
  Captions,
  Blend,
  Search,
  LayoutGrid,
  List,
  Upload,
  Plus,
  Trash2,
  Film,
  Image,
  Layers,
  Download,
  Video,
  SplitSquareHorizontal,
} from 'lucide-react'
import {
  useStore,
  S,
  clock,
  api,
  updateMedia,
  uid,
  importFiles,
  pretty,
  fileUrl,
  set,
  edit,
  modal,
  addMedia,
  addTitle,
  locate,
  patch,
  toast,
  select,
} from './store'
import { Btn, Dialog, Options } from './common'
import { duration, end } from '../shared/model'
import { Wave } from './Timeline'
import { Voiceover } from './Voiceover'
import { normal } from './Inspector'
const categories = {
  Media: FolderClosed,
  Audio: Music2,
  Text: Type,
  Captions: Captions,
  Filters: Blend,
  Transitions: SplitSquareHorizontal,
}
const templates = [
  ['Heading', { text: 'Your title', font: 'Modern' }],
  ['CINEMATIC', { text: 'CINEMATIC', font: 'Cinema', size: 0.15, spacing: 0.075 }],
  ['Editorial', { text: 'Editorial', font: 'Editorial', size: 0.12 }],
  ['SUBTITLE', { text: 'SUBTITLE', font: 'Light', size: 0.045, spacing: 0.2, y: 0.82 }],
  [
    'Lower third',
    {
      text: 'Your name',
      font: 'Modern',
      background: '#182020',
      x: 0.25,
      y: 0.8,
      slide: true,
      fadeIn: 0.4,
      size: 0.052,
    },
  ],
  ['BOLD TYPE', { text: 'BOLD TYPE', font: 'Heavy', color: '#fcee69', size: 0.11, outline: '#131416' }],
  ['Caption', { text: 'Your caption', font: 'Modern', size: 0.056, y: 0.84, background: '#17171a' }],
]
const looks = [
  ['Original', normal],
  ['Noir', { brightness: 1.04, contrast: 1.22, saturation: 0 }],
  ['Vivid', { brightness: 1.03, contrast: 1.12, saturation: 1.58 }],
  ['Faded', { brightness: 1.16, contrast: 0.79, saturation: 0.66 }],
  ['Midnight', { brightness: 0.62, contrast: 1.24, saturation: 0.68 }],
  ['Soft light', { brightness: 1.3, contrast: 0.85, saturation: 1.12 }],
  ['Punch', { brightness: 0.95, contrast: 1.48, saturation: 1.22 }],
  ['Silver', { brightness: 1.28, contrast: 0.92, saturation: 0 }],
]
function Filters() {
  const { m, c, k } = locate()
  const src = k === 'audio' ? null : m
  return (
    <>
      <h3>Filters</h3>
      {!src && <p className="note">Select a video or image to apply a filter.</p>}
      <div className="mediaGrid">
        {looks.map(([name, values]) => (
          <button
            className="look"
            key={name}
            disabled={!src}
            onClick={() => {
              patch(values)
              set({ tab: 'Color' })
            }}
          >
            {src && (
              <img
                src={fileUrl(src.id, 'poster.jpg')}
                style={{
                  filter:
                    'brightness(' +
                    values.brightness +
                    ') contrast(' +
                    values.contrast +
                    ') saturate(' +
                    values.saturation +
                    ')',
                }}
              />
            )}
            {name}
          </button>
        ))}
      </div>
    </>
  )
}
function Titles() {
  return (
    <>
      <h3>Text</h3>
      <Btn className="import" icon={Plus} label="Add text" onClick={() => addTitle()}>
        Add text
      </Btn>
      <h4>Text presets</h4>
      <div className="templates">
        {templates.map(([title, values]) => (
          <button key={title} onClick={() => addTitle(values)}>
            <span
              style={{
                fontFamily: values.font,
                color: values.color,
                background: values.background,
                letterSpacing: (values.spacing || 0) + 'em',
              }}
            >
              {title}
            </span>
            <Plus size={15} />
          </button>
        ))}
      </div>
    </>
  )
}
const captionBase = {
  font: 'Modern',
  y: 0.84,
  x: 0.5,
  color: '#ffffff',
  size: 0.05,
  background: '#101015dd',
  caption: true,
}
const stamp = (t) => new Date(Math.max(0, t * 1000)).toISOString().slice(11, 23).replace('.', ',')
function CaptionsPanel() {
  const input = useRef()
  const captions = S.project.titles.filter((v) => v.caption).sort((a, b) => a.start - b.start)
  async function read(file) {
    if (!file) return
    const cues = (await file.text())
      .trim()
      .replace(/\r/g, '')
      .split(/\n\s*\n/)
    const result = []
    const seconds = (s) =>
      s
        .replace(',', '.')
        .split(':')
        .reduce((n, x) => n * 60 + Number(x), 0)
    for (const cue of cues) {
      const match = cue.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/)
      if (!match) continue
      const start = seconds(match[1]),
        end = seconds(match[2])
      if (Number.isFinite(start) && Number.isFinite(end) && end > start)
        result.push({ ...captionBase, id: uid(), text: match[3].replace(/<[^>]*>/g, ''), start, end })
    }
    if (!result.length) return toast('No valid captions found.')
    edit((p) => p.titles.push(...result))
    select(result[0].id, true)
  }
  function download() {
    const str = captions
      .map((c, i) => [i + 1, stamp(c.start) + ' --> ' + stamp(c.end), c.text].join('\n'))
      .join('\n\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([str], { type: 'text/plain' }))
    a.download = S.project.name + '.srt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  return (
    <>
      <h3>Captions</h3>
      <input
        hidden
        type="file"
        accept=".srt,.vtt"
        ref={input}
        onChange={(e) => {
          read(e.target.files[0])
          e.target.value = ''
        }}
      />
      <Btn
        icon={Upload}
        className="import"
        label="Import subtitles"
        onClick={() => input.current.click()}
      >
        Import SRT or VTT
      </Btn>
      <Btn
        className="box"
        label="Add caption"
        icon={Plus}
        onClick={() => addTitle({ ...captionBase, text: 'Your caption' })}
      >
        Add caption
      </Btn>
      {captions.length > 0 && (
        <Btn className="box" label="Download SRT" icon={Download} onClick={download}>
          Download SRT
        </Btn>
      )}
      {captions.map((c) => (
        <button
          key={c.id}
          className={'cue ' + (c.id === S.selection ? 'current' : '')}
          onClick={() => {
            clock.seek(c.start)
            select(c.id)
          }}
        >
          <small>
            {pretty(c.start)} – {pretty(c.end)}
          </small>
          {c.text}
        </button>
      ))}
    </>
  )
}
function Transitions() {
  const [time, setTime] = useState(0.5)
  const { c, k, locked } = locate()
  function apply(dissolve) {
    if (k !== 'clips' || locked) return toast('Select an unlocked main video clip.')
    const next = S.project.clips.find((v) => Math.abs(v.start - end(c)) < 0.00001)
    if (!next) return toast('Place a second clip directly after this one.')
    const d = Math.min(duration(c) / 2, duration(next) / 2, time)
    edit((p) => {
      const left = locate(c.id, p).c,
        right = locate(next.id, p).c
      if (!dissolve) {
        left.fadeOut = right.fadeIn = d
        delete left.audioFadeOut
      } else {
        const at = end(left)
        const over = {
          ...right,
          id: uid(),
          start: at - d,
          fadeIn: d,
          fadeOut: 0,
          audioFadeOut: undefined,
          lane: 0,
        }
        over.out = right.in + d * (right.speed || 1)
        if (S.byId[right.mediaId].type === 'image') right.out -= over.out
        else right.in = over.out
        right.fadeIn = 0
        right.fadeOut = Math.min(duration(right), right.fadeOut || 0)
        if (right.audioFadeOut) right.audioFadeOut = Math.min(duration(right), right.audioFadeOut)
        for (const v of p.clips) if (v.start >= end(right) + d - 0.000001 && v !== right) v.start -= d
        ;(p.overlays ??= []).push(over)
        left.fadeOut = 0
        left.audioFadeOut = d
      }
    })
    clock.seek(end(c) - d)
  }
  return (
    <>
      <h3>Transitions</h3>
      <p className="note">Select the first of two adjacent clips on the main video track.</p>
      <Options label="Transition length" value={time} onChange={(v) => setTime(+v)}>
        {[0.25, 0.5, 1, 2].map((v) => (
          <option key={v} value={v}>
            {v} seconds
          </option>
        ))}
      </Options>
      <button className="transition" onClick={() => apply(false)}>
        <span />
        Dip to black
      </button>
      <button className="transition mix" onClick={() => apply(true)}>
        <span />
        Cross dissolve
      </button>
      <p className="note">
        Cross dissolve overlaps the incoming shot on an overlay track and shortens the main sequence by
        the overlap.
      </p>
    </>
  )
}
function Bin({ audio }) {
  const [query, search] = useState(''),
    [list, layout] = useState(false),
    [kind, filter] = useState('All media')
  const input = useRef()
  const items = S.media
    .filter(
      (m) =>
        (audio ? m.hasAudio : kind === 'All media' || m.type === kind.toLowerCase()) &&
        m.name.toLowerCase().includes(query.toLowerCase()),
    )
    .reverse()
  if (S.project.clips.some((c) => c.id === 'scene-0'))
    items.sort((a, b) => {
      const i = S.media.indexOf(a),
        j = S.media.indexOf(b)
      return i < 7 && j < 7 ? i - j : j - i
    })
  function add(m) {
    addMedia(m, undefined, audio ? 'audio' : undefined)
  }
  return (
    <>
      <div className="binHead">
        <h3>{audio ? 'Audio' : 'Media'}</h3>
        <div className="stretch" />
        <Btn
          label="Search media"
          active={S.search}
          icon={Search}
          size={16}
          onClick={() => {
            set({ search: !S.search })
            search('')
          }}
        />
        <Btn
          label={list ? 'Grid view' : 'List view'}
          icon={list ? LayoutGrid : List}
          size={17}
          onClick={() => layout(!list)}
        />
      </div>
      <input
        hidden
        type="file"
        multiple
        ref={input}
        accept={audio ? 'audio/*,video/*' : 'audio/*,video/*,image/*,.mkv,.mov,.m4v,.heic,.avi'}
        onChange={(e) => {
          importFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <Btn
        className="import"
        icon={Plus}
        size={18}
        label={audio ? 'Import audio' : 'Import media'}
        onClick={() => input.current.click()}
      >
        {audio ? 'Import audio' : 'Import media'}
      </Btn>
      {audio && <Voiceover />}
      {S.search && (
        <input
          type="search"
          placeholder="Search files"
          value={query}
          autoFocus
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="binLabel">
        {audio ? (
          <h4>Audio sources</h4>
        ) : (
          <Options value={kind} onChange={filter} label="Filter media">
            {['All media', 'Video', 'Audio', 'Image'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </Options>
        )}
        <span>{items.length}</span>
      </div>
      {S.uploads.map((u) => (
        <div className="upload" key={u.id}>
          <span>{u.file.name}</span>
          {u.progress < 1 ? Math.round(u.progress * 100) + '%' : 'Checking…'}
        </div>
      ))}
      <div className={'mediaGrid ' + (list || audio ? 'list' : '')}>
        {items.map((m) => {
          const isAudio = m.type === 'audio' || audio,
            Icon = isAudio ? Music2 : m.type === 'image' ? Image : Film
          return (
            <div
              key={m.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('cutline/media', m.id)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              className={'asset' + (locate().m?.id === m.id ? ' inuse' : '')}
              onDoubleClick={() => add(m)}
            >
              <div className="thumb" onClick={() => modal({ source: m.id, audio })}>
                {isAudio ? (
                  <Wave id={m.id} />
                ) : (
                  <img draggable={false} src={fileUrl(m.id, 'poster.jpg')} alt="" />
                )}
                <Icon size={13} />
                {m.duration != null && <time>{pretty(m.duration)}</time>}
                <button
                  title="Add to timeline"
                  aria-label={'Add ' + m.name}
                  onClick={(e) => {
                    e.stopPropagation()
                    add(m)
                  }}
                >
                  <Plus size={14} />
                </button>
              </div>
              <span title={m.name}>{m.name}</span>
              {(list || audio) && <Btn label="Add to timeline" icon={Plus} onClick={() => add(m)} />}
            </div>
          )
        })}
      </div>
      {!items.length && (
        <p className="empty">
          {query
            ? 'No matching files.'
            : audio
              ? 'Import music, sound effects, or a video with audio.'
              : 'Drop files here or import media.'}
        </p>
      )}
    </>
  )
}
export function Source({ id, audio }) {
  const m = S.byId[id]
  const ref = useRef()
  const [a, markIn] = useState(0),
    [b, markOut] = useState(m.duration || 5)
  const sound = audio || m.type === 'audio'
  const Player = sound ? 'audio' : 'video'
  async function del() {
    try {
      await api('media/' + id, 'DELETE')
      updateMedia(S.media.filter((m) => m.id !== id))
      modal(null)
    } catch (e) {
      toast(e.message)
    }
  }
  function add(k) {
    modal(null)
    addMedia(m, k === 'overlays' ? clock.time : undefined, k, 0, { in: a, out: b })
  }
  return (
    <Dialog name={m.name} wide>
      <div className="source">
        {m.type === 'image' ? (
          <img src={fileUrl(id)} />
        ) : (
          <Player
            ref={ref}
            controls
            src={fileUrl(id)}
            onTimeUpdate={() => {
              if (ref.current && ref.current.currentTime > b && !ref.current.paused) ref.current.pause()
            }}
          />
        )}
      </div>
      <div className="dialogActions">
        <small>
          {m.width ? m.width + ' × ' + m.height : ''} {m.duration ? pretty(m.duration) : ''}
        </small>
        <div className="stretch" />
        {m.duration && (
          <>
            <Btn
              className="box"
              label="Mark in"
              onClick={() => markIn(Math.max(0, Math.min(ref.current.currentTime, b - 0.01)))}
            >
              In {a.toFixed(2)}
            </Btn>
            <Btn
              className="box"
              label="Mark out"
              onClick={() => markOut(Math.min(m.duration, Math.max(ref.current.currentTime, a + 0.01)))}
            >
              Out {b.toFixed(2)}
            </Btn>
            <Btn
              label="Reset trim"
              onClick={() => {
                markIn(0)
                markOut(m.duration)
              }}
            >
              Reset
            </Btn>
          </>
        )}
      </div>
      <div className="dialogActions">
        <Btn
          label="Delete original file"
          icon={Trash2}
          onClick={() => {
            if (confirm('Delete this original from the library?')) del()
          }}
        />
        <a className="btn" title="Download original" download={m.name} href={fileUrl(id, 'file')}>
          <Download size={17} />
        </a>
        <div className="stretch" />
        {!sound && (
          <Btn className="box" icon={Layers} label="Add overlay" onClick={() => add('overlays')}>
            Add overlay
          </Btn>
        )}
        <Btn
          className="primary"
          icon={Plus}
          label="Add to timeline"
          onClick={() => add(sound ? 'audio' : 'clips')}
        >
          Add to timeline
        </Btn>
      </div>
    </Dialog>
  )
}
export function Library() {
  const { panel } = useStore()
  return (
    <div className="library">
      <nav>
        {Object.entries(categories).map(([name, Icon]) => (
          <button
            key={name}
            title={name}
            className={panel === name ? 'current' : ''}
            onClick={() => set({ panel: name })}
          >
            <Icon size={21} />
            {name}
          </button>
        ))}
      </nav>
      <div className="browser" key={panel}>
        {['Media', 'Audio'].includes(panel) && <Bin audio={panel === 'Audio'} />}
        {panel === 'Text' && <Titles />}
        {panel === 'Filters' && <Filters />}
        {panel === 'Captions' && <CaptionsPanel />}
        {panel === 'Transitions' && <Transitions />}
      </div>
    </div>
  )
}

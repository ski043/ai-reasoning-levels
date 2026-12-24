import { useState, useRef, useEffect } from 'react'
import {
  FolderOpen,
  Music,
  Type,
  Captions,
  Video,
  Film,
  Image,
  Mic,
  Square,
  Plus,
  Search,
  List,
  LayoutGrid,
  ChevronDown,
  MoreHorizontal,
  Upload,
  Download,
  Layers,
  Blend,
  X,
  Images,
  GalleryHorizontalEnd,
} from 'lucide-react'
import {
  S,
  emit,
  toast,
  source,
  media,
  stamp,
  tc,
  addTitle,
  addMedia,
  importFiles,
  time,
  find,
  laneOf,
  commit,
  seek,
  select,
  id,
  pause,
  locked,
} from './store'
import { active, end, length, byTime, duration, speed, sliceMotion } from '../shared/model'
import { Button, Dialog, Field } from './ui'
import { Wave } from './Timeline'
import { Looks } from './Inspector'
const tabs = [
  ['Media', Images],
  ['Audio', Music],
  ['Text', Type],
  ['Captions', Captions],
  ['Filters', Blend],
  ['Transitions', GalleryHorizontalEnd],
]
export function Thumbnail({ m }) {
  return m.type === 'audio' ? (
    <div className="audio-thumb">
      <Wave m={m} mini color="#58dac3" />
    </div>
  ) : m.thumb ? (
    <img src={source(m, 'thumb')} draggable={false} />
  ) : (
    <Film size={23} />
  )
}
function Card({ m, audio }) {
  const Icon = m.type === 'video' ? Film : m.type === 'audio' ? Music : Image
  const menu = (e) => {
    e.preventDefault()
    e.stopPropagation()
    emit({ menu: { x: e.clientX, y: e.clientY, asset: m } })
  }
  const add = () => addMedia(m, audio ? 'audio' : undefined)
  return (
    <div
      className="asset"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('rivet', m.id)
        e.dataTransfer.effectAllowed = 'copy'
      }}
      title={m.name + ' · Click to preview or drag to a track'}
      onDoubleClick={add}
      onContextMenu={menu}
    >
      <div
        className="thumb"
        onClick={() => {
          pause()
          emit({ modal: 'source', asset: m })
        }}
      >
        <Thumbnail m={m} />
        <Icon className="type-icon" size={14} />
        {m.pending && !m.ready && <small className="processing">Preparing</small>}
        {m.duration && <span>{stamp(m.duration)}</span>}
        <Button
          className="add"
          icon={Plus}
          size={16}
          label={'Add ' + m.name + ' to timeline'}
          onClick={(e) => {
            e.stopPropagation()
            add()
          }}
        />
      </div>
      <div className="asset-name">{m.name}</div>
      <Button
        label={'Options for ' + m.name}
        className="asset-menu"
        icon={MoreHorizontal}
        size={15}
        onClick={menu}
      />
    </div>
  )
}
export function SourceDialog() {
  const { asset: m } = S,
    el = useRef(),
    [start, setStart] = useState(0),
    [out, setOut] = useState(m.duration || 5)
  const Tag = m.type === 'image' ? 'img' : m.type
  function add(k) {
    if (start >= out) return toast('Set the out point after the in point.')
    addMedia(m, k, undefined, 0, { in: start, out })
    emit({ modal: '' })
  }
  return (
    <Dialog title={m.name} width={650}>
      <Tag className="source-view" ref={el} controls src={source(m, m.ready ? 'proxy' : 'file')} />
      <p className="help">
        {m.width ? m.width + ' × ' + m.height + '  ·  ' : ''}
        {m.duration ? tc(m.duration) : 'Still image'}
        {m.hasAudio ? '  ·  Audio' : ''}
      </p>
      <div className="row">
        {m.duration && (
          <>
            <Button
              label="Set in point"
              className="subtle"
              onClick={() => setStart(el.current.currentTime)}
            >
              Mark in
            </Button>
            <Field
              label="In"
              suffix="s"
              value={start}
              max={m.duration}
              step={0.01}
              onChange={(v) => {
                setStart(v)
                el.current.currentTime = v
              }}
            />
            <div className="spacer" />
            <Button
              className="subtle"
              label="Set out point"
              onClick={() => setOut(el.current.currentTime)}
            >
              Mark out
            </Button>
          </>
        )}
        <Field
          label="Out"
          value={out}
          suffix="s"
          max={m.duration || 99999}
          step={0.01}
          onChange={setOut}
        />
      </div>
      <footer>
        {m.type === 'video' && m.hasAudio && (
          <Button icon={Music} label="Add audio only" onClick={() => add('audio')}>
            Audio only
          </Button>
        )}
        {m.type !== 'audio' && (
          <Button icon={Layers} label="Add as overlay" onClick={() => add('overlays')}>
            Add overlay
          </Button>
        )}
        <Button
          className="primary"
          icon={Plus}
          label="Add to timeline"
          onClick={() => add(m.type === 'audio' ? 'audio' : 'clips')}
        >
          Add to timeline
        </Button>
      </footer>
    </Dialog>
  )
}
function Record() {
  const [rec, set] = useState(null),
    [seconds, count] = useState(0)
  useEffect(() => {
    if (rec) {
      const t = setInterval(() => count((v) => v + 1), 1000)
      return () => {
        clearInterval(t)
        if (rec.state === 'recording') rec.stop()
      }
    }
  }, [rec])
  async function record() {
    if (rec) {
      rec.stop()
      set(null)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const r = new MediaRecorder(stream),
        chunks = [],
        start = time.now
      pause()
      count(0)
      r.ondataavailable = (e) => chunks.push(e.data)
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        importFiles(
          [
            new File(chunks, 'Voiceover ' + new Date().toLocaleTimeString() + '.webm', {
              type: r.mimeType,
            }),
          ],
          { k: 'audio', start },
        )
      }
      r.start()
      set(r)
    } catch {
      toast('Allow microphone access on localhost or HTTPS to record.')
    }
  }
  return (
    <Button
      label="Record voiceover"
      className={'wide subtle ' + (rec ? 'active' : '')}
      icon={rec ? Square : Mic}
      onClick={record}
    >
      {rec ? 'Stop recording  ' + stamp(seconds) : 'Record voiceover'}
    </Button>
  )
}
function Assets({ audio }) {
  const input = useRef(),
    [filter, set] = useState(''),
    [list, view] = useState(false),
    [type, kind] = useState('all'),
    [search, show] = useState(false)
  const files = S.library.filter(
    (m) =>
      (!audio || m.hasAudio) &&
      (audio || type === 'all' || m.type === type) &&
      m.name.toLowerCase().includes(filter.toLowerCase()),
  )
  return (
    <>
      <header>
        <h3>{audio ? 'Audio' : 'Media'}</h3>
        <div className="spacer" />
        <Button
          label="Search media"
          icon={search ? X : Search}
          onClick={() => {
            show(!search)
            set('')
          }}
        />
        <Button
          label={list ? 'Grid view' : 'List view'}
          icon={list ? LayoutGrid : List}
          onClick={() => view(!list)}
        />
      </header>
      <div className="library-top">
        <input
          ref={input}
          hidden
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.mkv,.mov,.heic,.m4v,.avi"
          onChange={(e) => {
            importFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <Button
          icon={Plus}
          label="Import media"
          className="primary"
          onClick={() => input.current.click()}
        >
          Import
        </Button>
        {!audio && (
          <div className="type-filter">
            <select aria-label="Filter media by type" value={type} onChange={(e) => kind(e.target.value)}>
              <option value="all">All media</option>
              <option value="image">Images</option>
              <option value="video">Videos</option>
              <option value="audio">Audio</option>
            </select>
            <ChevronDown size={13} />
          </div>
        )}
        {audio && <Record />}
      </div>
      {search && (
        <input
          autoFocus
          placeholder="Search files"
          className="search"
          value={filter}
          onChange={(e) => set(e.target.value)}
        />
      )}
      <div className="scroll asset-scroll">
        {S.uploads.map((j, i) => (
          <div className="upload" key={i}>
            <p>{j.name}</p>
            <progress max={100} value={j.percent} />
          </div>
        ))}
        <div className={'assets ' + (list ? 'list' : 'grid')}>
          {files.map((m) => (
            <Card key={m.id} {...{ m, audio }} />
          ))}
        </div>
        {!files.length && (
          <div className="empty">
            <FolderOpen size={32} />
            <h3>{filter ? 'No results' : 'Drop files here'}</h3>
            <p>
              {filter
                ? 'Try a different name.'
                : audio
                  ? 'Import music or record a voiceover.'
                  : 'Video, audio or images'}
            </p>
          </div>
        )}
      </div>
    </>
  )
}
const styles = [
  { text: 'Headline', font: 'Heavy', size: 0.14, shadow: true },
  { text: 'Editorial', font: 'Serif', size: 0.12 },
  { text: 'SUBTITLE', font: 'Modern', size: 0.05, spacing: 0.22, y: 0.77 },
  { text: 'Handwritten', font: 'Script', size: 0.12, color: '#ffc183' },
  { text: 'BOLD', font: 'Display', size: 0.165, color: '#ffe467', outline: 0.06 },
  { text: 'Lower third', font: 'Modern', size: 0.06, x: 0.25, y: 0.8, background: '#ff5f3d' },
  { text: '00:01:24', font: 'Mono', size: 0.068, background: '#101114' },
  { text: 'Chapter 01', font: 'Serif', color: '#24252b', size: 0.075, background: '#fcdfae' },
]
function Titles() {
  return (
    <>
      <Button icon={Plus} className="primary wide" label="Add text" onClick={() => addTitle()}>
        Add text
      </Button>
      <p className="help">Drag text on the picture to position it. Double-click to edit.</p>
      <h4>Title styles</h4>
      <div className="style-grid">
        {styles.map((s) => (
          <button key={s.text} onClick={() => addTitle(s)}>
            <span
              style={{
                background: s.background,
                fontFamily: 'Rivet' + s.font,
                color: s.color,
                fontSize: s.size * 88 + 8,
                letterSpacing: (s.spacing || 0) * 9,
              }}
            >
              {s.text}
            </span>
          </button>
        ))}
      </div>
    </>
  )
}
function CaptionsPanel() {
  const input = useRef()
  const cues = S.p.titles.filter((c) => c.caption).sort(byTime)
  const style = { caption: true, background: '#171719', size: 0.052, y: 0.84 }
  async function parse(file) {
    if (!file) return
    const data = (await file.text()).replace(/\r/g, '').split(/\n\s*\n/)
    const sec = (t) =>
      t
        .replace(',', '.')
        .split(':')
        .reduce((x, n) => x * 60 + Number(n), 0)
    const titles = []
    for (const block of data) {
      const match = block.match(/([\d:.,]+)\s*-->\s*([\d:.,]+).*\n([\s\S]*)/)
      if (!match) continue
      const start = sec(match[1]),
        end = sec(match[2]),
        text = match[3].replace(/<[^>]*>/g, '').trim()
      if (end > start && text)
        titles.push({ ...style, id: id(), text, start, end, color: '#ffffff', x: 0.5 })
    }
    if (!titles.length) return toast('No timed captions found in this file.')
    const allocated = [...S.p.titles]
    for (const cue of titles) {
      cue.track = 0
      while (
        allocated.some((c) => (c.track || 0) === cue.track && c.start < cue.end && cue.start < c.end) ||
        S.p.tracks?.['titles' + cue.track]?.locked
      )
        cue.track++
      allocated.push(cue)
    }
    commit({ ...S.p, titles: allocated }, titles[0].id)
    seek(titles[0].start)
  }
  function download() {
    const format = (t) => new Date(t * 1000).toISOString().slice(11, 23).replace('.', ',')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
      new Blob([
        cues
          .map((c, i) => i + 1 + '\n' + format(c.start) + ' --> ' + format(c.end) + '\n' + c.text + '\n')
          .join('\n'),
      ]),
    )
    a.download = S.p.name + '.srt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <>
      <input
        hidden
        type="file"
        ref={input}
        accept=".srt,.vtt"
        onChange={(e) => {
          parse(e.target.files[0])
          e.target.value = ''
        }}
      />
      <Button
        label="Import captions"
        className="primary wide"
        icon={Upload}
        onClick={() => input.current.click()}
      >
        Import SRT or VTT
      </Button>
      <Button
        label="Add caption"
        icon={Plus}
        className="wide subtle"
        onClick={() => addTitle({ ...style, text: 'Caption', end: time.now + 2 })}
      >
        Add caption
      </Button>
      <p className="help">Captions appear as editable text clips and are burned into your export.</p>
      {cues.length > 0 && (
        <Button icon={Download} label="Download SRT" onClick={download}>
          Save SRT
        </Button>
      )}
      {cues.map((c) => (
        <button
          className="cue"
          key={c.id}
          onClick={() => {
            select(c.id)
            seek(c.start)
          }}
        >
          <b>{tc(c.start)}</b>
          {c.text}
        </button>
      ))}
    </>
  )
}
function Transitions() {
  const [seconds, set] = useState(0.5)
  function apply(mode) {
    const list = [...S.p.clips].sort(byTime),
      index = list.indexOf(find())
    if (index < 0) return toast('Select a video clip on the main track.')
    if (locked(find())) return toast('Unlock the video track first.')
    const next = list[index + 1]
    if (mode === 'cross') {
      const current = list[index],
        cut = end(current)
      if (!next || Math.abs(cut - next.start) > 0.00001)
        return toast('Select a clip with a shot directly after it.')
      if (S.p.tracks?.overlays0?.locked) return toast('Unlock the overlay track first.')
      const d = Math.min(seconds, length(next) / 2, length(current) / 2)
      if (d < 1 / S.p.fps) return toast('Use longer shots for this transition.')
      // Pull the head of the incoming shot onto an editable overlay.
      const head = {
        ...next,
        ...sliceMotion(next, cut, cut + d),
        track: 0,
        id: id(),
        start: cut - d,
        out: next.in + d * speed(next),
        fadeIn: d,
        fadeOut: 0,
      }
      const tail =
        media(next.mediaId).type === 'image' ? { out: next.out - d * speed(next) } : { in: head.out }
      const clips = list.map((c, i) =>
        i === index
          ? { ...c, fadeOut: 0, soundOut: d }
          : i === index + 1
            ? { ...next, ...tail, ...sliceMotion(next, cut + d, end(next)), fadeIn: 0 }
            : i > index + 1
              ? { ...c, start: c.start - d }
              : c,
      )
      commit({ ...S.p, clips, overlays: [head, ...(S.p.overlays || [])] })
      seek(Math.max(0, head.start - 0.3))
      return
    }
    if (!next && mode === 'dip') return toast('This clip has no next shot. Use Fade out instead.')
    const clips = list.map((c, i) => {
      const d = Math.min(length(c) / 2, seconds)
      if (mode === 'all') return { ...c, fadeIn: d, fadeOut: d }
      if (mode === 'clear') return { ...c, fadeIn: 0, fadeOut: 0, soundOut: 0 }
      if (i === index) return mode === 'in' ? { ...c, fadeIn: d } : { ...c, fadeOut: d }
      if (i === index + 1 && mode === 'dip') return { ...c, fadeIn: d }
      return c
    })
    commit({ ...S.p, clips })
    seek(mode === 'in' ? list[index].start : Math.max(0, end(list[index]) - seconds - 0.4))
  }
  return (
    <>
      <p className="help">Apply matching picture and sound fades to the selected main video clip.</p>
      <div className="row">
        <span>Fade length</span>
        <Field
          label="Fade length"
          suffix="s"
          step={0.1}
          min={0.05}
          max={10}
          value={seconds}
          onChange={set}
        />
      </div>
      {Object.entries({
        cross: 'Cross dissolve at next cut',
        in: 'Fade in',
        out: 'Fade out',
        dip: 'Dip to black at next cut',
        all: 'Fade all shots',
        clear: 'Remove main track fades',
      }).map(([k, v]) => (
        <Button key={k} className="wide subtle" label={v} onClick={() => apply(k)}>
          {v}
        </Button>
      ))}
      <p className="help">
        Cross dissolve moves the next shot earlier and puts its opening frames on an editable overlay.
        Music and titles stay in place.
      </p>
    </>
  )
}
export default function Library() {
  const tab = S.tab,
    c = find()
  return (
    <aside className="panel browser">
      <nav>
        {tabs.map(([name, Icon]) => (
          <button
            className={name === tab ? 'current' : ''}
            key={name}
            onClick={() => emit({ tab: name })}
          >
            <Icon size={21} />
            {name}
          </button>
        ))}
      </nav>
      <div className="library">
        {['Media', 'Audio'].includes(tab) ? (
          <Assets key={tab} audio={tab === 'Audio'} />
        ) : (
          <>
            <header>
              <h3>{tab}</h3>
            </header>
            <div className="scroll pane">
              {tab === 'Text' && <Titles />}
              {tab === 'Captions' && <CaptionsPanel />}
              {tab === 'Filters' && (
                <>
                  <p className="help">
                    Choose a look for the selected video or image. Fine-tune it in Adjust.
                  </p>
                  <Looks c={['clips', 'overlays'].includes(laneOf(c)) ? c : null} />
                </>
              )}
              {tab === 'Transitions' && <Transitions />}
            </div>
          </>
        )}
      </div>
    </aside>
  )
}

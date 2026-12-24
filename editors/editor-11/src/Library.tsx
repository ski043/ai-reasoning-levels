import { useRef, useState } from 'react'
import {
  ArrowRight,
  AudioLines,
  Captions,
  ChevronDown,
  Circle,
  Clapperboard,
  Diamond,
  Download,
  Ellipsis,
  Grid2X2,
  Image as ImageIcon,
  Layers,
  List,
  Mic,
  Minus,
  Music,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Shapes,
  SlidersHorizontal,
  Square,
  Star,
  Trash2,
  Triangle,
  Type,
  Upload,
  UploadCloud,
  Video,
  X,
} from 'lucide-react'
import { contains, shapes } from '../shared/edit.js'
import {
  api,
  asset,
  clock,
  looks,
  original,
  s,
  stockFiles,
  uid,
  useStudio,
  type Item,
  type Media,
  type Tab,
} from './model'
import { Wave } from './Timeline'

const tabs: [Tab, typeof Type][] = [
  ['Media', Clapperboard],
  ['Audio', Music],
  ['Text', Type],
  ['Captions', Captions],
  ['Elements', Shapes],
  ['Filters', SlidersHorizontal],
]
const presets: Partial<Item>[] = [
  { text: 'Headline', font: 'Modern', size: 0.091 },
  { text: 'ON THE ROAD', font: 'Condensed', size: 0.12, tracking: 0.085 },
  { text: 'Storyteller', font: 'Serif', size: 0.091, color: '#ffdda8' },
  { text: 'Just go!', font: 'Marker', size: 0.104, color: '#ddfc80', rotation: -7 },
  { text: 'SUBTITLE', font: 'Light', size: 0.049, tracking: 0.32 },
  { text: 'Chapter 01', font: 'Modern', size: 0.056, background: '#8963ef', motion: 'rise', x: 0.24, y: 0.8 },
  { text: 'LIVE', font: 'Condensed', size: 0.08, background: '#ea454a', tracking: 0.1 },
  { text: 'Impact', font: 'Modern', size: 0.113, color: '#fff994', outline: 0.07, shadow: true },
]
export function Nav() {
  useStudio()
  return (
    <nav className="tools-nav panel">
      {tabs.map(([label, Icon]) => (
        <button
          key={label}
          className={s.tab === label ? 'selected' : ''}
          onClick={() => {
            s.tab = label
            s.update()
          }}
        >
          <Icon />
          {label}
        </button>
      ))}
    </nav>
  )
}
function MediaPanel() {
  const [list, setList] = useState(false),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState(''),
    [menu, setMenu] = useState<Media | null>(null)
  const [filter, setFilter] = useState('All media'),
    [preview, setPreview] = useState<Media | null>(null)
  const [pos, setPos] = useState([0, 0])
  const order = (m: Media) => stockFiles.indexOf(m.name)
  const media = s.media
    .filter(
      (m) =>
        (filter === 'All media' || filter === m.type) && m.name.toLowerCase().includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      order(a) >= 0 && order(b) >= 0
        ? order(a) - order(b)
        : order(a) < 0 && order(b) < 0
          ? s.media.indexOf(b) - s.media.indexOf(a)
          : order(a) - order(b),
    )
  function open(e: React.MouseEvent, m: Media) {
    e.stopPropagation()
    e.preventDefault()
    setMenu(m)
    setPos([Math.min(e.clientX, innerWidth - 226), Math.min(e.clientY, innerHeight - 287)])
  }
  const remove = async (m: Media) => {
    if (!window.confirm('Permanently delete “' + m.name + '” from the shared media library?')) return
    try {
      await s.flush()
      await api('media/' + m.id, 'DELETE')
      s.setMedia(s.media.filter((a) => a.id !== m.id))
    } catch (e) {
      s.handle(e)
    }
  }
  return (
    <>
      <div className="panel-title">
        <h2>Project media</h2>
        <div className="flex-end">
          <button
            title="Search media"
            className={search ? 'active' : ''}
            onClick={() => {
              setSearch(!search)
              setQuery('')
            }}
          >
            <Search />
          </button>
          <button title={list ? 'Grid view' : 'List view'} onClick={() => setList(!list)}>
            {list ? <Grid2X2 /> : <List />}
          </button>
        </div>
      </div>
      <div className="media-actions">
        {search && (
          <input
            autoFocus
            type="search"
            placeholder="Search files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <button className="import" onClick={() => s.openFile?.()}>
          <Plus size={18} />
          Import media
        </button>
      </div>
      <div className="media-filters">
        <label className="select-plain">
          {filter}
          <ChevronDown size={14} />
          <select aria-label="Filter media" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {['All media', 'video', 'image', 'audio'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <span>
          {media.length} {media.length === 1 ? 'item' : 'items'}
        </span>
      </div>
      <div className="library-scroll">
        {s.uploads.map((f, k) => (
          <div className="upload" key={k}>
            <span>{f.name}</span>
            <small>{f.progress === 1 ? 'Processing' : Math.round(f.progress * 100) + '%'}</small>
            <button onClick={() => f.request.abort()}>
              <X />
            </button>
            <i style={{ width: f.progress * 100 + '%' }} />
          </div>
        ))}
        <div className={'media-grid ' + (list ? 'list' : '')}>
          {media.map((m) => {
            const Icon = m.type === 'audio' ? Music2 : m.type === 'video' ? Video : ImageIcon
            return (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                draggable
                className="media-card"
                title={m.name + ' · Click to preview, drag to timeline'}
                onClick={() => {
                  s.pause()
                  setPreview(m)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setPreview(m)
                }}
                onContextMenu={(e) => open(e, m)}
                onDragStart={(e) => {
                  e.dataTransfer.setData('vela/media', m.id)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
              >
                <div className={'thumb ' + m.type}>
                  {m.type === 'audio' ? (
                    <Wave m={m} bar={2} color="#6cddc5" />
                  ) : (
                    <img src={asset(m.id, 'poster')} alt="" draggable={false} />
                  )}
                  <Icon className="type-icon" size={14} />
                  {m.duration != null && <span className="duration">{clock(m.duration)}</span>}
                  <button title="Media options" className="thumb-more" onClick={(e) => open(e, m)}>
                    <Ellipsis size={16} />
                  </button>
                  <button
                    className="add-clip"
                    title={'Add ' + m.name + ' to timeline'}
                    onClick={(e) => {
                      e.stopPropagation()
                      s.addMedia(m)
                    }}
                  >
                    <Plus size={17} />
                  </button>
                </div>
                <div className="card-name">{m.name}</div>
              </div>
            )
          })}
        </div>
        {!media.length &&
          (s.media.length ? (
            <div className="empty-tab">No matching files</div>
          ) : (
            <button className="dropzone" onClick={() => s.openFile?.()}>
              <UploadCloud size={32} />
              <b>Drop files here</b>Video, audio or images
            </button>
          ))}
        {!!media.length && <div className="drop-hint">Drag media to the timeline</div>}
      </div>
      {menu && (
        <div
          className="popover-back"
          onPointerDown={() => setMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu(null)
          }}
        >
          <div
            style={{ left: pos[0], top: pos[1] }}
            className="menu context-menu"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMenu(null)}
          >
            <strong>{menu.name}</strong>
            <button
              onClick={() => {
                s.pause()
                setPreview(menu)
              }}
            >
              <Play />
              Preview
            </button>
            <button onClick={() => s.addMedia(menu)}>
              <Plus />
              Add to timeline
            </button>
            {menu.type !== 'audio' && (
              <button onClick={() => s.addMedia(menu, 'overlays')}>
                <Layers />
                Add as overlay
              </button>
            )}
            {menu.type === 'video' && menu.hasAudio && (
              <button onClick={() => s.addMedia(menu, 'audio')}>
                <AudioLines />
                Use audio only
              </button>
            )}
            <a href={asset(menu.id, 'file')} download={menu.name}>
              <Download />
              Download original
            </a>
            <button className="danger" onClick={() => remove(menu)}>
              <Trash2 />
              Delete from library
            </button>
          </div>
        </div>
      )}
      {preview && (
        <div
          className="dialog-shade"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) setPreview(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPreview(null)
            e.stopPropagation()
          }}
        >
          <div className="dialog source-dialog" role="dialog">
            <div className="dialog-head">
              <h2>{preview.name}</h2>
              <button autoFocus onClick={() => setPreview(null)}>
                <X />
              </button>
            </div>
            {preview.type === 'image' ? (
              <img src={asset(preview.id)} />
            ) : preview.type === 'audio' ? (
              <audio controls autoPlay src={asset(preview.id)} />
            ) : (
              <video autoPlay controls src={asset(preview.id)} />
            )}
            <div className="dialog-actions">
              <span>
                {preview.width ? preview.width + ' × ' + preview.height : 'Audio'}{' '}
                {preview.duration ? ' · ' + preview.duration.toFixed(2) + 's' : ''}
              </span>
              {preview.type !== 'audio' && (
                <button
                  className="secondary"
                  onClick={() => {
                    s.addMedia(preview, 'overlays')
                    setPreview(null)
                  }}
                >
                  Add as overlay
                </button>
              )}
              <button
                className="primary"
                onClick={() => {
                  s.addMedia(preview)
                  setPreview(null)
                }}
              >
                Add to timeline
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
function graphicDrag(e: React.DragEvent, patch: Partial<Item>) {
  e.dataTransfer.setData('vela/text', JSON.stringify(patch))
}
function Text() {
  return (
    <>
      <button className="import" onClick={() => s.addTitle()}>
        <Plus />
        Add text
      </button>
      <h3>Title styles</h3>
      <div className="preset-grid">
        {presets.map((preset, k) => (
          <button
            key={k}
            draggable
            onDragStart={(e) => graphicDrag(e, preset)}
            onClick={() => s.addTitle(preset)}
            className="text-style"
          >
            <span
              style={{
                fontFamily: 'Vela' + preset.font,
                fontSize: k === 1 || k === 4 ? 14 : 19,
                color: preset.color,
                background: preset.background ?? undefined,
                letterSpacing: (preset.tracking || 0) + 'em',
                transform: 'rotate(' + (preset.rotation || 0) + 'deg)',
              }}
            >
              {preset.text}
            </span>
          </button>
        ))}
      </div>
      <p>Double-click text on the picture to edit it. Drag a corner to resize.</p>
    </>
  )
}
function Elements() {
  return (
    <>
      <h3>Shapes</h3>
      <div className="preset-grid shapes">
        {shapes.map((shape, k) => {
          const Icon = [Square, Circle, Diamond, Minus, ArrowRight, Star, Triangle, Circle][k]
          const patch = {
            shape,
            text: shape[0].toUpperCase() + shape.slice(1),
            size: k === 3 ? 0.012 : 0.195,
            ratio: k === 3 ? 22 : k === 4 ? 2.1 : 1,
            color: '#b69cff',
          }
          return (
            <button
              key={k}
              title={patch.text}
              draggable
              onDragStart={(e) => graphicDrag(e, patch)}
              onClick={() => s.addTitle(patch)}
            >
              <Icon size={40} fill={k === 7 || k === 4 ? 'none' : 'currentColor'} />
            </button>
          )
        })}
      </div>
      <h3>Stock visuals</h3>
      <div className="preset-grid">
        {stockFiles.slice(0, 5).map((name) => (
          <button
            key={name}
            title={'Insert ' + name}
            onClick={() =>
              s
                .stock(name)
                .then((m) => s.addMedia(m))
                .catch(s.handle)
            }
          >
            {name.endsWith('.mp4') ? (
              <video className="stock" muted preload="metadata" src={'/studio/' + name + '#t=0.1'} />
            ) : (
              <img className="stock" src={'/studio/' + name} />
            )}
          </button>
        ))}
      </div>
    </>
  )
}
function Audio() {
  const [current, play] = useState('')
  return (
    <>
      <button className="import" onClick={() => s.show('record')}>
        <Mic />
        Record voiceover
      </button>
      <h3>Music library</h3>
      {current && <audio autoPlay key={current} src={'/studio/' + current} onEnded={() => play('')} />}
      {stockFiles.slice(5).map((name, i) => (
        <div key={name} className="sound">
          <button
            className={'sound-art art-' + i}
            title="Preview music"
            onClick={() => {
              s.pause()
              play(current === name ? '' : name)
            }}
          >
            {current === name ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <div>
            <b>{name.split('.')[0]}</b>
            <small>{['00:30 · 96 BPM', '00:24 · 120 BPM', '00:36 · 80 BPM'][i]}</small>
          </div>
          <button
            title="Add to timeline"
            onClick={() => {
              play('')
              s.stock(name)
                .then((m) => s.addMedia(m))
                .catch(s.handle)
            }}
          >
            <Plus />
          </button>
        </div>
      ))}
      <h3>Your audio</h3>
      {s.media
        .filter((m) => m.hasAudio)
        .map((m) => (
          <div className="sound" key={m.id}>
            <AudioLines />
            <div>
              <b>{m.name}</b>
              <small>{clock(m.duration!)}</small>
            </div>
            <button title="Add sound only" onClick={() => s.addMedia(m, 'audio')}>
              <Plus />
            </button>
          </div>
        ))}
      <button className="secondary wide" onClick={() => s.openFile?.()}>
        <Upload />
        Import audio
      </button>
    </>
  )
}
const caption = {
  caption: true,
  background: '#111111cc',
  color: '#ffffff',
  y: 0.85,
  size: 0.042,
  font: 'Modern',
}
const parseTime = (v: string) =>
  v
    .replace(',', '.')
    .split(':')
    .reduce((sum, t) => sum * 60 + Number(t), 0)
const srtTime = (v: number) => new Date(v * 1000).toISOString().slice(11, 23).replace('.', ',')
function CaptionsTab() {
  const input = useRef<HTMLInputElement>(null)
  const lines = s.p.titles.filter((i) => i.caption).sort((a, b) => a.start - b.start)
  const read = async (f: File) => {
    const content = (await f.text()).replaceAll('\r', '')
    const items: Item[] = []
    for (const b of content.split(/\n\s*\n/)) {
      const rows = b.trim().split('\n'),
        k = rows.findIndex((l) => l.includes('-->'))
      if (k < 0) continue
      const [a, z] = rows[k].split('-->').map((v) => parseTime(v.trim().split(' ')[0]))
      const limit = Math.max(8, Math.floor((0.86 * s.p.width) / (s.p.height * caption.size * 0.79)))
      const text = rows
        .slice(k + 1)
        .map((line) => {
          const lines = ['']
          for (const word of line.replace(/<[^>]*>/g, '').split(/\s+/)) {
            if (lines.at(-1)!.length + word.length >= limit && lines.at(-1)) lines.push('')
            lines[lines.length - 1] = (lines.at(-1) + ' ' + word).trim()
          }
          return lines.join('\n')
        })
        .join('\n')
      if (a >= 0 && z > a && text.trim()) items.push({ ...caption, id: uid(), x: 0.5, text, start: a, end: z })
    }
    if (!items.length) return s.toast('No timed captions found. Choose an SRT or WebVTT file.')
    if (s.canEdit('titles'))
      s.commit({ ...s.p, titles: [...s.p.titles, ...items] }, '', { lane: 'titles', id: items[0].id })
  }
  function download() {
    const text = lines
      .map((i, k) => [k + 1, srtTime(i.start) + ' --> ' + srtTime(i.end!), i.text].join('\n'))
      .join('\n\n')
    const link = document.createElement('a')
    link.download = s.p.name + '.srt'
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 3000)
  }
  return (
    <>
      <button className="import" onClick={() => s.addTitle({ ...caption, text: 'New caption' })}>
        <Plus />
        Add caption
      </button>
      <input
        type="file"
        hidden
        accept=".srt,.vtt"
        ref={input}
        onChange={(e) => {
          if (e.target.files?.[0]) void read(e.target.files[0])
          e.target.value = ''
        }}
      />
      <div className="split-buttons">
        <button className="secondary" onClick={() => input.current?.click()}>
          <Upload />
          SRT / VTT
        </button>
        <button className="secondary" disabled={!lines.length} onClick={download}>
          <Download />
          SRT
        </button>
      </div>
      {lines.map((i) => (
        <button
          key={i.id}
          className={'caption-line ' + (s.current === i ? 'on' : '')}
          onClick={() => {
            s.select({ lane: 'titles', id: i.id })
            s.seek(i.start, true)
          }}
        >
          <small>
            {clock(i.start, s.p.fps)} – {clock(i.end!, s.p.fps)}
          </small>
          {i.text}
        </button>
      ))}
      {!lines.length && (
        <p>
          Import subtitles or add captions at the playhead. Captions appear on the picture and in the finished
          video.
        </p>
      )}
    </>
  )
}
function Filters() {
  const item =
    s.current?.mediaId && s.selected?.lane !== 'audio' ? s.current : s.p.clips.find((i) => contains(i, s.time))
  const m = s.assets.get(item?.mediaId!)
  return (
    <>
      <div className="preset-grid filters">
        {Object.entries(looks).map(([label, patch]) => {
          const look = { ...original, ...patch }
          return (
            <button
              key={label}
              onClick={() => {
                if (!item) return s.toast('Select a video or image first.')
                if (s.current !== item) s.select({ lane: 'clips', id: item.id })
                s.change(look)
              }}
            >
              <img
                src={m ? asset(m.id, 'poster') : '/studio/Golden Coast.jpg'}
                style={{
                  filter:
                    'saturate(' +
                    look.saturation +
                    ') sepia(' +
                    look.sepia +
                    ') brightness(' +
                    look.brightness +
                    ') contrast(' +
                    look.contrast +
                    ')',
                }}
              />
              {label}
            </button>
          )
        })}
      </div>
      <p>Choose a look for the selected clip. Fine-tune it in the Color tab.</p>
    </>
  )
}
export function Library() {
  const { tab } = useStudio()
  return (
    <section className="library panel">
      {tab === 'Media' ? (
        <MediaPanel />
      ) : (
        <>
          <div className="panel-title">
            <h2>{tab}</h2>
          </div>
          <div className="library-scroll" key={tab}>
            {tab === 'Text' ? (
              <Text />
            ) : tab === 'Elements' ? (
              <Elements />
            ) : tab === 'Audio' ? (
              <Audio />
            ) : tab === 'Captions' ? (
              <CaptionsTab />
            ) : (
              <Filters />
            )}
          </div>
        </>
      )}
    </section>
  )
}

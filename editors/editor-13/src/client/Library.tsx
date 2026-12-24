import {
  AudioLines,
  Captions,
  Check,
  Circle,
  CircleAlert,
  CloudUpload,
  Ellipsis,
  Folder,
  FolderMinus,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Images,
  LayoutGrid,
  List,
  ListFilter,
  LoaderCircle,
  Mic,
  Minus,
  MoveRight,
  Music,
  Music2,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RectangleHorizontal,
  RefreshCw,
  Replace,
  Search,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  SquareDashed,
  Star,
  Trash2,
  Triangle,
  Type,
  Upload,
  Video,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { family } from '../shared/fonts'
import {
  activeAt,
  clamp,
  findItem,
  mediaIds,
  secondsLabel,
  type Asset,
  type Clip,
  type Title,
  type Transition,
} from '../shared/model'
import { gradeFilter, looks } from '../shared/scene'
import { sounds } from '../shared/sounds'
import {
  addAsset,
  addSound,
  addTitle,
  applyLook,
  applyTransition,
  canReplace,
  importFiles,
  replaceClip,
  transitionTarget,
} from './actions'
import { api, url } from './api'
import { Bins, chooseBin, removeFromBin } from './Bins'
import { baseCaption } from './captions'
import { CaptionsPanel } from './CaptionsPanel'
import {
  clock,
  confirmAction,
  edit,
  notify,
  pause,
  problem,
  refreshMedia,
  retryPreview,
  select,
  set,
  state,
  useEditor,
  useTransport,
  visibleAssets,
  type Context,
} from './store'
import { transfer } from './transfers'
import { IconButton, menuFor, openMenu, Slider } from './ui'
import { Waveform } from './Waveform'

const panels = [
  { key: 'Media', icon: Images },
  { key: 'Audio', icon: Music2 },
  { key: 'Text', icon: Type },
  { key: 'Captions', icon: Captions },
  { key: 'Transitions', icon: SplitSquareHorizontal },
  { key: 'Effects', icon: Sparkles },
  { key: 'Elements', icon: Shapes },
] as const
export function openImport() {
  document.querySelector<HTMLInputElement>('#file-select')?.click()
}
export function Rail() {
  const current = useEditor(s => s.panel)
  return (
    <nav className="rail" aria-label="Tools">
      {panels.map(({ key, icon: Icon }) => (
        <button
          key={key}
          aria-pressed={current === key}
          className={current === key ? 'rail-current' : ''}
          onClick={() => set({ panel: key })}
        >
          <Icon size={20} />
          <span>{key}</span>
        </button>
      ))}
    </nav>
  )
}
function SearchBox({
  value,
  change,
  placeholder,
}: {
  value: string
  change: (s: string) => void
  placeholder: string
}) {
  return (
    <div className="search-box">
      <Search size={14} />
      <input
        placeholder={placeholder}
        aria-label={placeholder}
        value={value}
        onChange={e => change(e.target.value)}
      />
      {value && <IconButton tip="Clear search" icon={X} size={12} onClick={() => change('')} />}
    </div>
  )
}
function unavailable(m: Asset) {
  return m.preview === 'failed' || m.proxy === 'failed' || m.thumbs === 0 || m.waveform === false
}
function mediaActions(m: Asset): Context['items'] {
  const { p, librarySelection, bin } = state(),
    used = mediaIds(p).includes(m.id),
    favorite = p.favorites?.includes(m.id)
  const chosen = librarySelection.includes(m.id) ? librarySelection : [m.id]
  const folder = p.bins?.find(b => b.id === bin)
  const items: Context['items'] = [
    {
      label: 'Preview & trim',
      icon: Play,
      run: () => {
        pause()
        set({ dialog: 'source', source: m.id })
      },
    },
    { label: 'Add to timeline', icon: Plus, run: () => addAsset(m) },
  ]
  if (unavailable(m))
    items.unshift({ label: 'Retry media processing', icon: RefreshCw, run: () => void retryPreview(m.id) })
  if (canReplace(m) && state().selection.length === 1)
    items.push({ label: 'Replace selected clip', icon: Replace, run: () => replaceClip(m) })
  if (m.type !== 'audio')
    items.push({
      label: 'Add as overlay',
      icon: PictureInPicture2,
      run: () => addAsset(m, { group: 'overlays' }),
    })
  if (m.type === 'video' && m.hasAudio)
    items.push({ label: 'Add audio only', icon: AudioLines, run: () => addAsset(m, { group: 'audio' }) })
  items.push({
    label: chosen.length > 1 ? 'Add ' + chosen.length + ' files to bin' : 'Add to bin',
    icon: FolderPlus,
    run: () => chooseBin(chosen),
  })
  if (folder)
    items.push({ label: 'Remove from bin', icon: FolderMinus, run: () => removeFromBin(folder.id, chosen) })
  items.push(
    {
      label: favorite ? 'Unfavorite' : 'Favorite',
      icon: Star,
      run: () =>
        edit('Favorite media', p => {
          p.favorites = favorite ? p.favorites!.filter(id => id !== m.id) : [...(p.favorites ?? []), m.id]
        }),
    },
    null,
    {
      label: 'Delete from library',
      icon: Trash2,
      danger: true,
      run: () => {
        if (p.bins?.some(b => b.items.includes(m.id))) {
          notify('Remove this file from project bins before deleting it.', true)
          return
        }
        if (used) {
          notify('Remove this file from the timeline before deleting it.', true)
          return
        }
        confirmAction({
          title: 'Delete ' + m.name + '?',
          description:
            'This will permanently remove the source file from the media library. Completed exports stay available.',
          button: 'Delete media',
          danger: true,
          action: () => {
            void api.remove(m.id).then(refreshMedia).catch(problem)
          },
        })
      },
    },
  )
  return items
}
function AssetImage({ m, list = false }: { m: Asset; list?: boolean }) {
  const [index, setIndex] = useState(-1)
  const isAudio = m.type === 'audio'
  const Icon = isAudio ? Music : m.type === 'image' ? ImageIcon : Video
  const rows = Math.ceil((m.thumbs || 1) / 8)
  return (
    <div
      className={'asset-image' + (isAudio ? ' sound' : '')}
      onPointerMove={e => {
        if (!m.thumbs || list) return
        const b = e.currentTarget.getBoundingClientRect()
        setIndex(clamp(Math.floor(((e.clientX - b.left) / b.width) * m.thumbs), 0, m.thumbs - 1))
      }}
      onPointerLeave={() => setIndex(-1)}
    >
      {isAudio ? (
        <Waveform m={m} color="#53daba" dense />
      ) : (
        <img draggable={false} src={url(m.id, 'poster')} alt="" />
      )}
      {index >= 0 && m.thumbs && (
        <div
          className="asset-scrub"
          style={{
            backgroundImage: 'url(' + url(m.id, 'strip') + ')',
            backgroundSize: '800% ' + rows * 100 + '%',
            backgroundPosition:
              ((index % 8) / 7) * 100 + '% ' + (Math.floor(index / 8) / Math.max(1, rows - 1)) * 100 + '%',
          }}
        />
      )}
      {!list && (
        <div className="asset-type">
          <Icon size={12} />
        </div>
      )}
      {m.duration != null && !list && <div className="asset-duration">{secondsLabel(m.duration)}</div>}
      {(m.preview !== 'ready' || unavailable(m)) && (
        <div
          className="processing"
          data-tip={
            unavailable(m)
              ? 'Some previews failed. Use the media menu to retry.'
              : 'Preparing browser preview'
          }
        >
          {unavailable(m) ? <CircleAlert size={15} /> : <LoaderCircle size={14} className="spin" />}
        </div>
      )}
    </div>
  )
}
function MediaCard({ m, list }: { m: Asset; list: boolean }) {
  const selected = useEditor(s => s.librarySelection.includes(m.id))
  const favorite = useEditor(s => s.p.favorites?.includes(m.id))
  return (
    <div
      className={'asset' + (selected ? ' picked' : '')}
      draggable
      data-asset={m.id}
      tabIndex={0}
      role="button"
      aria-label={m.name}
      aria-pressed={selected}
      onDragStart={e => transfer(e, { asset: m.id })}
      onClick={e => {
        const { librarySelection } = state()
        set({
          librarySelection:
            e.shiftKey || e.metaKey || e.ctrlKey
              ? selected
                ? librarySelection.filter(id => id !== m.id)
                : [...librarySelection, m.id]
              : [m.id],
        })
      }}
      onDoubleClick={() => addAsset(m)}
      onKeyDown={e => {
        if (e.key === 'Enter' && e.currentTarget === e.target) addAsset(m)
      }}
      onContextMenu={e => openMenu(e, mediaActions(m))}
    >
      <AssetImage m={m} list={list} />
      <div className="asset-label">
        <span data-tip={m.name}>{m.name}</span>
        {favorite && <Star size={10} fill="currentColor" />}
        {list && (
          <small>
            {m.width ? m.width + '×' + m.height : 'Audio'}
            {m.duration ? ' · ' + secondsLabel(m.duration) : ''}
          </small>
        )}
      </div>
      <div className="asset-actions">
        <button
          aria-label={'More options for ' + m.name}
          className="asset-more"
          onClick={e => {
            e.stopPropagation()
            menuFor(e.currentTarget, mediaActions(m))
          }}
        >
          <Ellipsis size={15} />
        </button>
        <button
          data-tip="Add to timeline"
          aria-label={'Add ' + m.name + ' to timeline'}
          className="asset-add"
          onClick={e => {
            e.stopPropagation()
            addAsset(m)
          }}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}
function MediaPanel() {
  const assets = useEditor(s => s.assets),
    p = useEditor(s => s.p),
    uploads = useEditor(s => s.uploads),
    picked = useEditor(s => s.librarySelection)
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('All media'),
    [list, setList] = useState(false)
  const binId = useEditor(s => s.bin)
  const bin = p.bins?.find(b => b.id === binId)
  const [order, setOrder] = useState('Newest first')
  const all = visibleAssets(p, assets).filter(m => !bin || bin.items.includes(m.id))
  useEffect(() => {
    setFilter('All media')
    setSearch('')
  }, [binId, p.id])
  const used = mediaIds(p)
  const results = all.filter(
    m =>
      m.name.toLowerCase().includes(search.trim().toLowerCase()) &&
      (filter === 'All media' ||
        (filter === 'Favorites' && p.favorites?.includes(m.id)) ||
        (filter === 'In use' && used.includes(m.id)) ||
        filter.toLowerCase().startsWith(m.type)),
  )
  const items =
    order === 'Name A–Z'
      ? results.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      : order === 'Longest first'
        ? results.sort((a, b) => (b.duration || 0) - (a.duration || 0))
        : order === 'Oldest first'
          ? results
          : [
              ...results.filter(i => !i.starter && !i.sound).reverse(),
              ...results.filter(i => i.starter || i.sound),
            ]
  const pickedMedia = Object.values(assets).filter(m => picked.includes(m.id))
  useEffect(() => {
    if (picked.length === 1) {
      const el = Array.from(document.querySelectorAll<HTMLElement>('[data-asset]')).find(
        el => el.dataset.asset === picked[0],
      )
      el?.scrollIntoView({ block: 'nearest' })
    }
  }, [picked])
  return (
    <>
      <div className="library-head">
        <h2>Media</h2>
        <IconButton
          className="capture-btn"
          tip="Record video"
          icon={Video}
          onClick={() => {
            pause()
            set({ dialog: 'capture' })
          }}
          size={17}
        />
        <button className="small import-btn" onClick={openImport}>
          <Upload size={14} />
          Import
        </button>
      </div>
      <div className="library-actions">
        <SearchBox value={search} change={setSearch} placeholder="Search media" />
        <Bins
          reset={() => {
            setSearch('')
            setFilter('All media')
          }}
        />
        <IconButton
          icon={ListFilter}
          tip="Filter media"
          active={filter !== 'All media' || order !== 'Newest first'}
          onClick={e =>
            menuFor(e.currentTarget, [
              ...['All media', 'Videos', 'Images', 'Audio', 'Favorites', 'In use'].map(label => ({
                label,
                icon: filter === label ? Check : undefined,
                run: () => setFilter(label),
              })),
              null,
              ...['Newest first', 'Oldest first', 'Name A–Z', 'Longest first'].map(label => ({
                label,
                icon: order === label ? Check : undefined,
                run: () => setOrder(label),
              })),
            ])
          }
        />
        <IconButton
          icon={list ? LayoutGrid : List}
          tip={list ? 'Grid view' : 'List view'}
          onClick={() => setList(!list)}
        />
      </div>
      {(filter !== 'All media' || bin) && (
        <div className="bin-row">
          {!!bin && (
            <button
              className="filter-tag"
              aria-label="Exit bin"
              onClick={() => set({ bin: undefined, librarySelection: [] })}
            >
              <Folder size={12} />
              <span>{bin.name}</span>
              <X size={12} />
            </button>
          )}
          {filter !== 'All media' && (
            <button className="filter-tag" onClick={() => setFilter('All media')}>
              {filter}
              <X size={12} />
            </button>
          )}
        </div>
      )}
      <div className="library-scroll media-scroll">
        {uploads.map(up => (
          <div className="upload-row" key={up.id}>
            <LoaderCircle size={14} className="spin" />
            <div>
              <span>
                {up.progress === 1 ? 'Checking ' : ''}
                {up.name}
              </span>
              <progress value={up.progress} max={1} />
            </div>
            <IconButton tip="Cancel import" size={14} icon={X} onClick={() => up.abort.abort()} />
          </div>
        ))}
        {!items.length &&
          (!all.length ? (
            <button className="import-drop" onClick={openImport}>
              <CloudUpload size={26} />
              <strong>Import media</strong>
              <span>Drop video, audio or images here</span>
            </button>
          ) : (
            <div className="empty-state">
              <Search size={22} />
              <strong>No matching media</strong>
              <button
                className="ghost"
                onClick={() => {
                  setFilter('All media')
                  setSearch('')
                }}
              >
                Clear filters
              </button>
            </div>
          ))}
        <div className={list ? 'asset-list' : 'asset-grid'}>
          {items.map(m => (
            <MediaCard key={m.id} m={m} list={list} />
          ))}
        </div>
      </div>
      {pickedMedia.length > 0 && (
        <div className="library-foot">
          <button
            className="ghost"
            onClick={() => {
              if (pickedMedia.length === 1) {
                pause()
                set({ source: pickedMedia[0].id, dialog: 'source' })
              } else set({ librarySelection: [] })
            }}
          >
            {pickedMedia.length === 1 ? (
              <>
                <Play size={13} />
                Preview
              </>
            ) : (
              'Clear selection'
            )}
          </button>
          <IconButton
            icon={FolderPlus}
            size={15}
            tip="Add selected to bin"
            onClick={() => chooseBin(pickedMedia.map(m => m.id))}
          />
          <button
            className="secondary small"
            onClick={() => {
              pickedMedia.forEach(m => addAsset(m))
              set({ librarySelection: [] })
            }}
          >
            <Plus size={13} />
            Add {pickedMedia.length > 1 ? pickedMedia.length : 'to timeline'}
          </button>
        </div>
      )}
    </>
  )
}
function AudioPanel() {
  const [playing, setPlaying] = useState(''),
    [query, setQuery] = useState('')
  const player = useRef<HTMLAudioElement>(null)
  const preview = (key: string) => {
    const el = player.current!
    el.pause()
    if (playing === key) {
      setPlaying('')
      return
    }
    pause()
    el.src = '/api/sounds/' + key
    el.volume = 0.65
    setPlaying(key)
    void el.play().catch(() => setPlaying(''))
  }
  useEffect(
    () =>
      useTransport.subscribe(s => {
        if (s.playing) {
          player.current?.pause()
          setPlaying('')
        }
      }),
    [],
  )
  return (
    <>
      <audio ref={player} onEnded={() => setPlaying('')} />
      <div className="library-head">
        <h2>Audio</h2>
        <button className="small import-btn" onClick={openImport}>
          <Upload size={14} />
          Import
        </button>
      </div>
      <div className="library-actions">
        <SearchBox value={query} change={setQuery} placeholder="Search sounds" />
      </div>
      <div className="library-scroll">
        <button
          className="secondary wide"
          onClick={() => {
            pause()
            player.current?.pause()
            setPlaying('')
            set({ dialog: 'record' })
          }}
        >
          <Mic size={15} />
          Record voiceover
        </button>
        {['Music', 'Sound effects', 'Ambience'].map(group => {
          const visible = sounds.filter(
            s =>
              s.group === group &&
              (s.name + ' ' + s.tag + ' ' + s.group).toLowerCase().includes(query.trim().toLowerCase()),
          )
          return visible.length ? (
            <div className="sounds" key={group}>
              <h3>{group}</h3>
              {visible.map(s => (
                <div
                  className="sound-row"
                  key={s.id}
                  draggable
                  onDragStart={e => transfer(e, { sound: s.id })}
                >
                  <button
                    className={'sound-preview ' + s.id}
                    aria-label={'Preview ' + s.name}
                    onClick={() => preview(s.id)}
                  >
                    {playing === s.id ? (
                      <Pause size={15} fill="currentColor" />
                    ) : (
                      <Play size={15} fill="currentColor" />
                    )}
                  </button>
                  <div>
                    <span>{s.name}</span>
                    <small>
                      {s.tag} · {s.seconds < 5 ? s.seconds + 's' : secondsLabel(s.seconds)}
                    </small>
                  </div>
                  <IconButton
                    icon={Plus}
                    tip={'Add ' + s.name}
                    onClick={() => {
                      player.current?.pause()
                      setPlaying('')
                      void addSound(s.id)
                    }}
                  />
                </div>
              ))}
            </div>
          ) : null
        })}
      </div>
    </>
  )
}
const templates: { label: string; text: string; style: Partial<Title> }[] = [
  {
    label: 'Feature',
    text: 'EXPLORE',
    style: {
      font: 'inter',
      bold: true,
      tracking: 0.24,
      size: 0.11,
      fadeIn: 0.55,
      fadeOut: 0.5,
      animation: 'drift',
    },
  },
  {
    label: 'Editorial',
    text: 'Chapter One',
    style: {
      font: 'playfair-display',
      size: 0.079,
      bold: false,
      italic: true,
      animation: 'rise',
      fadeOut: 0.5,
    },
  },
  {
    label: 'Punch',
    text: 'IMPACT',
    style: { font: 'anton', bold: false, color: '#d1ff5e', size: 0.15, stroke: 0.025, animation: 'pop' },
  },
  {
    label: 'Signature',
    text: 'Wanderlust',
    style: { font: 'caveat', size: 0.095, animation: 'type', animationDuration: 1 },
  },
  {
    label: 'Lower third',
    text: 'Alex Rivera',
    style: {
      font: 'space-grotesk',
      size: 0.054,
      x: 0.245,
      y: 0.815,
      background: '#17181b',
      color: '#ffffff',
      radius: 0.08,
      animation: 'slide',
    },
  },
  {
    label: 'Highlight',
    text: 'Day one',
    style: {
      font: 'dm-sans',
      background: '#ffe264',
      color: '#17171c',
      bgOpacity: 1,
      padding: 0.36,
      radius: 0.19,
      size: 0.071,
      shadow: 0,
      animation: 'pop',
    },
  },
  {
    label: 'Documentary',
    text: '06:30 AM',
    style: { font: 'ibm-plex-mono', size: 0.059, bold: false, tracking: 0.08, animation: 'type' },
  },
  {
    label: 'Poster',
    text: 'FREERIDE',
    style: {
      font: 'bebas-neue',
      size: 0.175,
      italic: true,
      color: '#ff7959',
      shadow: 0.7,
      animation: 'slide',
    },
  },
  {
    label: 'Subtitles',
    text: 'Here we go.',
    style: { ...baseCaption, caption: false, background: undefined, stroke: 0.09 },
  },
  {
    label: 'Banner',
    text: 'BREAKING',
    style: {
      font: 'inter-black',
      color: '#ffffff',
      background: '#ed3649',
      bgOpacity: 1,
      size: 0.063,
      padding: 0.24,
      radius: 0,
      animation: 'rise',
    },
  },
  {
    label: 'Retro',
    text: 'Summer',
    style: {
      font: 'archivo-black',
      size: 0.1,
      strokeColor: '#702934',
      stroke: 0.09,
      color: '#ffb2cc',
      rotation: -6,
      animation: 'pop',
    },
  },
  {
    label: 'Minimal',
    text: 'STUDIO',
    style: { font: 'inter', bold: false, tracking: 0.45, size: 0.075, fadeIn: 0.4, fadeOut: 0.4 },
  },
]
function TextPanel() {
  return (
    <>
      <div className="library-head">
        <h2>Text</h2>
      </div>
      <div className="library-scroll">
        <button
          className="primary wide"
          draggable
          onDragStart={e => transfer(e, { title: { text: 'Your text' } })}
          onClick={() => {
            const t = addTitle()
            set({ editing: t.id })
          }}
        >
          <Plus size={16} />
          Add text
        </button>
        <h3>Text presets</h3>
        <div className="preset-grid">
          {templates.map(({ text, label, style: v }) => (
            <button
              className="preset"
              key={label}
              draggable
              onDragStart={e => transfer(e, { title: { text, ...v } })}
              onClick={() => addTitle({ text, ...v })}
            >
              <div className="type-sample">
                <span
                  style={{
                    fontFamily: family(v.font, v.bold !== false),
                    fontStyle: v.italic ? 'italic' : undefined,
                    letterSpacing: (v.tracking || 0) * 0.7 + 'em',
                    background: v.background,
                    color: v.color,
                    padding: v.background ? '4px 6px' : 0,
                    transform: 'rotate(' + (v.rotation || 0) + 'deg)',
                    fontSize: Math.min(
                      22,
                      Math.max(11, 118 / (text.length * 0.78 + (v.tracking || 0) * text.length)),
                    ),
                  }}
                >
                  {text}
                </span>
              </div>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
const transitions: Transition['type'][] = ['dissolve', 'wipe', 'slide', 'zoom', 'dip', 'flash', 'iris']
function TransitionsPanel() {
  const p = useEditor(s => s.p)
  useEditor(s => s.selection)
  const [seconds, setSeconds] = useState(0.8)
  const target = transitionTarget(),
    clip = p.clips.find(i => i.id === target)
  return (
    <>
      <div className="library-head">
        <h2>Transitions</h2>
      </div>
      <div className="library-scroll">
        <p className="hint">Drag a transition to a cut, or click to apply it to the selected cut.</p>
        <Slider
          value={seconds}
          label="Length"
          min={0.1}
          max={3}
          step={0.1}
          onChange={setSeconds}
          scale={1}
          suffix="s"
          digits={1}
        />
        <div className="preset-grid transition-grid">
          <button
            className="preset"
            onClick={() => {
              if (target) applyTransition(target, undefined, false)
            }}
          >
            <div>
              <SquareDashed size={22} />
            </div>
            <span>None</span>
          </button>
          {transitions.map(type => (
            <button
              key={type}
              className={'preset' + (clip?.transition?.type === type ? ' chosen' : '')}
              draggable
              onDragStart={e => transfer(e, { transition: { type, duration: seconds } })}
              onClick={() => {
                if (!target) {
                  notify('Add two adjacent video clips to use a transition.')
                  return
                }
                applyTransition(target, { type, duration: seconds })
              }}
            >
              <div className={'transition-art trans-' + type}>
                <span />
                <i />
              </div>
              <span>
                {
                  {
                    dissolve: 'Dissolve',
                    wipe: 'Wipe',
                    slide: 'Push',
                    zoom: 'Zoom',
                    dip: 'Dip to black',
                    flash: 'Flash',
                    iris: 'Iris',
                  }[type]
                }
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
function EffectsPanel() {
  const p = useEditor(s => s.p),
    selection = useEditor(s => s.selection),
    assets = useEditor(s => s.assets)
  const [query, setQuery] = useState('')
  const item = findItem(p, selection.at(-1))
  const target =
    item && ['clips', 'overlays'].includes(item.group)
      ? (item.item as Clip)
      : (p.clips.find(i => activeAt(i, clock().time)) ?? p.clips[0])
  const m =
    Object.values(assets).find(m => m.id === target?.mediaId) ??
    Object.values(assets).find(m => m.type !== 'audio')
  return (
    <>
      <div className="library-head">
        <h2>Effects</h2>
        <button
          className="ghost small"
          onClick={() => {
            if (target) {
              select(target.id)
              set({ inspector: 'Adjust' })
            } else notify('Add a video or image first.')
          }}
        >
          <SlidersHorizontal size={13} />
          Adjust
        </button>
      </div>
      <div className="library-actions">
        <SearchBox value={query} change={setQuery} placeholder="Search looks" />
      </div>
      <div className="library-scroll">
        <div className="preset-grid">
          {looks
            .filter(v => v.name.toLowerCase().includes(query.trim().toLowerCase()))
            .map(v => (
              <button
                key={v.name}
                className={'preset' + (target && (target.look ?? 'Original') === v.name ? ' chosen' : '')}
                draggable
                onDragStart={e => transfer(e, { look: v })}
                onClick={() => applyLook(target?.id ?? '', v.name, v.grade)}
              >
                <div className="look">
                  <i
                    style={{
                      backgroundImage: m ? 'url(' + url(m.id, 'poster') + ')' : undefined,
                      filter: gradeFilter(v.grade, 90),
                    }}
                  />
                  {!!v.grade.vignette && <b style={{ opacity: v.grade.vignette }} />}
                </div>
                <span>{v.name}</span>
              </button>
            ))}
        </div>
      </div>
    </>
  )
}
function ElementsPanel() {
  const elements = [
    ['box', 'Rectangle', RectangleHorizontal, 0.18, 0.32],
    ['circle', 'Circle', Circle, 0.22, 0.22],
    ['ring', 'Ring', Circle, 0.22, 0.22],
    ['arrow', 'Arrow', MoveRight, 0.11, 0.35],
    ['line', 'Line', Minus, 0.012, 0.6],
    ['triangle', 'Triangle', Triangle, 0.21, 0.24],
    ['star', 'Star', Star, 0.23, 0.23],
    ['heart', 'Heart', Heart, 0.23, 0.23],
    ['check', 'Check', Check, 0.16, 0.2],
  ] as const
  const [color, setColor] = useState('#c4fa58')
  return (
    <>
      <div className="library-head">
        <h2>Elements</h2>
      </div>
      <div className="library-scroll">
        <div className="swatches">
          {['#ffffff', '#c4fa58', '#7cd8ff', '#c2a1ff', '#ffaf55', '#ff566e', '#101015'].map(v => (
            <button
              key={v}
              className={color === v ? 'chosen' : ''}
              style={{ background: v }}
              aria-label={v}
              onClick={() => setColor(v)}
            />
          ))}
        </div>
        <div className="preset-grid">
          {elements.map(([shape, text, Icon, size, width]) => {
            const title = { shape, text, color, size, width, shadow: 0 }
            return (
              <button
                className="preset"
                key={shape}
                draggable
                onDragStart={e => transfer(e, { title })}
                onClick={() => addTitle(title)}
              >
                <div>
                  <Icon
                    size={32}
                    color={color}
                    strokeWidth={2}
                    fill={['ring', 'arrow', 'line', 'check'].includes(shape) ? 'none' : color}
                  />
                </div>
                <span>{text}</span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
export function Library() {
  const panel = useEditor(s => s.panel)
  const Page = {
    Media: MediaPanel,
    Text: TextPanel,
    Audio: AudioPanel,
    Captions: CaptionsPanel,
    Transitions: TransitionsPanel,
    Effects: EffectsPanel,
    Elements: ElementsPanel,
  }[panel]
  return (
    <aside className="library" aria-label={panel + ' library'}>
      <input
        id="file-select"
        type="file"
        multiple
        hidden
        accept="video/*,audio/*,image/*,.mov,.mkv,.m4a,.avi,.heic,.flac,.mts,.m2ts"
        onChange={e => {
          if (e.target.files?.length) void importFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <Page />
    </aside>
  )
}

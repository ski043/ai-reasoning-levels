import {
  AlignStartVertical,
  ArrowDownToLine,
  AudioLines,
  AudioWaveform,
  BetweenVerticalStart,
  BookMarked,
  BookmarkPlus,
  ChevronDown,
  ChevronsLeft,
  ChevronsLeftRight,
  Clapperboard,
  Copy,
  Diamond,
  Eye,
  EyeOff,
  Film,
  Flag,
  FoldHorizontal,
  GalleryHorizontalEnd,
  Hand,
  Image as ImageIcon,
  Layers,
  Link2,
  Lock,
  LockOpen,
  Magnet,
  Mic,
  Minus,
  MoreHorizontal,
  MousePointer2,
  MoveDown,
  MoveHorizontal,
  MoveUp,
  Music,
  Pause,
  PictureInPicture2,
  Plus,
  Redo2,
  Replace,
  ScanLine,
  Scissors,
  Slash,
  Slice,
  SplitSquareHorizontal,
  TextCursorInput,
  Trash2,
  Type,
  Undo2,
  Unlink,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react'
import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent as RPointer,
} from 'react'
import { rollBounds } from '../shared/edits'
import { includeGroups, selectionDetails } from '../shared/grouping'
import {
  activeAt,
  allItems,
  clamp,
  duration,
  endOf,
  findItem,
  frame,
  frameCeil,
  isTitle,
  itemsOn,
  lengthOf,
  rate,
  round,
  secondsLabel,
  sourceGain,
  timecode,
  tracksOf,
  type Asset,
  type Item,
  type Marker,
  type Project,
  type Track,
} from '../shared/model'
import { GainLine } from './AudioTools'
import { MixerButton } from './Mixer'
import { Strip, Waveform } from './Waveform'
import {
  addTitle,
  applyTransition,
  changeTrack,
  closeGaps,
  copy,
  cutTimeline,
  detach,
  duplicate,
  freezeFrame,
  groupSelection,
  importFiles,
  keyframe,
  locked,
  marker,
  moveRecipe,
  newTrack,
  paste,
  pasteStyle,
  patch,
  remove,
  removeTrack,
  rollRecipe,
  slipRecipe,
  split,
  trimRecipe,
} from './actions'
import {
  beginGesture,
  clock,
  confirmAction,
  edit,
  finishGesture,
  notify,
  pause,
  previewGesture,
  restore,
  seek,
  seekStart,
  select,
  set,
  state,
  transport,
  useEditor,
  useTransport,
  type Context,
} from './store'
import { acceptDrop, readDrop } from './transfers'
import { IconButton, Range, menuFor, openMenu, pointerDrag, useSize } from './ui'

const PAD = 12
type Lane = { track: Track; items: Item[]; height: number; part: number }
type Metrics = { px: number; header: number; span: number; scroll: number; visible: number }
function layout(p: Project, h: number): Lane[] {
  const tracks = tracksOf(p)
  const rows: Lane[] = []
  for (const t of tracks) {
    const lanes: Item[][] = [[]]
    for (const i of itemsOn(p, t)) {
      const free = lanes.find(a => !a.length || endOf(a.at(-1)!) <= i.start + 1e-5)
      if (free) free.push(i)
      else lanes.push([i])
    }
    lanes.forEach((items, part) =>
      rows.push({
        track: t,
        items,
        part,
        height: { clips: 76, overlays: 60, titles: 36, audio: 51 }[t.group],
      }),
    )
  }
  const scale = clamp((h - 41) / rows.reduce((s, r) => s + r.height, 0), 0.735, 1.25)
  return rows.map(row => ({ ...row, height: Math.floor(row.height * scale) }))
}
export function zoomTo(zoom: number, anchor = clock().time, fit = false) {
  const scroller = document.querySelector('.tl-scroll')
  if (scroller) {
    const old = state().fit * state().zoom
    const pos = anchor * old - scroller.scrollLeft
    requestAnimationFrame(() => {
      scroller.scrollLeft = fit
        ? 0
        : Math.max(
            0,
            anchor * state().fit * state().zoom -
              (pos < 0 || pos > scroller.clientWidth ? scroller.clientWidth * 0.4 : pos),
          )
    })
  }
  set({ zoom: clamp(zoom, 0.25, Math.max(8, Math.min(5000, 1200 / Math.max(state().fit, 0.001)))) })
}
function Toolbar() {
  const tool = useEditor(s => s.tool),
    snap = useEditor(s => s.snap),
    ripple = useEditor(s => s.ripple)
  const canUndo = useEditor(s => !!s.past.length),
    canRedo = useEditor(s => !!s.future.length)
  const hasSelection = useEditor(s => !!s.selection.length),
    zoom = useEditor(s => s.zoom),
    fit = useEditor(s => s.fit)
  const max = Math.max(8, Math.min(5000, 1200 / Math.max(fit, 0.001)))
  return (
    <div className="timeline-toolbar">
      <div className="tools">
        <IconButton icon={Undo2} tip="Undo|⌘ Z" disabled={!canUndo} onClick={() => restore()} />
        <IconButton icon={Redo2} tip="Redo|⇧ ⌘ Z" disabled={!canRedo} onClick={() => restore(true)} />
        <div className="v-rule" />
        <IconButton
          icon={MousePointer2}
          tip="Select|V"
          active={tool === 'Select'}
          onClick={() => set({ tool: 'Select' })}
          size={18}
        />
        <IconButton
          icon={Slice}
          tip="Blade|B"
          active={tool === 'Blade'}
          onClick={() => set({ tool: 'Blade' })}
          size={17}
        />
        <IconButton
          icon={MoveHorizontal}
          tip="Slip source|Y"
          active={tool === 'Slip'}
          onClick={() => set({ tool: 'Slip' })}
          size={17}
        />
        <IconButton
          icon={ChevronsLeftRight}
          tip="Roll edit|U"
          active={tool === 'Roll'}
          onClick={() => set({ tool: 'Roll' })}
          size={17}
        />
        <IconButton
          icon={Hand}
          tip="Pan|H"
          active={tool === 'Hand'}
          onClick={() => set({ tool: 'Hand' })}
          size={17}
        />
        <div className="v-rule" />
        <IconButton icon={Scissors} tip="Split at playhead|S" onClick={() => split()} size={18} />
        <IconButton icon={Copy} tip="Duplicate|⌘ D" disabled={!hasSelection} onClick={duplicate} />
        <IconButton icon={Trash2} tip="Delete|⌫" disabled={!hasSelection} onClick={() => remove()} />
        <div className="v-rule" />
        <IconButton icon={Magnet} tip="Snapping|N" active={snap} onClick={() => set({ snap: !snap })} />
        <IconButton
          icon={FoldHorizontal}
          tip="Ripple editing|R"
          active={ripple}
          onClick={() => set({ ripple: !ripple })}
          size={18}
        />
        <IconButton icon={BookmarkPlus} tip="Add marker|M" onClick={() => marker()} />
        <IconButton
          icon={Mic}
          tip="Record voiceover"
          onClick={() => {
            pause()
            set({ dialog: 'record' })
          }}
        />
        <IconButton
          icon={MoreHorizontal}
          tip="More timeline tools"
          onClick={e =>
            menuFor(e.currentTarget, [
              {
                label: 'Split all tracks',
                icon: Scissors,
                hint: '⇧ S',
                run: () => split(clock().time, [], true),
              },
              { label: 'Close video gaps', icon: ChevronsLeft, run: closeGaps },
              {
                label: 'Manage chapters',
                icon: BookMarked,
                hint: '⇧ C',
                run: () => {
                  pause()
                  set({ dialog: 'chapters' })
                },
              },
              {
                label: 'Paste',
                icon: Copy,
                disabled: !state().clipBoard.length,
                hint: '⌘ V',
                run: () => paste(),
              },
              null,
              { label: 'Mark in', icon: AlignStartVertical, hint: 'I', run: () => markRange(true) },
              { label: 'Mark out', icon: ArrowDownToLine, hint: 'O', run: () => markRange(false) },
              {
                label: 'Lift marked range',
                icon: SplitSquareHorizontal,
                disabled: !clock().range,
                run: () => cutTimeline(false),
              },
              {
                label: 'Extract marked range',
                hint: '⇧ X',
                icon: FoldHorizontal,
                disabled: !clock().range,
                run: () => cutTimeline(true),
              },
              {
                label: 'Clear loop range',
                disabled: !clock().range,
                run: () => transport({ range: undefined, loop: false }),
              },
            ])
          }
        />
      </div>
      <div className="tools zoom-tools">
        <MixerButton />
        <div className="v-rule" />
        <IconButton icon={ScanLine} tip="Fit timeline|⇧ Z" onClick={() => zoomTo(1, 0, true)} size={18} />
        <div className="v-rule" />
        <IconButton
          icon={Minus}
          tip="Zoom out|−"
          size={16}
          onClick={() => zoomTo(zoom / 1.4)}
          disabled={zoom <= 0.25}
        />
        <Range
          label="Timeline zoom"
          className="zoom-range"
          min={-2}
          max={Math.log2(max)}
          step={0.01}
          value={Math.log2(zoom)}
          onChange={n => zoomTo(2 ** n)}
        />
        <IconButton
          icon={Plus}
          tip="Zoom in|+"
          size={16}
          onClick={() => zoomTo(zoom * 1.4)}
          disabled={zoom >= max - 0.001}
        />
      </div>
    </div>
  )
}
export function markRange(start: boolean) {
  const t = clock().time,
    end = duration(state().p),
    cur = clock().range
  if (!end) return
  const a = start ? t : (cur?.[0] ?? 0),
    b = start ? (cur?.[1] ?? end) : t
  let range: [number, number] = a < b ? [a, b] : start ? [t, end] : [0, t]
  if (range[1] - range[0] < 1 / state().p.fps)
    return notify('The loop range needs to be at least one frame long.')
  transport({ range, loop: true })
}
function layerMenu(t?: Track): Context['items'] {
  const items: Context['items'] = [
    {
      label: 'Add overlay track',
      icon: PictureInPicture2,
      run: () =>
        edit('Add overlay track', p => {
          newTrack(p, 'overlays')
        }),
    },
    {
      label: 'Add text track',
      icon: Type,
      run: () =>
        edit('Add text track', p => {
          newTrack(p, 'titles')
        }),
    },
    {
      label: 'Add audio track',
      icon: AudioLines,
      run: () =>
        edit('Add audio track', p => {
          newTrack(p, 'audio')
        }),
    },
  ]
  if (t) {
    const list = tracksOf(state().p),
      idx = list.findIndex(v => t.id === v.id)
    const changeOrder = (n: number) =>
      edit('Reorder tracks', p => {
        list.splice(idx, 1)
        list.splice(idx + n, 0, t)
        p.tracks = list
      })
    items.push(
      null,
      {
        label: 'Move track up',
        icon: MoveUp,
        disabled: list[idx - 1]?.group !== t.group,
        run: () => changeOrder(-1),
      },
      {
        label: 'Move track down',
        icon: MoveDown,
        disabled: list[idx + 1]?.group !== t.group,
        run: () => changeOrder(1),
      },
      {
        label: 'Select track clips',
        icon: Layers,
        run: () => select(itemsOn(state().p, t).map(i => i.id)),
        disabled: t.locked,
      },
      {
        label: 'Remove track',
        icon: Trash2,
        danger: true,
        disabled: t.group === 'clips' || t.locked,
        run: () => {
          if (!itemsOn(state().p, t).length) removeTrack(t.id)
          else
            confirmAction({
              title: 'Remove ' + t.name + '?',
              description: 'This also removes the items on this track. You can undo this edit.',
              button: 'Remove track',
              danger: true,
              action: () => removeTrack(t.id),
            })
        },
      },
    )
  }
  return items
}
function TrackHeader({ row }: { row: Lane }) {
  const { track: t, part } = row
  const [renaming, setRename] = useState(false)
  const Icon =
    t.group === 'titles'
      ? Type
      : t.group === 'clips'
        ? Video
        : t.group === 'audio'
          ? AudioLines
          : PictureInPicture2
  const isAudio = t.group === 'audio'
  return (
    <div
      className={'track-header ' + t.group}
      data-tip={part ? t.name + ' · overlapping items' : undefined}
      onContextMenu={e => openMenu(e, layerMenu(t))}
    >
      <button
        className="track-type"
        data-tip={t.name + ' track options'}
        onClick={e => menuFor(e.currentTarget, layerMenu(t))}
      >
        <Icon size={15} />
      </button>
      {renaming ? (
        <input
          className="track-name-input"
          aria-label="Track name"
          autoFocus
          defaultValue={t.name}
          maxLength={60}
          onFocus={e => e.currentTarget.select()}
          onBlur={e => {
            if (e.target.value.trim()) changeTrack(t.id, { name: e.target.value.trim() })
            setRename(false)
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') setRename(false)
          }}
        />
      ) : (
        <span
          className="track-name"
          onDoubleClick={() => setRename(true)}
          data-tip="Double-click to rename"
        >
          {t.name}
        </span>
      )}
      {!renaming && (
        <>
          <IconButton
            icon={t.locked ? Lock : LockOpen}
            tip={(t.locked ? 'Unlock ' : 'Lock ') + t.name}
            size={13}
            active={t.locked}
            onClick={() => changeTrack(t.id, { locked: !t.locked })}
          />
          {isAudio ? (
            <IconButton
              size={14}
              icon={t.muted ? VolumeX : Volume2}
              active={t.muted}
              tip={(t.muted ? 'Unmute ' : 'Mute ') + t.name}
              onClick={() => changeTrack(t.id, { muted: !t.muted })}
            />
          ) : (
            <IconButton
              size={14}
              icon={t.hidden ? EyeOff : Eye}
              active={t.hidden}
              tip={(t.hidden ? 'Show ' : 'Hide ') + t.name}
              onClick={() => changeTrack(t.id, { hidden: !t.hidden })}
            />
          )}
        </>
      )}
    </div>
  )
}
function rulerLabel(t: number, fps: number, spacing: number) {
  if (spacing >= 1) return secondsLabel(t)
  return timecode(t, fps, true)
}
const Ruler = memo(function Ruler({
  metrics,
  markers,
  onDown,
  fps,
}: {
  metrics: Metrics
  markers?: Marker[]
  onDown: (e: RPointer) => void
  fps: number
}) {
  const { visible, scroll, px, span } = metrics
  const range = useTransport(s => s.range)
  const steps = [
    1 / fps,
    2 / fps,
    5 / fps,
    10 / fps,
    0.5,
    1,
    2,
    3,
    5,
    10,
    15,
    20,
    30,
    60,
    120,
    180,
    300,
    600,
    900,
    1800,
    3600,
    7200,
    14400,
    36000,
    86400,
  ]
  const major = steps.find(s => s * px >= (s < 1 ? 82 : 56)) || 86400
  const small =
    major / (major <= 1 / fps ? 1 : major <= 2 / fps ? 2 : major === 3 ? 3 : major * px > 90 ? 8 : 4)
  const ticks = []
  const a = Math.max(0, Math.floor((scroll - 65) / px / small)),
    end = Math.ceil((scroll + visible + 30) / px / small)
  for (let i = a; i <= end; i++) {
    const t = i * small,
      isMajor = Math.abs(t / major - Math.round(t / major)) < 0.0001
    ticks.push(
      <div key={i} className={'ruler-tick' + (isMajor ? ' major' : '')} style={{ left: t * px }}>
        {isMajor && t * px - scroll < visible - (major < 1 ? 64 : 40) && (
          <span>{rulerLabel(t, fps, major)}</span>
        )}
      </div>,
    )
  }
  return (
    <div className="ruler" onPointerDown={onDown}>
      <div className="ruler-header" onPointerDown={e => e.stopPropagation()}>
        <button className="track-add" onClick={e => menuFor(e.currentTarget, layerMenu())}>
          <Plus size={14} /> Add track <ChevronDown size={12} />
        </button>
      </div>
      <div className="ruler-inner" style={{ marginLeft: PAD, width: span }}>
        {range && (
          <div className="time-range" style={{ left: range[0] * px, width: (range[1] - range[0]) * px }} />
        )}
        {ticks}
        {markers?.map(m => (
          <button
            className="marker"
            key={m.id}
            style={{ left: m.time * px, color: m.color }}
            data-tip={(m.chapter ? 'Chapter · ' : '') + m.name + ' · Double-click to edit'}
            aria-label={m.name}
            onPointerDown={e => {
              e.stopPropagation()
              pause()
              seek(m.time, false)
            }}
            onDoubleClick={() => set({ dialog: 'marker', marker: m.id })}
            onContextMenu={e =>
              openMenu(e, [
                { label: 'Edit marker', icon: Flag, run: () => set({ dialog: 'marker', marker: m.id }) },
                {
                  label: 'Delete marker',
                  icon: Trash2,
                  danger: true,
                  run: () =>
                    edit('Delete marker', p => {
                      p.markers = p.markers?.filter(a => a.id !== m.id)
                    }),
                },
              ])
            }
          >
            {m.chapter ? <BookMarked size={14} /> : <Flag fill="currentColor" size={13} />}
          </button>
        ))}
        <Needle px={px} head />
      </div>
    </div>
  )
})
function Needle({ px, head = false }: { px: number; head?: boolean }) {
  const time = useTransport(s => s.time)
  return (
    <div
      className={head ? 'playhead-cap' : 'playhead-line'}
      style={{ transform: 'translateX(' + Math.round(time * px) + 'px)' }}
    >
      {head && (
        <svg width="14" height="32" viewBox="0 0 14 32">
          <path d="M1 4Q1 2 3 2H11Q13 2 13 4V14L7 20L1 14Z" fill="currentColor" />
          <path d="M7 18V32" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      )}
    </div>
  )
}
function clipMenu(id: string): Context['items'] {
  const { p, assets } = state(),
    hit = findItem(p, id)
  if (!hit) return []
  const { item: i, group } = hit
  const items: Context['items'] = [
    { label: 'Split here', icon: Scissors, hint: 'S', run: () => split() },
    { label: 'Duplicate', icon: Copy, hint: '⌘ D', run: duplicate },
    { label: 'Copy', icon: Copy, hint: '⌘ C', run: () => copy() },
    {
      label: 'Paste',
      icon: BetweenVerticalStart,
      hint: '⌘ V',
      run: () => paste(),
      disabled: !state().clipBoard.length,
    },
    {
      label: 'Paste attributes',
      icon: Replace,
      hint: '⇧ ⌘ V',
      run: pasteStyle,
      disabled: !state().clipBoard.length,
    },
    null,
  ]
  const info = selectionDetails(p, state().selection)
  if (info.canGroup && !info.singleGroup)
    items.push({ label: 'Group selected', icon: Link2, hint: '⌘ G', run: () => groupSelection() })
  if (info.canUngroup)
    items.push({ label: 'Ungroup', icon: Unlink, hint: '⇧ ⌘ G', run: () => groupSelection(true) })
  if (isTitle(i)) {
    if (!i.shape)
      items.push({
        label: 'Edit text',
        icon: TextCursorInput,
        run: () => {
          seek(i.start + lengthOf(i) / 2)
          set({ editing: id })
        },
      })
  } else {
    const m = assets[i.mediaId]
    if (m?.hasAudio && i.freeze == null)
      items.push({
        label: i.muted ? 'Unmute clip' : 'Mute clip',
        icon: i.muted ? Volume2 : VolumeX,
        run: () => patch(id, { muted: !i.muted }, 'Mute', false),
      })
    if (group !== 'audio' && m?.hasAudio && i.freeze == null)
      items.push({ label: 'Detach audio', icon: AudioWaveform, run: () => detach(id) })
    if (group !== 'audio' && m?.type === 'video' && i.freeze == null)
      items.push({
        label: 'Detect scenes',
        icon: Film,
        run: () => {
          select(id)
          set({ dialog: 'scenes' })
        },
      })
    if (m?.hasAudio && i.freeze == null)
      items.push({
        label: 'Normalize audio',
        icon: AudioLines,
        run: () => {
          select(id)
          set({ dialog: 'loudness' })
        },
      })
    if (group === 'clips' && m?.type === 'video' && i.freeze == null)
      items.push({ label: 'Hold frame', icon: Pause, run: () => freezeFrame(id) })
    if (group !== 'audio') items.push({ label: 'Add keyframe', icon: Diamond, run: () => keyframe(id) })
    items.push({
      label: 'Show in library',
      icon: GalleryHorizontalEnd,
      run: () => set({ panel: 'Media', bin: undefined, librarySelection: [i.mediaId] }),
    })
    if (i.transition)
      items.push({ label: 'Remove transition', icon: Slash, run: () => applyTransition(id) })
  }
  items.push(
    {
      label: i.disabled ? 'Enable' : 'Disable',
      icon: i.disabled ? Eye : EyeOff,
      run: () => patch(id, { disabled: !i.disabled }, 'Toggle clip', false),
    },
    null,
    { label: 'Delete', icon: Trash2, danger: true, hint: '⌫', run: () => remove() },
    {
      label: 'Ripple delete',
      icon: FoldHorizontal,
      danger: true,
      hint: '⇧ ⌫',
      run: () => remove(state().selection, true),
    },
  )
  return items
}
type TileProps = {
  item: Item
  row: Lane
  m?: Asset
  metrics: Metrics
  onDrag: (e: RPointer, i: Item, side?: 'left' | 'right') => void
}
const Tile = memo(function Tile({ item: i, row, m, metrics, onDrag }: TileProps) {
  const selected = useEditor(s => s.selection.includes(i.id))
  const showFades = useEditor(s => s.tool === 'Select')
  const { px, scroll, visible } = metrics,
    { track: t } = row
  const len = lengthOf(i),
    w = Math.max(3, len * px - 1),
    h = row.height - 6
  const start = px * i.start,
    offset = Math.max(0, scroll - start - 140)
  const title = isTitle(i) ? i : undefined,
    c = !isTitle(i) ? i : undefined
  const Icon = title
    ? title.shape
      ? Layers
      : Type
    : t.group === 'audio'
      ? Music
      : m?.type === 'image'
        ? ImageIcon
        : c?.freeze != null
          ? Pause
          : Film
  const sound = c && m?.hasAudio && c.freeze == null
  const muted = c?.muted || t.muted || c?.volume === 0
  const disabled = i.disabled || t.hidden
  const audio = t.group === 'audio',
    picture = !audio && !title
  const waveHeight = picture && sound ? Math.max(12, Math.floor(h * 0.25)) : 0
  const name = i.label || title?.text || m?.name || 'Untitled'
  const hasTransition = !!c?.transition && t.group === 'clips'
  if (start > scroll + visible + 160 || start + w < scroll - 160) return null
  function fade(e: RPointer, side: 'fadeIn' | 'fadeOut') {
    if (e.button !== 0 || t.locked) return
    e.stopPropagation()
    pause()
    select(i.id)
    beginGesture('Adjust fade')
    const start = i[side] ?? 0
    pointerDrag(
      m => {
        const sign = side === 'fadeIn' ? 1 : -1
        const amount = clamp(frame(start + (sign * (m.clientX - e.clientX)) / px, state().p.fps), 0, len)
        previewGesture(p => {
          const item = findItem(p, i.id)?.item
          if (item) {
            item[side] = amount
            if (side === 'fadeIn') delete item.fadeInRange
            else delete item.fadeOutRange
          }
        })
      },
      finishGesture,
      'ew-resize',
    )
  }
  return (
    <div
      className={
        'tile ' +
        t.group +
        (selected ? ' selected' : '') +
        (disabled ? ' clip-off' : '') +
        (t.locked ? ' locked' : '') +
        (muted ? ' muted' : '') +
        (title?.caption ? ' caption' : '') +
        (title?.shape ? ' graphic' : '')
      }
      style={{ left: start, width: w, height: h }}
      data-item-id={i.id}
      role="button"
      aria-label={name + ' on timeline'}
      aria-pressed={selected}
      onPointerDown={e => onDrag(e, i)}
      onDoubleClick={e => {
        if (t.locked) return
        e.stopPropagation()
        pause()
        select(i.id)
        seek(i.start + lengthOf(i) / 2)
        if (title && !title.shape) set({ editing: i.id })
        else if (c) set({ inspector: audio ? 'Audio' : 'Video' })
      }}
      onContextMenu={e => {
        if (t.locked) {
          e.preventDefault()
          return
        }
        if (!selected) select(i.groupId ? includeGroups(state().p, [i.id]) : i.id)
        const r = e.currentTarget.getBoundingClientRect()
        pause()
        seek(i.start + (e.clientX - r.left) / px)
        openMenu(e, clipMenu(i.id))
      }}
    >
      <div className="tile-inside">
        {picture && c && m && (
          <Strip
            m={m}
            from={c.in}
            to={c.out}
            freeze={c.freeze}
            height={Math.max(5, h - waveHeight - 20)}
            width={w}
            offset={offset}
            visible={visible + 320}
          />
        )}
        {sound && m && c && (
          <Waveform
            m={m}
            from={c.in}
            to={c.out}
            gain={muted ? 0 : sourceGain(c)}
            levels={c.levels}
            fadeIn={i.fadeIn}
            fadeOut={i.fadeOut}
            fadeInRange={i.fadeInRange}
            fadeOutRange={i.fadeOutRange}
            speed={rate(i)}
            dense={picture}
            color={picture ? '#64bbff' : t.id === 'ambient' ? '#60c6da' : '#5bdfc2'}
            offset={offset}
            visible={visible + 320}
          />
        )}
        {!!i.fadeIn && <div className="fade-area fade-in" style={{ width: Math.min(w, i.fadeIn * px) }} />}
        {!!i.fadeOut && (
          <div className="fade-area fade-out" style={{ width: Math.min(w, i.fadeOut * px) }} />
        )}
        <div className="tile-name">
          {i.groupId && <Link2 size={12} />}
          <Icon size={12} />
          <span>{name}</span>
          {muted && sound && <VolumeX size={12} />}
          {rate(i) !== 1 && <b>{rate(i)}×</b>}
        </div>
        {i.motion?.map(k => (
          <div key={k.at} className="motion-dot" style={{ left: k.at * px }} />
        ))}
      </div>
      {!t.locked && (
        <>
          {audio && c && w > 40 && h > 30 && (selected || c.levels?.length !== undefined) && (
            <GainLine c={c} />
          )}
          {w > 36 &&
            showFades &&
            (['fadeIn', 'fadeOut'] as const).map((side, index) => (
              <button
                key={side}
                className="fade-handle"
                aria-label={index ? 'Drag fade out' : 'Drag fade in'}
                style={{ [index ? 'right' : 'left']: clamp((i[side] || 0) * px - 4, 8, w - 16) }}
                data-tip={(index ? 'Fade out' : 'Fade in') + ' · ' + round(i[side] || 0, 2) + ' s'}
                onPointerDown={e => fade(e, side)}
                onDoubleClick={e => {
                  e.stopPropagation()
                  patch(i.id, { [side]: 0 }, 'Reset fade', false)
                }}
              />
            ))}
          <div className="trim trim-l" aria-label="Trim start" onPointerDown={e => onDrag(e, i, 'left')}>
            <i />
          </div>
          <div className="trim trim-r" aria-label="Trim end" onPointerDown={e => onDrag(e, i, 'right')}>
            <i />
          </div>
        </>
      )}
      {hasTransition && (
        <button
          className="cut-transition"
          data-tip={c?.transition?.type + ' · Edit transition'}
          aria-label="Edit transition"
          onPointerDown={e => e.stopPropagation()}
          onClick={() => {
            select(i.id)
            seekStart(i.start)
            set({ panel: 'Transitions', inspector: 'Video' })
          }}
        >
          <SplitSquareHorizontal size={13} />
        </button>
      )}
    </div>
  )
})
// Items within a lane are sorted and non-overlapping. Keep React components,
// media elements and waveform canvases confined to the window being edited.
function windowOf(row: Lane, metrics: Metrics) {
  const { scroll, visible, px } = metrics
  const from = (scroll - 160) / px,
    to = (scroll + visible + 160) / px
  let lo = 0,
    hi = row.items.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (endOf(row.items[mid]) < from) lo = mid + 1
    else hi = mid
  }
  const first = lo
  while (lo < row.items.length && row.items[lo].start < to) lo++
  return row.items.slice(first, lo)
}
function Overview({
  items,
  row,
  metrics,
  onDrag,
}: {
  items: Item[]
  row: Lane
  metrics: Metrics
  onDrag: TileProps['onDrag']
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const selection = useEditor(s => s.selection)
  const { scroll, visible, px } = metrics
  const left = Math.max(0, scroll - 160),
    width = Math.ceil(visible + 320),
    height = row.height - 6
  useLayoutEffect(() => {
    const el = canvas.current!
    const dpr = Math.min(2, window.devicePixelRatio)
    el.width = Math.ceil(width * dpr)
    el.height = Math.ceil(height * dpr)
    const ctx = el.getContext('2d')!
    ctx.scale(dpr, dpr)
    const colors = {
      audio: ['#246c60', '#287669'],
      titles: ['#503c75', '#614888'],
      clips: ['#244a71', '#2c5583'],
      overlays: ['#254266', '#34557c'],
    }[row.track.group]
    const selected = new Set(selection)
    for (const [n, item] of items.entries()) {
      const x = item.start * px - left
      const w = Math.max(1, lengthOf(item) * px - 0.55)
      ctx.globalAlpha = item.disabled || row.track.hidden || row.track.locked ? 0.45 : 1
      ctx.fillStyle = colors[n % 2]
      ctx.fillRect(x, 0, w, height)
      if (selected.has(item.id)) {
        ctx.strokeStyle = '#c4fa58'
        ctx.lineWidth = 1.5
        ctx.strokeRect(x, 1, Math.max(1, w - 1), height - 2)
      }
    }
  }, [items, row.track, selection, left, width, height, px])
  function target(x: number) {
    const at = (x - canvas.current!.getBoundingClientRect().left + left) / px
    return items.find(i => activeAt(i, at))
  }
  return (
    <canvas
      className="track-overview"
      ref={canvas}
      style={{ width, height, left }}
      aria-label={row.track.name + ' track overview'}
      onPointerDown={e => {
        const i = target(e.clientX)
        if (i) onDrag(e, i)
      }}
      onDoubleClick={e => {
        const i = target(e.clientX)
        if (i) {
          pause()
          select(i.id)
          seekStart(i.start)
          zoomTo(180 / (state().fit * lengthOf(i)), i.start)
        }
      }}
      onContextMenu={e => {
        const i = target(e.clientX)
        if (i && !row.track.locked) {
          pause()
          select(includeGroups(state().p, [i.id]))
          seekStart(i.start)
          openMenu(e, clipMenu(i.id))
        }
      }}
    />
  )
}
// A single window-sized mask per unlocked track keeps even a search with
// thousands of matching lines cheap to draw and scroll.
function CutPreview({ metrics, height }: { metrics: Metrics; height: number }) {
  const cuts = useEditor(s => s.cutPreview)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { scroll, visible, px, span } = metrics
  const left = Math.max(0, scroll - 80)
  const width = Math.min(visible + 160, span - left)
  useLayoutEffect(() => {
    if (!canvas.current || !cuts) return
    const c = canvas.current
    const dpr = Math.min(2, window.devicePixelRatio)
    c.width = Math.ceil(width * dpr)
    c.height = Math.ceil(height * dpr)
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.beginPath()
    for (const cut of cuts) {
      const x = cut.start * px - left
      if (x > width) break
      if (cut.end * px < left) continue
      ctx.rect(x, 0, Math.max(1, (cut.end - cut.start) * px), height)
    }
    ctx.fillStyle = '#a327315c'
    ctx.fill()
    ctx.strokeStyle = '#ff8f8c'
    ctx.stroke()
    ctx.clip()
    ctx.strokeStyle = '#ffb1aa65'
    ctx.beginPath()
    for (let i = 0; i < width + height; i += 10) {
      ctx.moveTo(i, 0)
      ctx.lineTo(i - height, height)
    }
    ctx.stroke()
  }, [cuts, left, width, height, px])
  if (!cuts || width <= 0) return null
  return <canvas ref={canvas} aria-hidden className="cut-preview" style={{ left, width, height }} />
}
function LaneTiles({
  row,
  metrics,
  onDrag,
  assets,
}: {
  row: Lane
  metrics: Metrics
  onDrag: TileProps['onDrag']
  assets: Record<string, Asset>
}) {
  const items = windowOf(row, metrics)
  const small = items.length > 90 ? items.filter(i => lengthOf(i) * metrics.px < 18) : []
  const tiny = new Set(small)
  return (
    <>
      {!!small.length && <Overview items={small} row={row} metrics={metrics} onDrag={onDrag} />}
      {items.map(i =>
        tiny.has(i) ? null : (
          <Tile
            key={i.id}
            m={isTitle(i) ? undefined : assets[i.mediaId]}
            row={row}
            item={i}
            metrics={metrics}
            onDrag={onDrag}
          />
        ),
      )}
    </>
  )
}
function candidates(p: Project, excluded: string[], play = true) {
  const points = [0, ...(p.markers || []).map(m => m.time)]
  if (play) points.push(clock().time)
  for (const i of allItems(p)) if (!excluded.includes(i.id)) points.push(i.start, endOf(i))
  return points
}
function magneticEdge(
  at: number,
  len: number,
  points: number[],
  px: number,
  enabled: boolean,
  fps: number,
) {
  let n = frame(at, fps),
    distance = 8 / px,
    line: number | undefined
  if (enabled)
    for (const point of points) {
      const d = point - at
      if (Math.abs(d) < distance) {
        n = point
        line = point
        distance = Math.abs(d)
      }
      const other = point - at - len
      if (len && Math.abs(other) < distance) {
        n = point - len
        distance = Math.abs(other)
        line = point
      }
    }
  return { value: Math.max(0, n), line }
}
export function Timeline() {
  const scroller = useRef<HTMLDivElement>(null)
  const { w, h } = useSize(scroller)
  const p = useEditor(s => s.p),
    assets = useEditor(s => s.assets)
  const zoom = useEditor(s => s.zoom),
    gesture = useEditor(s => s.gesture),
    tool = useEditor(s => s.tool),
    snapTime = useEditor(s => s.snapTime)
  const [scroll, setScroll] = useState(0)
  const [drop, setDrop] = useState<{ at: number; track: string }>()
  const [dragTime, setDragTime] = useState<{ x: number; y: number; text: string }>()
  const [blade, setBlade] = useState<number>()
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number }>()
  const header = w < 1160 ? 125 : w < 1450 ? 142 : 155
  const total = duration(gesture?.p || p)
  const fit = Math.max(0.001, (w - header - PAD * 2 - 28) / Math.max(2, total || 30))
  const px = fit * zoom,
    visible = Math.max(1, w - header)
  const rows = useMemo(() => layout(p, h), [p, h])
  const span = Math.max(
    visible - PAD,
    Math.ceil((Math.max(total, duration(p)) || 30) * px) + Math.max(visible * 0.15, 80),
  )
  const metrics = { header, scroll, px, visible, span }
  useLayoutEffect(() => set({ fit }), [fit])
  const positioned = useRef('')
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || !w || positioned.current === p.id) return
    positioned.current = p.id
    el.scrollLeft = zoom <= 1 ? 0 : Math.max(0, clock().time * px - visible * 0.38)
    setScroll(el.scrollLeft)
  }, [p.id, px, visible, w, zoom])
  useEffect(() => {
    const el = scroller.current!
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault()
        zoomTo(
          state().zoom * Math.exp(-e.deltaY * 0.009),
          Math.max(0, (el.scrollLeft + e.clientX - el.getBoundingClientRect().left - header - PAD) / px),
        )
      } else if (
        e.shiftKey ||
        (el.scrollHeight <= el.clientHeight + 1 && Math.abs(e.deltaY) > Math.abs(e.deltaX))
      ) {
        if (e.deltaY) {
          e.preventDefault()
          el.scrollLeft += e.deltaY
        }
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const off = useTransport.subscribe((tr, prev) => {
      if (tr.time === prev.time || state().gesture) return
      if (!tr.playing && tr.revision === prev.revision) return
      const x = tr.time * px + PAD
      if (x - el.scrollLeft < 1 || x - el.scrollLeft > visible - 8)
        el.scrollLeft = Math.max(0, x - visible * (tr.speed < 0 ? 0.8 : 0.2))
    })
    return () => {
      el.removeEventListener('wheel', wheel)
      off()
    }
  }, [px, header, visible])
  const timeAt = (clientX: number) => {
    const el = scroller.current!
    return Math.max(0, (clientX - el.getBoundingClientRect().left + el.scrollLeft - header - PAD) / px)
  }
  function pan(e: RPointer) {
    const el = scroller.current!,
      left = el.scrollLeft,
      top = el.scrollTop
    pointerDrag(m => {
      el.scrollLeft = left - (m.clientX - e.clientX)
      el.scrollTop = top - (m.clientY - e.clientY)
    })
  }
  function scrollEdge(x: number) {
    const el = scroller.current!,
      b = el.getBoundingClientRect()
    if (x < b.left + header) el.scrollLeft -= 12
    if (x > b.right - 20) el.scrollLeft += 12
  }
  function scrub(e: RPointer) {
    if (e.button === 2) return
    if (tool === 'Hand' || e.button === 1) return pan(e)
    pause()
    const points = candidates(p, [], false)
    const go = (x: number, alt: boolean) => {
      const { value } = magneticEdge(timeAt(x), 0, points, px, state().snap && !alt, p.fps)
      seek(value, false)
    }
    go(e.clientX, e.altKey)
    pointerDrag(
      m => {
        scrollEdge(m.clientX)
        go(m.clientX, m.altKey)
      },
      undefined,
      'col-resize',
    )
  }
  function region(e: RPointer) {
    const el = scroller.current!
    const origin = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
    const old = state().selection
    pause()
    pointerDrag(
      m => {
        scrollEdge(m.clientX)
        const ax = origin.x - el.scrollLeft,
          ay = origin.y - el.scrollTop
        const x = Math.min(ax, m.clientX),
          y = Math.min(ay, m.clientY)
        const r = Math.max(ax, m.clientX),
          b = Math.max(ay, m.clientY)
        const ids = new Set(old)
        const bounds = el.getBoundingClientRect()
        const min = timeAt(x),
          max = timeAt(r)
        const nodes = el.querySelectorAll<HTMLElement>('.track-row')
        rows.forEach((row, n) => {
          const a = nodes[n]?.getBoundingClientRect()
          if (row.track.locked || !a || a.top > b || a.bottom < y) return
          for (const i of row.items) if (i.start <= max && endOf(i) >= min) ids.add(i.id)
        })
        select(includeGroups(p, [...ids]))
        const left = Math.max(x, bounds.left + header),
          top = Math.max(y, bounds.top + 32)
        setMarquee({ left, top, width: Math.max(0, r - left), height: Math.max(0, b - top) })
      },
      cancel => {
        if (cancel) select(old)
        setMarquee(undefined)
      },
      'crosshair',
    )
  }
  function drag(e: RPointer, i: Item, side?: 'left' | 'right') {
    if (e.button === 2) return
    e.stopPropagation()
    if (tool === 'Hand' || e.button === 1) return pan(e)
    if (locked(i.id)) return
    pause()
    const at = frame(timeAt(e.clientX), p.fps)
    const members = i.groupId && !e.altKey ? includeGroups(p, [i.id]) : [i.id]
    if (tool === 'Blade') {
      seek(at)
      split(at, members)
      return
    }
    const slipping = tool === 'Slip'
    const previousTime = clock().time
    if (slipping) {
      if (isTitle(i) || i.freeze != null || !assets[i.mediaId]?.duration)
        return notify('Slip works on a video or sound clip.')
      if (i.in <= 0.00001 && i.out >= assets[i.mediaId].duration! - 0.00001)
        return notify('Trim the source first to leave room for a slip edit.')
      side = undefined
    }
    if (tool === 'Roll' && !side) side = at < i.start + lengthOf(i) / 2 ? 'left' : 'right'
    const roll = tool === 'Roll' ? rollBounds(p, assets, i.id, side!) : undefined
    if (tool === 'Roll' && (!roll || locked(roll.left) || locked(roll.right)))
      return notify('Roll a shared cut between two unlocked video clips.')
    if (roll && roll.max - roll.min < 1e-6)
      return notify('Trim one of these clips to leave source frames for a roll edit.')
    const old = state().selection
    if ((e.shiftKey || e.metaKey || e.ctrlKey) && !side && !slipping) {
      select(
        old.includes(i.id) ? old.filter(id => !members.includes(id)) : [...new Set([...old, ...members])],
      )
      return
    }
    const ids =
      side || slipping ? [i.id] : !e.altKey && old.includes(i.id) && old.length > 1 ? old : members
    if (ids.length > 1 && selectionDetails(p, ids).blocked) {
      select(ids)
      return notify('Unlock all selected tracks to move these clips.')
    }
    select(ids)
    const startX = e.clientX,
      startY = e.clientY
    const initial = side === 'right' ? endOf(i) : i.start
    const delta = initial - timeAt(e.clientX)
    const points = candidates(p, roll ? [roll.left, roll.right] : ids)
    let moved = false
    pointerDrag(
      m => {
        if (!moved && Math.abs(m.clientX - startX) + Math.abs(m.clientY - startY) < 3) return
        if (!moved) {
          moved = true
          beginGesture(roll ? 'Roll edit' : slipping ? 'Slip source' : side ? 'Trim clip' : 'Move clip')
        }
        scrollEdge(m.clientX)
        const raw = timeAt(m.clientX) + delta
        const { value, line } = magneticEdge(
          raw,
          side ? 0 : lengthOf(i),
          points,
          px,
          state().snap && !m.altKey,
          p.fps,
        )
        const over = (
          document.elementFromPoint(m.clientX, m.clientY)?.closest('[data-track]') as
            HTMLElement | undefined
        )?.dataset.track
        const target = rows.find(r => r.track.id === over)?.track
        previewGesture(
          roll
            ? rollRecipe(roll, value)
            : slipping
              ? slipRecipe(i.id, raw - i.start)
              : side
                ? trimRecipe(i.id, side, value)
                : moveRecipe(ids, i.id, value, target),
        )
        const changed = findItem(state().p, i.id)?.item
        if (changed) {
          const t = side === 'right' ? endOf(changed) : changed.start
          if (side || slipping) {
            const first = frameCeil(changed.start, p.fps) / p.fps
            const last = Math.max(first, (frameCeil(endOf(changed), p.fps) - 1) / p.fps)
            const target = slipping ? clamp(at, first, last) : side === 'right' ? last : first
            if (clock().time !== target) seek(target, false)
          }
          const text =
            slipping && !isTitle(changed)
              ? timecode(changed.in, p.fps) + ' → ' + timecode(changed.out, p.fps)
              : timecode(t, p.fps) + (side ? '  ·  ' + round(lengthOf(changed), 2) + ' s' : '')
          setDragTime({
            x: clamp(m.clientX, 100, innerWidth - 100),
            y: Math.min(m.clientY - 36, innerHeight - 35),
            text,
          })
        }
        set({ snapTime: slipping ? undefined : line })
      },
      cancelled => {
        setDragTime(undefined)
        if (moved) {
          finishGesture(cancelled)
          if (cancelled) seek(previousTime, false)
          return
        }
        if (!cancelled && !side) {
          select(slipping ? [i.id] : members)
          if (!activeAt(i, clock().time))
            seek(clamp(at, i.start, Math.max(i.start, endOf(i) - 1 / p.fps)), false)
        }
      },
      side || slipping ? 'ew-resize' : 'grabbing',
    )
  }
  function dropAt(e: DragEvent, track: Track, finish = false) {
    if (!acceptDrop(e)) return
    e.preventDefault()
    e.stopPropagation()
    if (track.locked) {
      if (finish) notify('Unlock this track to edit it.')
      setDrop(undefined)
      return
    }
    const at = magneticEdge(
      timeAt(e.clientX),
      0,
      candidates(p, []),
      px,
      state().snap && !e.altKey,
      p.fps,
    ).value
    if (!finish) {
      setDrop({ at, track: track.id })
      return
    }
    setDrop(undefined)
    const place = { at, track: track.id, group: track.group }
    if (e.dataTransfer.files.length) {
      void importFiles(e.dataTransfer.files, place)
      return
    }
    const id =
      (e.target as HTMLElement).closest<HTMLElement>('[data-item-id]')?.dataset.itemId ??
      itemsOn(p, track).find(i => activeAt(i, at))?.id
    readDrop(e, place, id)
  }
  return (
    <section className="timeline" aria-label="Timeline">
      <div
        className="timeline-grip"
        data-tip="Resize timeline · Double-click to reset"
        onDoubleClick={() => set({ timelineHeight: 0 })}
        onPointerDown={e => {
          if (e.button !== 0) return
          const base = e.currentTarget.parentElement!.getBoundingClientRect().height
          pointerDrag(
            m => set({ timelineHeight: clamp(base + e.clientY - m.clientY, 190, innerHeight - 325) }),
            undefined,
            'row-resize',
          )
        }}
      />
      <Toolbar />
      <div
        className={'tl-scroll tool-' + tool}
        ref={scroller}
        onScroll={e => setScroll(e.currentTarget.scrollLeft)}
        style={{ '--head': header + 'px', '--pad': PAD + 'px' } as CSSProperties}
        onDragLeave={e => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrop(undefined)
        }}
      >
        <div className="tl-content" style={{ width: header + PAD + span }}>
          <Ruler metrics={metrics} markers={p.markers} onDown={scrub} fps={p.fps} />
          <div
            className="lane-wrap"
            onPointerMove={e => {
              if (tool === 'Blade') setBlade(timeAt(e.clientX))
            }}
            onPointerLeave={() => setBlade(undefined)}
          >
            {rows.map(row => (
              <div
                className={
                  'track-row' +
                  (row.track.locked ? ' is-locked' : '') +
                  (drop?.track === row.track.id ? ' drag-over' : '') +
                  (row.track.id === 'ambient' ? ' ambient-lane' : '')
                }
                key={row.track.id + '-' + row.part}
                data-track={row.track.id}
                style={{ height: row.height }}
                onDragOver={e => dropAt(e, row.track)}
                onDrop={e => dropAt(e, row.track, true)}
              >
                <TrackHeader row={row} />
                <div
                  className="lane"
                  onPointerDown={e => {
                    if (e.button === 0 && e.shiftKey && tool === 'Select') return region(e)
                    if (e.button === 0 && tool !== 'Hand') select([])
                    scrub(e)
                  }}
                  onContextMenu={e => {
                    const at = frame(timeAt(e.clientX), p.fps)
                    openMenu(e, [
                      {
                        label: 'Paste here',
                        icon: Copy,
                        run: () => paste(at),
                        disabled: !state().clipBoard.length,
                      },
                      {
                        label: 'Add text here',
                        icon: Type,
                        run: () =>
                          addTitle({}, at, row.track.group === 'titles' ? row.track.id : undefined),
                      },
                      { label: 'Add marker here', icon: Flag, run: () => marker(at, true) },
                      null,
                      ...layerMenu(row.track),
                    ])
                  }}
                >
                  <LaneTiles row={row} metrics={metrics} onDrag={drag} assets={assets} />
                  {!row.track.locked && <CutPreview metrics={metrics} height={row.height} />}
                  {!row.items.length && row.track.group === 'clips' && (
                    <div className="lane-empty">
                      <Clapperboard size={15} />
                      Drop video or images
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div className="playhead-wrap">
              <Needle px={px} />
              {snapTime != null && <div className="snap-line" style={{ left: snapTime * px }} />}
              {drop && <div className="drop-line" style={{ left: drop.at * px }} />}
              {tool === 'Blade' && blade != null && (
                <div className="blade-line" style={{ left: blade * px }} />
              )}
            </div>
          </div>
        </div>
      </div>
      {marquee && <div className="marquee" style={marquee} />}
      {dragTime && (
        <div className="drag-time" style={{ left: dragTime.x, top: dragTime.y }}>
          {dragTime.text}
        </div>
      )}
    </section>
  )
}

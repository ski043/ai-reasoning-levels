import {
  Captions,
  ChevronDown,
  ChevronUp,
  Download,
  Merge,
  Minus,
  Plus,
  Replace,
  ScanLine,
  Scissors,
  Search,
  Trash2,
  Upload,
  WandSparkles,
  X,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Title, activeAt, trackId, tracksOf } from '../shared/model'
import { divideCue } from '../shared/transcript'
import { TranscriptCuts } from './TranscriptCuts'
import { addTitle, byStart, locked, patch, remove, splitItem, trimRecipe } from './actions'
import { baseCaption, importCaptions, saveCaptions } from './captions'
import {
  clock,
  edit,
  notify,
  pause,
  problem,
  seek,
  seekStart,
  select,
  set,
  state,
  useEditor,
  useTransport,
} from './store'
import { IconButton, Select, TimeInput } from './ui'

function jump(cue: Title) {
  pause()
  select(cue.id)
  seekStart(cue.start)
}
function divide(cue: Title, caret?: number) {
  if (locked(cue.id)) return
  const parts = divideCue(cue, state().p.fps, clock().time, caret)
  if (!parts) return notify('Place the cursor between two words in a caption at least two frames long.')
  let id = ''
  edit('Split caption', p => {
    const item = p.titles.find(i => i.id === cue.id)!
    const next = splitItem(p, 'titles', item, parts.time) as Title | undefined
    if (!next) return
    item.text = parts.left
    next.text = parts.right
    id = next.id
  })
  if (id) {
    pause()
    select(id)
    seek(parts.time, false)
  }
}
function combine(first: Title, second: Title) {
  if (locked(first.id) || locked(second.id)) return
  const text = first.text.trimEnd() + ' ' + second.text.trimStart()
  if (text.length > 50000) return notify('This combined caption is too long.', true)
  edit('Merge captions', p => {
    const cue = p.titles.find(i => i.id === first.id)!
    cue.text = text
    cue.end = Math.max(cue.end, second.end)
    cue.fadeOut = second.fadeOut
    cue.fadeOutRange = second.fadeOutRange
    p.titles = p.titles.filter(v => v.id !== second.id)
  })
  jump(first)
}
function CaptionItem({
  i,
  next,
  readOnly,
  onFocus,
}: {
  i: Title
  next?: Title
  readOnly: boolean
  onFocus: (id?: string) => void
}) {
  const fps = useEditor(s => s.p.fps)
  const current = useTransport(s => activeAt(i, s.time)),
    selected = useEditor(s => s.selection.includes(i.id))
  const ref = useRef<HTMLTextAreaElement>(null)
  const focus = () => {
    if (!selected || !activeAt(i, clock().time)) jump(i)
    else pause()
  }
  return (
    <div
      className={'caption-row' + (selected ? ' chosen' : '') + (current ? ' playing' : '')}
      onClick={e => {
        if (!(e.target as HTMLElement).closest('button')) focus()
      }}
    >
      <div>
        <TimeInput
          label="Caption start"
          disabled={readOnly}
          fps={fps}
          value={i.start}
          short
          onChange={v => edit('Caption start', trimRecipe(i.id, 'left', v))}
        />
        <Minus size={10} />
        <TimeInput
          label="Caption end"
          disabled={readOnly}
          fps={fps}
          value={i.end}
          short
          onChange={v => edit('Caption end', trimRecipe(i.id, 'right', v))}
        />
        <IconButton
          icon={Scissors}
          tip="Split caption|⌘ Enter"
          size={13}
          disabled={readOnly}
          onClick={() => divide(i, ref.current?.selectionStart)}
        />
        <IconButton
          icon={Merge}
          tip="Merge with next caption"
          size={13}
          disabled={!next || readOnly}
          onClick={() => {
            if (next) combine(i, next)
          }}
        />
        <IconButton
          icon={Trash2}
          tip="Delete caption"
          size={13}
          disabled={readOnly}
          onClick={() => remove([i.id])}
        />
      </div>
      <textarea
        ref={ref}
        disabled={readOnly}
        rows={2}
        value={i.text}
        maxLength={50000}
        aria-label="Caption"
        onFocus={() => {
          onFocus(i.id)
          focus()
        }}
        onBlur={() => onFocus()}
        onChange={e => patch(i.id, { text: e.target.value }, 'Edit caption')}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            divide(i, e.currentTarget.selectionStart)
            e.currentTarget.blur()
          }
          if (e.key === 'Escape') e.currentTarget.blur()
        }}
      />
    </div>
  )
}
const rowHeight = 100
function atTime(captions: Title[], time: number) {
  let lo = 0,
    hi = captions.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (captions[mid].start <= time + 0.0000001) lo = mid + 1
    else hi = mid
  }
  return Math.max(0, lo - 1)
}
function replaceText(captions: Title[], query: string, value: string, locks: Set<string>) {
  const targets = new Set(captions.filter(c => !locks.has(trackId(c, 'titles'))).map(c => c.id))
  if (!targets.size) return notify('Unlock the caption track first.')
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(escaped, 'giu')
  let changed = 0,
    tooLong = 0
  edit('Replace caption text', p => {
    for (const cue of p.titles) {
      if (!targets.has(cue.id)) continue
      const text = cue.text.replace(pattern, () => value)
      if (text.length > 50000) {
        tooLong++
        continue
      }
      if (text !== cue.text) {
        cue.text = text
        changed++
      }
    }
  })
  notify(
    'Updated ' +
      changed +
      ' caption' +
      (changed === 1 ? '' : 's') +
      (tooLong ? '. Some replacements were too long.' : ''),
    tooLong > 0,
  )
}
export function CaptionsPanel() {
  const titles = useEditor(s => s.p.titles)
  const tracks = useEditor(s => s.p.tracks)
  const selection = useEditor(s => s.selection.at(-1))
  const [track, setTrack] = useState('')
  const [search, setSearch] = useState('')
  const [replace, setReplace] = useState('')
  const [showReplace, setShowReplace] = useState(false)
  const [cutting, setCutting] = useState(false)
  const [active, setActive] = useState<string>()
  const [follow, setFollow] = useState(true)
  const [pos, setPos] = useState(0),
    [height, setHeight] = useState(500)
  const ref = useRef<HTMLInputElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const all = useMemo(() => titles.filter(i => i.caption).sort(byStart), [titles])
  const trackList = useMemo(() => {
    const ids = new Set(all.map(i => trackId(i, 'titles')))
    return tracksOf(state().p).filter(t => ids.has(t.id))
  }, [all, tracks])
  const locks = useMemo(() => new Set(trackList.filter(t => t.locked).map(t => t.id)), [trackList])
  const filter = trackList.some(t => t.id === track) ? track : ''
  const captions = useMemo(
    () => (filter ? all.filter(c => trackId(c, 'titles') === filter) : all),
    [all, filter],
  )
  const nextById = useMemo(() => {
    const prev = new Map<string, string>(),
      next = new Map<string, Title>()
    for (const c of captions) {
      const id = trackId(c, 'titles')
      if (prev.has(id)) next.set(prev.get(id)!, c)
      prev.set(id, c.id)
    }
    return next
  }, [captions])
  const needle = search.trim().toLowerCase()
  const matching = useMemo(
    () =>
      !needle ? captions : captions.filter(c => c.id === active || c.text.toLowerCase().includes(needle)),
    [captions, needle, active],
  )
  const index = useTransport(s => atTime(matching, s.time))
  const selected = useMemo(() => matching.findIndex(i => i.id === selection), [matching, selection])
  const scrollTo = (idx: number) => {
    const el = scroll.current
    if (!el || idx < 0) return
    const top = idx * rowHeight
    if (top < el.scrollTop || top + rowHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = top - Math.max(0, (el.clientHeight - rowHeight) * 0.4)
      setPos(el.scrollTop)
    }
  }
  useLayoutEffect(() => {
    const el = scroll.current
    if (!el) return
    const resize = new ResizeObserver(() => setHeight(el.clientHeight))
    resize.observe(el)
    return () => resize.disconnect()
  }, [!!all.length, cutting])
  // Reposition on a new cue, never while typing or manually scrolling.
  useLayoutEffect(() => {
    if (follow && !active && !needle) scrollTo(index)
  }, [index, follow, filter, needle, cutting])
  useEffect(() => {
    if (!active && selected >= 0) scrollTo(selected)
  }, [selection])
  useLayoutEffect(() => {
    if (needle && scroll.current) {
      scroll.current.scrollTop = 0
      setPos(0)
    }
  }, [needle])
  const start = Math.max(0, Math.min(matching.length - 1, Math.floor(pos / rowHeight)) - 3)
  const end = Math.min(matching.length, Math.ceil((pos + height) / rowHeight) + 3)
  const step = (n: number) => {
    if (!matching.length) return
    const i =
      selected >= 0 ? (selected + n + matching.length) % matching.length : n > 0 ? 0 : matching.length - 1
    jump(matching[i])
    scrollTo(i)
  }
  const add = () => {
    const i = addTitle(baseCaption, clock().time, filter || undefined)
    setSearch('')
    set({ editing: i.id })
  }
  const auto = () => {
    pause()
    set({ dialog: 'transcribe' })
  }
  if (cutting && all.length)
    return (
      <TranscriptCuts captions={captions} locks={locks} initial={search} close={() => setCutting(false)} />
    )
  return (
    <>
      <div className="library-head">
        <h2>Captions</h2>
        <div className="caption-buttons">
          {!!all.length && (
            <IconButton
              tip="Follow playhead"
              icon={ScanLine}
              active={follow}
              aria-pressed={follow}
              onClick={() => setFollow(!follow)}
            />
          )}
          <IconButton
            icon={Download}
            tip="Download SRT"
            disabled={!captions.length}
            onClick={() => saveCaptions(captions)}
          />
        </div>
      </div>
      <input
        type="file"
        hidden
        ref={ref}
        accept=".srt,.vtt"
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) {
            setTrack('')
            setSearch('')
            void importCaptions(f).catch(problem)
          }
          e.target.value = ''
        }}
      />
      {!all.length ? (
        <div className="library-scroll">
          <button className="primary wide" onClick={auto}>
            <WandSparkles size={15} />
            Auto captions
          </button>
          <button className="secondary wide" onClick={() => ref.current?.click()}>
            <Upload size={15} />
            Import SRT or VTT
          </button>
          <button className="secondary wide" onClick={add}>
            <Plus size={15} />
            Add caption
          </button>
          <div className="empty-state">
            <Captions size={27} />
            <strong>Subtitles for your edit</strong>
            <p>
              Transcribe speech, import subtitles or add a caption at the playhead. Captions appear in your
              video.
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="library-actions caption-buttons">
            <button className="primary" onClick={auto}>
              <WandSparkles size={15} />
              Auto captions
            </button>
            <IconButton tip="Import SRT or VTT" icon={Upload} onClick={() => ref.current?.click()} />
            <IconButton tip="Add caption" icon={Plus} onClick={add} />
          </div>
          {trackList.length > 1 && (
            <div className="library-actions">
              <Select aria-label="Caption track" value={filter} onChange={e => setTrack(e.target.value)}>
                <option value="">All caption tracks</option>
                {trackList.map((t, i) => (
                  <option value={t.id} key={t.id}>
                    {i + 1} · {t.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="library-actions cue-search">
            <div className="search-box">
              <Search size={13} />
              <input
                aria-label="Search captions"
                placeholder="Search captions"
                value={search}
                onChange={e => setSearch(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') step(e.shiftKey ? -1 : 1)
                  if (e.key === 'Escape') setSearch('')
                }}
              />
              {search && <IconButton size={12} tip="Clear search" icon={X} onClick={() => setSearch('')} />}
            </div>
            <IconButton
              icon={Replace}
              tip="Find and replace"
              active={showReplace}
              onClick={() => setShowReplace(!showReplace)}
            />
          </div>
          {showReplace && (
            <div className="library-actions cue-replace">
              <input
                aria-label="Replacement text"
                value={replace}
                placeholder="Replace with"
                onChange={e => setReplace(e.target.value)}
              />
              <button
                className="secondary"
                disabled={!needle || !matching.length}
                onClick={() => replaceText(matching, search.trim(), replace, locks)}
              >
                Replace all
              </button>
            </div>
          )}
          <div className="caption-count">
            <span>
              {needle
                ? (selected >= 0 ? selected + 1 + ' / ' : '') +
                  matching.length +
                  ' match' +
                  (matching.length === 1 ? '' : 'es')
                : captions.length + ' caption' + (captions.length === 1 ? '' : 's')}
            </span>
            <button
              className="cut-passages"
              data-tip="Cut video and audio using the transcript"
              onClick={() => {
                pause()
                setCutting(true)
              }}
            >
              <Scissors size={12} /> Cut video
            </button>
            <IconButton
              icon={ChevronUp}
              size={15}
              tip="Previous caption"
              disabled={!matching.length}
              onClick={() => step(-1)}
            />
            <IconButton
              icon={ChevronDown}
              size={15}
              tip="Next caption"
              disabled={!matching.length}
              onClick={() => step(1)}
            />
          </div>
          <div
            className="library-scroll cue-list"
            ref={scroll}
            onScroll={e => setPos(e.currentTarget.scrollTop)}
          >
            <div style={{ height: matching.length * rowHeight, paddingTop: start * rowHeight }}>
              {matching.slice(start, end).map(i => (
                <CaptionItem
                  key={i.id}
                  i={i}
                  next={nextById.get(i.id)}
                  readOnly={locks.has(trackId(i, 'titles'))}
                  onFocus={setActive}
                />
              ))}
            </div>
            {!matching.length && <p className="hint">No captions match your search.</p>}
          </div>
        </>
      )}
    </>
  )
}

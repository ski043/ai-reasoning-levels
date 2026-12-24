import { ArrowLeft, Check, Lock, Pause, Play, Scissors, Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { activeAt, duration, round, timecode, trackId, type Title } from '../shared/model'
import { cutRanges } from '../shared/ranges'
import { cutTimeline } from './actions'
import {
  clock,
  confirmAction,
  pause,
  play,
  seekStart,
  set,
  transport,
  useEditor,
  useTransport,
} from './store'
import { IconButton, useSize } from './ui'

const row = 90

export function TranscriptCuts({
  captions,
  locks,
  initial,
  close,
}: {
  captions: Title[]
  locks: Set<string>
  initial: string
  close: () => void
}) {
  const p = useEditor(s => s.p)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState(initial)
  const [pos, setPos] = useState(0)
  const [audition, setAudition] = useState('')
  const previous = useRef<string>('')
  const scroll = useRef<HTMLDivElement>(null)
  const stop = useRef<(() => void) | undefined>(undefined)
  const { h } = useSize(scroll)
  const needle = filter.trim().toLowerCase()
  const matching = useMemo(
    () => captions.filter(c => !needle || c.text.toLowerCase().includes(needle)),
    [captions, needle],
  )
  const available = (c: Title) => !locks.has(trackId(c, 'titles'))
  const picked = useMemo(
    () => captions.filter(c => checked.has(c.id) && available(c)),
    [checked, captions, locks],
  )
  const cuts = useMemo(() => cutRanges(picked, p.fps, duration(p)), [picked, p])
  useLayoutEffect(() => {
    set({ cutPreview: cuts.length ? cuts : undefined })
    return () => set({ cutPreview: undefined })
  }, [cuts])
  const length = round(
    cuts.reduce((n, s) => n + s.end - s.start, 0),
    3,
  )
  const start = Math.max(0, Math.floor(pos / row) - 3)
  const last = Math.min(matching.length, Math.ceil((pos + h) / row) + 3)
  const active = useTransport(s => {
    for (let n = start; n < last; n++) if (activeAt(matching[n], s.time)) return matching[n].id
    return ''
  })
  useLayoutEffect(() => {
    if (!scroll.current) return
    const first = needle
      ? 0
      : Math.max(
          0,
          matching.findLastIndex(c => c.start <= clock().time),
        )
    scroll.current.scrollTop = first * row
    setPos(scroll.current.scrollTop)
  }, [needle])
  useEffect(() => () => stop.current?.(), [])
  function listen(c: Title) {
    stop.current?.()
    if (audition === c.id) return
    pause()
    const { loop, range } = clock()
    transport({ loop: false })
    seekStart(c.start)
    setAudition(c.id)
    play()
    const rev = clock().revision
    const off = useTransport.subscribe(s => {
      if (!s.playing || s.revision !== rev || s.time >= c.end - 1e-7) stop.current?.()
    })
    stop.current = () => {
      off()
      stop.current = undefined
      setAudition('')
      if (clock().revision === rev) pause()
      if (loop && clock().range === range) transport({ loop })
    }
  }
  function toggle(i: number, extended: boolean) {
    const c = matching[i]
    const earlier = extended ? matching.findIndex(item => item.id === previous.current) : -1
    const from = earlier < 0 ? i : earlier
    previous.current = c.id
    const next = new Set(checked)
    const remove = next.has(c.id)
    for (let n = Math.min(from, i); n <= Math.max(from, i); n++) {
      if (!available(matching[n])) continue
      if (remove) next.delete(matching[n].id)
      else next.add(matching[n].id)
    }
    setChecked(next)
  }
  function review() {
    stop.current?.()
    pause()
    const fixed = p.tracks?.filter(t => t.locked).map(t => t.name) || []
    confirmAction({
      title: 'Cut ' + (picked.length === 1 ? 'this passage' : picked.length + ' passages') + '?',
      description:
        'Remove ' +
        length +
        ' s from all unlocked tracks and close the gaps. Markers inside the cuts will be removed.' +
        (fixed.length ? ' Locked tracks stay in place (' + fixed.join(', ') + ').' : '') +
        ' You can undo this in one step.',
      button: 'Cut from timeline',
      danger: true,
      action: () => {
        if (cutTimeline(true, cuts)) close()
      },
    })
  }
  return (
    <>
      <div className="library-head transcript-heading">
        <IconButton tip="Back to captions" icon={ArrowLeft} onClick={close} />
        <h2>Cut by transcript</h2>
      </div>
      <div className="library-actions cue-search">
        <div className="search-box">
          <Search size={13} />
          <input
            aria-label="Find passages"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            placeholder="Find passages"
            onKeyDown={e => {
              if (e.key === 'Escape') setFilter('')
            }}
          />
          {filter && <IconButton tip="Clear search" icon={X} size={12} onClick={() => setFilter('')} />}
        </div>
      </div>
      <div className="transcript-selection">
        <button
          disabled={!matching.some(available)}
          onClick={() => setChecked(new Set([...checked, ...matching.filter(available).map(c => c.id)]))}
        >
          {needle ? 'Select matches' : 'Select all'}
        </button>
        <button
          disabled={!picked.length}
          onClick={() => {
            previous.current = ''
            setChecked(new Set())
          }}
        >
          Clear
        </button>
      </div>
      <div
        className="library-scroll transcript-scroll"
        ref={scroll}
        onScroll={e => setPos(e.currentTarget.scrollTop)}
      >
        <div style={{ height: matching.length * row, paddingTop: start * row }}>
          {matching.slice(start, last).map((c, index) => {
            const locked = !available(c)
            const selected = checked.has(c.id) && !locked
            const listening = audition === c.id
            return (
              <div
                key={c.id}
                className={'passage' + (selected ? ' picked' : '') + (active === c.id ? ' current' : '')}
              >
                <button
                  className="passage-check"
                  role="checkbox"
                  aria-checked={selected}
                  aria-label={c.text}
                  disabled={locked}
                  data-tip={
                    locked ? 'Unlock this caption track first' : 'Select passage · Shift-click to extend'
                  }
                  onClick={e => toggle(start + index, e.shiftKey)}
                >
                  <span>{locked ? <Lock size={12} /> : selected ? <Check size={12} /> : null}</span>
                  <time>{timecode(c.start, p.fps, true)}</time>
                  <div>{c.text}</div>
                </button>
                <IconButton
                  tip={listening ? 'Pause passage' : 'Play passage'}
                  size={13}
                  icon={listening ? Pause : Play}
                  onClick={() => listen(c)}
                  active={listening}
                />
              </div>
            )
          })}
        </div>
        {!matching.length && <p className="hint">No passages match your search.</p>}
      </div>
      <div className="transcript-bottom">
        <p>
          {picked.length
            ? picked.length + ' selected · All unlocked tracks'
            : 'Select lines to cut the matching video and audio.'}
        </p>
        <button className="primary wide" disabled={!cuts.length} onClick={review}>
          <Scissors size={14} />
          {cuts.length ? 'Cut ' + length + ' s' : 'Cut selected passages'}
        </button>
      </div>
    </>
  )
}

import {
  BookMarked,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Flag,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { chaptersFor, chapterText } from '../shared/chapters'
import { duration, frameCeil, timecode, uid, type Marker } from '../shared/model'
import { download } from './api'
import { clock, closeDialog, edit, notify, seekStart, useEditor } from './store'
import { IconButton, Modal, TimeInput, Toggle } from './ui'

const pageSize = 40
export function ChaptersDialog() {
  const p = useEditor(s => s.p)
  const total = duration(p)
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [copied, setCopied] = useState(false)
  const output = useRef<HTMLTextAreaElement>(null)
  const markers = useMemo(() => [...(p.markers || [])].sort((a, b) => a.time - b.time), [p.markers])
  const rows = markers.filter(m => m.name.toLowerCase().includes(filter.toLowerCase()))
  const start = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1)) * pageSize
  const chapters = chaptersFor(p)
  const text = chapterText(chapters)
  const enabled = markers.filter(m => m.chapter && m.time < total)
  const selected = enabled.length > 0 && enabled.length === markers.filter(m => m.time < total).length
  const at = clock().time
  const match = markers.find(m => Math.abs(m.time - at) < 0.5 / p.fps)
  function update(id: string, change: Partial<Marker>) {
    edit(
      'Edit chapter',
      p => {
        const item = p.markers?.find(m => m.id === id)
        if (item) Object.assign(item, change)
      },
      change.name !== undefined ? 'chapter-' + id : undefined,
    )
  }
  function add() {
    const id = match?.id ?? uid()
    if (match) update(id, { chapter: true })
    else
      edit('Add chapter', p => {
        ;(p.markers ??= []).push({
          id,
          time: at,
          name: 'Chapter ' + (enabled.length + 1),
          chapter: true,
          color: '#c4fa58',
        })
      })
    setFilter('')
    setPage(Math.floor(markers.filter(m => m.time < at - 0.5 / p.fps).length / pageSize))
    requestAnimationFrame(() => {
      const field = Array.from(document.querySelectorAll<HTMLInputElement>('[data-chapter]')).find(
        el => el.dataset.chapter === id,
      )
      field?.focus()
      field?.select()
    })
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      output.current?.select()
      notify('Press Command or Control + C to copy the selected timestamps.')
    }
  }
  return (
    <Modal
      title="Chapters"
      subtitle="Embed chapters in the MP4 and copy timestamps for your description."
      width={582}
      footer={
        <>
          <button className="ghost" onClick={closeDialog}>
            Done
          </button>
          <button
            className="secondary"
            disabled={!text}
            onClick={() =>
              download(
                new Blob([text + '\n'], { type: 'text/plain;charset=utf-8' }),
                p.name + ' chapters.txt',
              )
            }
          >
            <Download size={15} />
            Save text
          </button>
          <button className="primary" disabled={!text} onClick={() => void copy()}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied' : 'Copy timestamps'}
          </button>
        </>
      }
    >
      <div className="chapters">
        <div className="chapters-top">
          <div className="search-box">
            <Search size={14} />
            <input
              value={filter}
              placeholder="Find a marker"
              aria-label="Find marker"
              onChange={e => {
                setFilter(e.target.value)
                setPage(0)
              }}
            />
          </div>
          <button className="secondary small" disabled={at >= total} onClick={add}>
            <Plus size={14} />
            At {timecode(at, p.fps)}
          </button>
        </div>
        {markers.length ? (
          <div className="chapters-top">
            <span>
              {enabled.length} of {markers.length} markers included
            </span>
            <button
              className="ghost small"
              disabled={!total}
              onClick={() =>
                edit('Change chapters', p => {
                  for (const m of p.markers || []) if (m.time < total) m.chapter = !selected
                })
              }
            >
              {selected ? 'Clear chapters' : 'Use all markers'}
            </button>
          </div>
        ) : null}
        <div className="chapter-rows">
          {rows.slice(start, start + pageSize).map((m, n) => (
            <div key={m.id} className={'chapter-item' + (m.chapter ? ' included' : '')}>
              <IconButton
                tip={'Jump to ' + m.name}
                size={15}
                icon={m.chapter ? BookMarked : Flag}
                onClick={() => {
                  seekStart(m.time)
                  closeDialog()
                }}
              />
              <TimeInput
                label={'Marker ' + (start + n + 1) + ' time'}
                value={m.time}
                fps={p.fps}
                onChange={time => update(m.id, { time })}
              />
              <input
                className="chapter-name"
                value={m.name}
                maxLength={160}
                data-chapter={m.id}
                aria-label={'Marker ' + (start + n + 1) + ' name'}
                onChange={e => update(m.id, { name: e.target.value })}
              />
              <Toggle
                value={!!m.chapter}
                label={'Include marker ' + (start + n + 1)}
                onChange={chapter => update(m.id, { chapter })}
              />
              <IconButton
                icon={Trash2}
                size={14}
                tip={'Delete marker ' + (start + n + 1)}
                onClick={() =>
                  edit('Delete marker', p => {
                    p.markers = p.markers?.filter(i => i.id !== m.id)
                  })
                }
              />
            </div>
          ))}
          {!rows.length && (
            <p className="hint">
              {filter
                ? 'No markers match your search.'
                : total
                  ? 'Move the playhead and press M to add markers, or add a chapter here.'
                  : 'Add a clip to the timeline before placing chapters.'}
            </p>
          )}
        </div>
        {rows.length > pageSize && (
          <div className="chapter-pages">
            <IconButton
              icon={ChevronLeft}
              tip="Previous markers"
              onClick={() => setPage(start / pageSize - 1)}
              disabled={!start}
            />
            {start + 1}–{Math.min(rows.length, start + pageSize)} of {rows.length}
            <IconButton
              icon={ChevronRight}
              tip="Next markers"
              onClick={() => setPage(start / pageSize + 1)}
              disabled={start + pageSize >= rows.length}
            />
          </div>
        )}
        {text && (
          <textarea
            ref={output}
            readOnly
            aria-label="Chapter timestamps"
            value={text}
            rows={Math.min(5, Math.max(chapters.length, 2))}
          />
        )}
        {p.markers?.some(m => m.chapter && frameCeil(m.time, p.fps) >= frameCeil(total, p.fps)) ? (
          <p className="hint">Chapters outside the video are omitted.</p>
        ) : enabled.length > 0 && enabled[0].time > 0 ? (
          <p className="hint">
            An introduction fills the time before the first chapter. Add a marker at the start to rename it.
          </p>
        ) : null}
      </div>
    </Modal>
  )
}

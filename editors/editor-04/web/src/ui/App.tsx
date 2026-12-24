import { CircleHelp, FolderOpen, History as HistoryIcon, Redo2, Share, Undo2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'
import { clamp, endOf, projectDuration } from '../../../shared/time.ts'
import type { Clip } from '../../../shared/types.ts'
import * as ops from '../model/ops.ts'
import * as act from '../state/actions.ts'
import { useExports, watchExports } from '../state/exports.ts'
import { flush, importFiles, saveNow } from '../state/session.ts'
import { edit, get, live, redo, select, set, setPref, toast, undo, useStore } from '../state/store.ts'
import { Btn, MenuHost, Tips } from './controls.tsx'
import { Dialogs } from './Dialogs.tsx'
import { drag } from './dnd.ts'
import { Inspector } from './Inspector.tsx'
import { Library } from './Library.tsx'
import { Timeline, zoom } from './Timeline.tsx'
import { fullscreen, Viewer } from './Viewer.tsx'

export function App() {
  const ready = useStore((s) => s.ready), missing = useStore((s) => s.missing), left = useStore((s) => s.prefs.left), right = useStore((s) => s.prefs.right), bottom = useStore((s) => s.prefs.bottom), id = useStore((s) => s.project.id), name = useStore((s) => s.project.name)
  const [over, setOver] = useState(0)
  useKeys()
  useEffect(() => { if (ready) watchExports() }, [id, ready])
  useEffect(() => { document.title = name ? `${name} – Kerf` : 'Kerf' }, [name])
  useEffect(() => { const stop = (e: Event) => { if ((e as WheelEvent).ctrlKey) e.preventDefault() }; document.addEventListener('wheel', stop, { passive: false }); return () => document.removeEventListener('wheel', stop) }, [])
  const files = (e: React.DragEvent) => !drag.now && [...e.dataTransfer.types].includes('Files')
  if (missing) return <div className="gone"><h1>{missing}</h1><Btn kind="main" onClick={() => { location.href = '/' }}>Start a new video</Btn></div>
  return (
    <div className="app" style={{ '--left': `${left}px`, '--right': `${right}px`, '--bottom': `${bottom}px` } as React.CSSProperties}
      onDragEnter={(e) => { if (files(e)) setOver((n) => n + 1) }} onDragLeave={(e) => { if (files(e)) setOver((n) => Math.max(0, n - 1)) }} onDragOver={(e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDropCapture={() => setOver(0)} onDrop={(e) => { if (e.defaultPrevented || !files(e)) return; e.preventDefault(); const l = [...e.dataTransfer.files]; set({ panel: 'media' }); importFiles(l) }}>
      <TopBar />
      <main className="work">
        <Library />
        <Split dir="x" pref="left" />
        {ready ? <Viewer /> : <div className="viewer loading"><i /></div>}
        <Split dir="x" pref="right" />
        <Inspector />
      </main>
      <Split dir="y" pref="bottom" />
      {ready && <Timeline />}
      <Dialogs /><MenuHost /><Tips />
      {over > 0 && <div className="dropall"><Upload size={22} /><b>Drop to import</b><span>On the timeline to place them right there</span></div>}
      <input id="files" type="file" multiple hidden />
    </div>
  )
}
function Split({ dir, pref }: { dir: 'x' | 'y'; pref: 'left' | 'right' | 'bottom' }) {
  const down = (e: React.PointerEvent) => {
    e.preventDefault()
    const a = dir === 'x' ? e.clientX : e.clientY, v0 = get().prefs[pref], sign = pref === 'left' ? 1 : -1
    const lim = pref === 'left' ? [268, Math.min(620, innerWidth - 700)] : pref === 'right' ? [248, 460] : [170, innerHeight - 300]
    const mv = (q: PointerEvent) => setPref(pref, Math.round(clamp(v0 + sign * ((dir === 'x' ? q.clientX : q.clientY) - a), lim[0], lim[1])))
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); document.body.classList.remove('sizing') }
    document.body.classList.add('sizing')
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  return <div className={`split ${dir}`} onPointerDown={down} onDoubleClick={() => setPref(pref, { left: 348, right: 308, bottom: 344 }[pref])} role="separator" aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'} />
}

const SAVE = { new: '', saved: 'Saved', waiting: 'Saving…', saving: 'Saving…', offline: 'No connection. Your work is kept in this browser.', conflict: 'Changed in another window', error: 'Not saved' }
function TopBar() {
  const name = useStore((s) => s.project.name), save = useStore((s) => s.save), err = useStore((s) => s.saveError), past = useStore((s) => s.past), future = useStore((s) => s.future), run = useExports((s) => s.list.find((e) => e.status === 'queued' || e.status === 'running'))
  const [text, setText] = useState<string | null>(null)
  return (
    <header className="top">
      <div className="top-l">
        <svg className="logo" viewBox="0 0 32 32" aria-label="Kerf"><path d="M6 9h8.4l-3 14H6zM17.6 9H26v14H14.6z" fill="#f3efe8" /><path d="M16.9 5h1.9l-4.7 22h-1.9z" fill="#ff5a36" /></svg>
        <Btn kind="ghost" title="All your videos" onClick={() => set({ dialog: 'projects' })}><FolderOpen size={15} />Projects</Btn>
      </div>
      <div className="top-c">
        <input className="pname" aria-label="Name of the video" value={text ?? name} size={Math.max(8, Math.min(44, (text ?? name).length))} onFocus={(e) => { setText(name); e.target.select() }} onChange={(e) => setText(e.target.value)} onBlur={() => { const v = (text ?? '').trim(); setText(null); if (v && v !== name) edit('Rename', (p) => ({ ...p, name: v })) }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setText(name); e.currentTarget.value = name; setText(null); requestAnimationFrame(() => (e.target as HTMLElement).blur()) } }} />
        <span className={`saved ${save}`} role="status" title={err ?? undefined}>{save === 'error' && err ? `Not saved: ${err}` : SAVE[save]}</span>
      </div>
      <div className="top-r">
        <Btn kind="icon" title={past.length ? `Undo: ${past[past.length - 1].label}` : 'Nothing to undo'} keys="⌘Z" disabled={!past.length} onClick={undo} id="undo"><Undo2 size={16} /></Btn>
        <Btn kind="icon" title={future.length ? `Redo: ${future[future.length - 1].label}` : 'Nothing to redo'} keys="⇧⌘Z" disabled={!future.length} onClick={redo} id="redo"><Redo2 size={16} /></Btn>
        <Btn kind="icon" title="History" onClick={() => set({ dialog: 'history' })}><HistoryIcon size={16} /></Btn>
        <Btn kind="icon" title="Keyboard shortcuts" keys="?" onClick={() => set({ dialog: 'keys' })}><CircleHelp size={16} /></Btn>
        <button type="button" id="export" className={`btn main exportbtn ${run ? 'run' : ''}`} onClick={() => set({ dialog: 'export' })} data-tip={'Make the finished video\t⌘E'} style={{ '--p': run ? `${run.progress * 100}%` : '0%' } as React.CSSProperties}><Share size={15} />{run ? `Exporting ${Math.floor(run.progress * 100)} %` : 'Export'}</button>
      </div>
    </header>
  )
}

// ---------------------------------------------------------------- keyboard

function useKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.defaultPrevented || el.isContentEditable || /^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range')) return
      const s = get(), cmd = e.metaKey || e.ctrlKey, sh = e.shiftKey, alt = e.altKey, k = e.key.toLowerCase(), code = e.code, src = s.source ? s.media[s.source.id] : null
      if (s.dialog || s.save === 'conflict' || !s.ready) { if (k === 'escape') set({ dialog: null }); return }
      const did = () => { e.preventDefault(); e.stopPropagation() }
      const p = live.player
      if (cmd) {
        if (k === 'z') { did(); if (sh) redo(); else undo() } else if (k === 'y') { did(); redo() } else if (k === 'c' && !getSelection()?.toString()) { if (act.copy()) did() } else if (k === 'x') { did(); act.cut() } else if (code === 'KeyV') { did(); if (alt) act.pasteStyle(); else act.paste() }
        else if (k === 'd') { did(); act.duplicate() } else if (k === 'a') { did(); act.selectAll() } else if (k === 'g') { did(); act.group() } else if (k === 'b' || k === 'k') { did(); act.splitHere(sh) } else if (k === 'e') { did(); set({ dialog: 'export' }) } else if (k === 's') { did(); saveNow().then(flush).then(() => get().save === 'saved' && toast('Everything is saved. Kerf does this by itself.')) } else if (k === 'i') { did(); document.getElementById('import')?.click() }
        return
      }
      switch (code) {
        case 'Space': did(); if (el.tagName === 'BUTTON') el.blur(); if (!e.repeat) p.toggle(); return
        case 'ArrowLeft': case 'ArrowRight': { did(); const d = (code === 'ArrowLeft' ? -1 : 1) * (sh ? 10 : 1); if (alt) act.nudge(d); else p.step(d); return }
        case 'ArrowUp': did(); act.jump(-1, sh ? 'marker' : 'edit'); return
        case 'ArrowDown': did(); act.jump(1, sh ? 'marker' : 'edit'); return
        case 'Home': did(); p.seek(0); zoom.reveal(0); return
        case 'End': { did(); const t = projectDuration(s.project); p.seek(t); zoom.reveal(t); return }
        case 'Backspace': case 'Delete': did(); if (!s.sel.length && s.range.from !== null && s.cut === null && s.gap === null) act.deleteRange(sh !== s.prefs.magnetic); else act.removeSelected(sh ? !s.prefs.magnetic : s.prefs.magnetic); return
        case 'Escape': did(); if (s.editing || s.cropping) set({ editing: null, cropping: null }); else if (s.source) act.openSource(null); else if (s.tool !== 'select') set({ tool: 'select' }); else if (s.sel.length || s.cut || s.gap !== null) select([]); else act.setRange('clear'); return
        case 'Enter': { const f = s.sel.length === 1 ? ops.find(s.project, s.sel[0]) : null; if (s.cropping) { did(); set({ cropping: null }) } else if (f?.kind === 'title' && el.tagName !== 'BUTTON') { did(); set({ editing: f.item.id }) } return }
        case 'Equal': case 'NumpadAdd': did(); zoom.set(zoom.pps * 1.35); return
        case 'Minus': case 'NumpadSubtract': did(); zoom.set(zoom.pps / 1.35); return
        case 'BracketLeft': did(); act.trimToPlayhead('start'); return
        case 'BracketRight': did(); act.trimToPlayhead('end'); return
      }
      if (e.key === '?') { did(); set({ dialog: 'keys' }); return }
      if (e.repeat || (alt && k !== 'x' && code !== 'KeyX')) return
      const one = s.sel.length === 1 ? ops.find(s.project, s.sel[0]) : null
      const L: Record<string, () => void> = sh ? {
        KeyL: () => setPref('linked', !s.prefs.linked), KeyS: () => { setPref('skimming', !s.prefs.skimming); p.peek(null) }, KeyZ: () => zoom.fit(), KeyF: () => act.freeze(), KeyD: act.detach, KeyR: () => set({ loop: !s.loop }), KeyM: () => { act.addMarker(act.now(), { label: 'Chapter', chapter: true }); set({ panel: 'markers' }) }, KeyT: () => { const id = act.addTitle(); set({ editing: id }) }, KeyC: () => set({ panel: 'captions' }),
      } : {
        KeyJ: () => p.play(p.playing && p.rate < 0 ? Math.max(-8, p.rate * 2) : -1), KeyK: () => p.pause(), KeyL: () => p.play(p.playing && p.rate > 0 ? Math.min(8, p.rate * 2) : 1),
        KeyS: () => act.splitHere(), KeyA: () => set({ tool: 'select' }), KeyB: () => set({ tool: 'blade' }), KeyT: () => set({ tool: 'trim' }),
        KeyI: () => act.setRange('from'), KeyO: () => act.setRange('to'),
        KeyX: () => { if (alt) act.setRange('clear'); else { const f = one ?? (() => { const c = s.project.clips.find((x) => p.time >= x.start && p.time < endOf(x)); return c ? { kind: 'clip' as const, item: c } : null })(); if (f) { const [a, b] = ops.spanOf(f.kind, f.item); set({ range: { from: a, to: b } }) } } },
        KeyM: () => act.addMarker(), KeyN: () => setPref('snapping', !s.prefs.snapping), KeyG: () => setPref('magnetic', !s.prefs.magnetic), KeyV: act.toggleOff, KeyF: fullscreen, KeyR: () => set({ dialog: 'record' }),
        KeyC: () => { if (one && ops.hasPicture(one.kind)) { const c = one.item as Clip; if (p.time < c.start || p.time >= endOf(c)) p.seek(c.start); set({ cropping: s.cropping ? null : c.id }) } },
        KeyQ: () => { if (src && s.source) { const l = [{ m: src, from: s.source.from, to: s.source.to }]; act.openSource(null); act.addToTimeline(l, { how: 'overlay' }) } else act.trimToPlayhead('start') },
        KeyW: () => { if (src && s.source) { const l = [{ m: src, from: s.source.from, to: s.source.to }]; act.openSource(null); act.insertAtPlayhead(l) } else act.trimToPlayhead('end') },
        KeyE: () => { if (src && s.source) act.addToTimeline([{ m: src, from: s.source.from, to: s.source.to }], { how: 'append' }) },
      }
      const f = L[code]
      if (f) { did(); f() }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
}

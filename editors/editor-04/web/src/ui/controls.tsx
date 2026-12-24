import { Check, ChevronDown, ChevronRight, Diamond, Pipette, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { clamp } from '../../../shared/time.ts'

let gestureId = 0
/** A number for every drag, so that one drag is one step in the history. */
export const newGesture = () => ++gestureId

export function Btn({ children, onClick, title, on, kind = '', disabled, small, keys, id }: { children: ReactNode; onClick?: (e: React.MouseEvent) => void; title?: string; on?: boolean; kind?: '' | 'main' | 'ghost' | 'danger' | 'icon' | 'line'; disabled?: boolean; small?: boolean; keys?: string; id?: string }) {
  return <button type="button" className={`btn ${kind} ${on ? 'on' : ''} ${small ? 'small' : ''}`} onClick={onClick} disabled={disabled} aria-label={kind === 'icon' ? title : undefined} aria-pressed={on} data-tip={title ? title + (keys ? `\t${keys}` : '') : undefined} id={id}>{children}</button>
}

export function useDrag(on: { start?: (e: React.PointerEvent) => any; move: (dx: number, dy: number, e: PointerEvent, ctx: any) => void; end?: (moved: boolean, ctx: any, e: PointerEvent | null) => void }) {
  return (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const x = e.clientX, y = e.clientY, ctx = on.start?.(e)
    if (ctx === false) return
    let moved = false
    const move = (q: PointerEvent) => { if (!moved && Math.hypot(q.clientX - x, q.clientY - y) < 2) return; moved = true; on.move(q.clientX - x, q.clientY - y, q, ctx) }
    const stop = (q: PointerEvent | null) => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); on.end?.(moved, ctx, q) }
    const up = (q: PointerEvent) => stop(q), cancel = () => stop(null)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel)
  }
}

/** A number that can be typed, or dragged sideways. */
export function NumberField({ value, onChange, min = -Infinity, max = Infinity, step = 1, digits = 0, unit = '', width, title }: { value: number; onChange: (v: number, gesture: number) => void; min?: number; max?: number; step?: number; digits?: number; unit?: string; width?: number; title?: string }) {
  const [text, setText] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  const show = Number.isFinite(value) ? String(Number(value.toFixed(digits))) : '–'
  const commit = () => { if (text !== null) { const v = Number(text.replace(',', '.').replace(/[^\d.\-+eE]/g, '')); if (text.trim() && Number.isFinite(v)) onChange(clamp(v, min, max), newGesture()); setText(null) } }
  const drag = useDrag({
    start: (e) => { if (text !== null) { return false } void e; return { v: value, g: newGesture() } },
    move: (dx, _dy, e, c) => onChange(clamp(Number((c.v + Math.round(dx / 2) * step * (e.shiftKey ? 10 : 1)).toFixed(digits + 2)), min, max), c.g),
    end: (moved) => { if (!moved) { setText(show); requestAnimationFrame(() => ref.current?.select()) } },
  })
  return (
    <span className="num" style={{ width }} title={title}>
      {text === null ? <span className="num-v" onPointerDown={drag} role="spinbutton" tabIndex={0} aria-valuenow={value} aria-label={title} onKeyDown={(e) => { if (e.key === 'Enter') { setText(show); requestAnimationFrame(() => ref.current?.select()) } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); onChange(clamp(value + (e.key === 'ArrowUp' ? step : -step), min, max), newGesture()) } }}>{show}<i>{unit}</i></span>
        : <input ref={ref} autoFocus value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { commit() } else if (e.key === 'Escape') setText(null) }} />}
    </span>
  )
}

export function Slider({ label, value, onChange, min, max, step = 1, digits = 0, unit = '', from, reset, scale = 1, extra, title, shown }: { shown?: { to: (v: number) => number; from: (n: number) => number }; label: string; value: number; onChange: (v: number, gesture: number) => void; min: number; max: number; step?: number; digits?: number; unit?: string; from?: number; reset?: number; scale?: number; extra?: ReactNode; title?: string }) {
  const track = useRef<HTMLDivElement>(null)
  const zero = from ?? (min < 0 ? 0 : min), at = (v: number) => clamp((v - min) / (max - min), 0, 1) * 100
  const pick = (x: number) => { const r = (track.current as HTMLDivElement).getBoundingClientRect(), v = min + clamp((x - r.left) / r.width, 0, 1) * (max - min), s = Math.round(v / step) * step; return Math.abs(s - zero) < (max - min) * 0.012 ? zero : Number(s.toFixed(6)) }
  const drag = useDrag({ start: (e) => { const g = newGesture(); onChange(pick(e.clientX), g); return g }, move: (_x, _y, e, g) => onChange(pick(e.clientX), g) })
  const a = Math.min(at(value), at(zero)), b = Math.max(at(value), at(zero))
  return (
    <div className="slider" title={title}>
      <span className="slider-l" onDoubleClick={() => reset !== undefined && onChange(reset, newGesture())}>{label}</span>
      <div className="slider-t" ref={track} onPointerDown={drag} onDoubleClick={() => reset !== undefined && onChange(reset, newGesture())} role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); e.stopPropagation(); onChange(clamp(Number((value + d * step * (e.shiftKey ? 10 : 1)).toFixed(6)), min, max), newGesture()) } }}>
        <i className="rail" /><i className="fill" style={{ left: `${a}%`, width: `${b - a}%` }} /><i className="knob" style={{ left: `${at(value)}%` }} />
      </div>
      {shown ? <NumberField value={shown.to(value)} onChange={(v, g) => onChange(clamp(shown.from(v), min, max), g)} min={shown.to(min)} max={shown.to(max)} step={0.05} digits={digits} unit={unit} title={label} /> : <NumberField value={value * scale} onChange={(v, g) => onChange(v / scale, g)} min={min * scale} max={max * scale} step={step * scale} digits={digits} unit={unit} title={label} />}
      {extra}
    </div>
  )
}

export function KeyBtn({ on, here, onClick }: { on: boolean; here: boolean; onClick: () => void }) {
  return <button type="button" className={`keybtn ${on ? 'on' : ''} ${here ? 'here' : ''}`} onClick={onClick} data-tip={here ? 'Remove this keyframe' : on ? 'Add a keyframe here' : 'Animate this with keyframes'} aria-label="Keyframe"><Diamond size={11} fill={here ? 'currentColor' : 'none'} /></button>
}

export function Seg<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { v: T; label: ReactNode; title?: string }[]; label?: string }) {
  return <div className="row">{label && <span className="row-l">{label}</span>}<div className="seg" role="radiogroup" aria-label={label}>{items.map((i) => <button type="button" key={i.v} role="radio" aria-checked={i.v === value} className={i.v === value ? 'on' : ''} data-tip={i.title} aria-label={i.title} onClick={() => onChange(i.v)}>{i.label}</button>)}</div></div>
}
export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return <button type="button" className="toggle" role="switch" aria-checked={value} onClick={() => onChange(!value)} title={hint}><span>{label}</span><i className={value ? 'on' : ''} /></button>
}

const SWATCHES = ['#ffffff', '#000000', '#ff5a36', '#ffb020', '#ffe14d', '#38b26b', '#1fb8c4', '#3d7bff', '#8a5cf6', '#ff4fa0', '#7a7a7a', '#f4e6d0']
export function ColorField({ label, value, onChange, none, extra }: { label?: string; value: string | undefined; onChange: (v: string | undefined, gesture: number) => void; none?: string; extra?: ReactNode }) {
  const [at, setAt] = useState<DOMRect | null>(null)
  const g = useRef(0)
  return (
    <div className="row">
      {label && <span className="row-l">{label}</span>}
      <button type="button" className="color" onClick={(e) => { g.current = newGesture(); setAt(e.currentTarget.getBoundingClientRect()) }} aria-label={label ?? 'Colour'}>
        <i className={value ? '' : 'none'} style={{ background: value }} /><span>{value ? value.toUpperCase() : none ?? 'None'}</span>
      </button>
      {extra}
      {at && <Pop at={at} close={() => setAt(null)} className="colorpop"><Picker value={value ?? '#ffffff'} onChange={(v) => onChange(v, g.current)} />{none && <Btn small kind="line" onClick={() => { onChange(undefined, newGesture()); setAt(null) }}>{none}</Btn>}</Pop>}
    </div>
  )
}
const toHsv = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b)
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h / 6, mx ? d / mx : 0, mx]
}
const toHex = (h: number, s: number, v: number) => { const f = (n: number) => { const k = (n + h * 6) % 6; return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0') }; return `#${f(5)}${f(3)}${f(1)}` }
export function Picker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [hsv, setHsv] = useState(() => toHsv(value)), last = useRef(value)
  useEffect(() => { if (value !== last.current) { last.current = value; setHsv(toHsv(value)) } }, [value])
  const send = (h: number, s: number, v: number) => { setHsv([h, s, v]); last.current = toHex(h, s, v); onChange(last.current) }
  const at = (e: { clientX: number; clientY: number }, r: DOMRect) => [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]
  const field = useDrag({ start: (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(), [x, y] = at(e, r); send(hsv[0], x, 1 - y); return { r, h: hsv[0] } }, move: (_a, _b, e, c) => { const [x, y] = at(e, c.r); send(c.h, x, 1 - y) } })
  const hue = useDrag({ start: (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); send(Math.min(0.999, at(e, r)[0]), hsv[1], hsv[2]); return { r, s: hsv[1], v: hsv[2] } }, move: (_a, _b, e, c) => send(Math.min(0.999, at(e, c.r)[0]), c.s, c.v) })
  const eye = async () => { try { const r = await new (window as any).EyeDropper().open(); last.current = ''; onChange(r.sRGBHex) } catch { /* closed */ } }
  const [text, setText] = useState<string | null>(null)
  return (
    <div className="picker">
      <div className="picker-f" style={{ background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,${toHex(hsv[0], 1, 1)})` }} onPointerDown={field}><i style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%`, background: toHex(...hsv) }} /></div>
      <div className="picker-h" onPointerDown={hue}><i style={{ left: `${hsv[0] * 100}%` }} /></div>
      <div className="picker-r">
        <input aria-label="Hex colour" value={text ?? toHex(...hsv).toUpperCase()} onFocus={(e) => e.target.select()} onChange={(e) => { setText(e.target.value); const m = /^#?([0-9a-f]{6})$/i.exec(e.target.value.trim()); if (m) { last.current = ''; onChange(`#${m[1].toLowerCase()}`) } }} onBlur={() => setText(null)} onKeyDown={(e) => e.stopPropagation()} />
        {'EyeDropper' in window && <Btn kind="icon" small title="Pick from the screen" onClick={eye}><Pipette size={14} /></Btn>}
      </div>
      <div className="swatches">{SWATCHES.map((c) => <button type="button" key={c} style={{ background: c }} aria-label={c} onClick={() => { last.current = ''; onChange(c) }} />)}</div>
    </div>
  )
}

/** A small window next to a button. */
export function Pop({ at, close, children, className = '' }: { at: DOMRect | { left: number; top: number; right: number; bottom: number }; close: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: at.left, top: at.bottom + 6, ok: false })
  useLayoutEffect(() => {
    const el = ref.current as HTMLDivElement, place = () => {
      const w = el.offsetWidth, h = el.offsetHeight, W = innerWidth, H = innerHeight
      setPos({ left: clamp(at.left, 8, W - w - 8), top: at.bottom + 6 + h <= H - 8 ? at.bottom + 6 : at.top - 6 - h >= 8 ? at.top - 6 - h : Math.max(8, H - h - 8), ok: true })
    }
    place()
    const ro = new ResizeObserver(place); ro.observe(el)
    return () => ro.disconnect()
  }, [at])
  useEffect(() => {
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    const t = setTimeout(() => window.addEventListener('pointerdown', down, true)); window.addEventListener('keydown', key, true)
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true) }
  }, [close])
  return createPortal(<div ref={ref} className={`pop ${className}`} style={{ left: pos.left, top: pos.top, visibility: pos.ok ? 'visible' : 'hidden' }}>{children}</div>, document.body)
}

export type MenuItem = { label: string; run?: () => void; keys?: string; off?: boolean; danger?: boolean; checked?: boolean; sub?: MenuItem[] } | '-' | null | false | undefined
export function MenuList({ items, close }: { items: MenuItem[]; close: () => void }) {
  const [open, setOpen] = useState<{ i: number; at: DOMRect } | null>(null)
  const list = items.filter((x): x is Exclude<MenuItem, null | false | undefined> => !!x)
  return (
    <div className="menu" role="menu">
      {list.map((m, i) => m === '-' ? <hr key={i} /> : (
        <button type="button" role="menuitem" key={i} disabled={m.off} className={`${m.danger ? 'danger' : ''} ${open?.i === i ? 'open' : ''}`} onPointerEnter={(e) => setOpen(m.sub ? { i, at: e.currentTarget.getBoundingClientRect() } : null)} onClick={(e) => { if (m.sub) { setOpen({ i, at: e.currentTarget.getBoundingClientRect() }); return } close(); m.run?.() }}>
          <i className="mark">{m.checked && <Check size={13} />}</i><span>{m.label}</span>{m.keys && <kbd>{m.keys}</kbd>}{m.sub && <ChevronRight size={13} />}
        </button>
      ))}
      {open && (() => { const m = list[open.i]; if (m === '-' || !m.sub) return null; const right = open.at.right + 210 > innerWidth; return <div className="pop sub" style={{ left: right ? open.at.left - 208 : open.at.right - 2, top: Math.min(open.at.top - 5, innerHeight - m.sub.length * 29 - 16) }}><MenuList items={m.sub} close={close} /></div> })()}
    </div>
  )
}
/** Opens a menu at the mouse. There is only ever one. */
let openMenu: ((m: { x: number; y: number; items: MenuItem[] } | null) => void) | null = null
export const showMenu = (e: { clientX: number; clientY: number; preventDefault?: () => void; stopPropagation?: () => void }, items: MenuItem[]) => { e.preventDefault?.(); e.stopPropagation?.(); openMenu?.({ x: e.clientX, y: e.clientY, items }) }
export function MenuHost() {
  const [m, setM] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  useEffect(() => { openMenu = setM; return () => { openMenu = null } }, [])
  const close = useCallback(() => setM(null), [])
  const at = useRef({ left: 0, top: 0, right: 0, bottom: 0 })
  if (!m) return null
  if (at.current.left !== m.x || at.current.top !== m.y) at.current = { left: m.x, top: m.y, right: m.x, bottom: m.y - 4 }
  return <Pop key={`${m.x},${m.y}`} at={at.current} close={close} className="menupop"><MenuList items={m.items} close={close} /></Pop>
}
export function Drop({ children, items, title, kind = 'icon' }: { children: ReactNode; items: () => MenuItem[]; title?: string; kind?: 'icon' | 'line' | '' | 'ghost' }) {
  return <Btn kind={kind} title={title} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); showMenu({ clientX: r.left, clientY: r.bottom + 2 }, items()) }}>{children}</Btn>
}
export function Select<T extends string | number>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { v: T; label: string }[]; label?: string }) {
  return <div className="row">{label && <span className="row-l">{label}</span>}<span className="select"><select aria-label={label} value={value} onChange={(e) => { const i = items[e.target.selectedIndex]; onChange(i.v); e.target.blur() }}>{items.map((i) => <option key={i.v} value={i.v}>{i.label}</option>)}</select><ChevronDown size={13} /></span></div>
}

const folded = new Set<string>()
export function Section({ title, children, reset, id = title, start = true, extra }: { title: string; children: ReactNode; reset?: (() => void) | false; id?: string; start?: boolean; extra?: ReactNode }) {
  const key = (start ? '' : '+') + id
  const [open, setOpen] = useState(start ? !folded.has(key) : folded.has(key))
  return (
    <section className={`sect ${open ? 'open' : ''}`}>
      <header><button type="button" onClick={() => { const n = !open; if (n === start) folded.delete(key); else folded.add(key); setOpen(n) }} aria-expanded={open}><ChevronRight size={13} /><h3>{title}</h3></button>{extra}{reset && <Btn kind="icon" small title="Reset" onClick={reset}><RotateCcw size={12} /></Btn>}</header>
      {open && <div className="sect-b">{children}</div>}
    </section>
  )
}

/** Help texts next to the mouse, for everything with data-tip. */
export function Tips() {
  const [t, setT] = useState<{ x: number; y: number; text: string; keys?: string } | null>(null)
  useEffect(() => {
    let timer = 0, el: Element | null = null
    const over = (e: PointerEvent) => {
      const n = (e.target as Element).closest?.('[data-tip]') ?? null
      if (n === el) return
      el = n; clearTimeout(timer); setT(null)
      if (n && e.pointerType === 'mouse') timer = window.setTimeout(() => { if (!n.isConnected) return; const r = n.getBoundingClientRect(), [text, keys] = (n.getAttribute('data-tip') as string).split('\t'); setT({ x: clamp(r.left + r.width / 2, 70, innerWidth - 70), y: r.bottom + 34 > innerHeight ? r.top - 30 : r.bottom + 7, text, keys }) }, 420)
    }
    const hide = () => { clearTimeout(timer); setT(null) }
    window.addEventListener('pointerover', over); window.addEventListener('pointerdown', hide, true); window.addEventListener('wheel', hide, { passive: true })
    return () => { window.removeEventListener('pointerover', over); window.removeEventListener('pointerdown', hide, true); window.removeEventListener('wheel', hide) }
  }, [])
  return t && <div className="tip" style={{ left: t.x, top: t.y }}>{t.text}{t.keys && <kbd>{t.keys}</kbd>}</div>
}

export function Modal({ title, close, children, wide, foot }: { title: string; close: () => void; children: ReactNode; wide?: boolean; foot?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { const old = document.activeElement as HTMLElement | null; ref.current?.focus(); return () => old?.focus?.() }, [])
  return createPortal(
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }}>
        <header><h2>{title}</h2><Btn kind="icon" title="Close" onClick={close}>✕</Btn></header>
        <div className="modal-b">{children}</div>
        {foot && <footer>{foot}</footer>}
      </div>
    </div>, document.body)
}

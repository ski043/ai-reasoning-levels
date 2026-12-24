import { Check, ChevronDown, ChevronRight, Info, RotateCcw, X, type LucideIcon } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
} from 'react'
import { clamp, parseTime, round, timecode } from '../shared/model'
import { closeDialog, set, state, useEditor, type Context } from './store'

export function IconButton({
  icon: Icon,
  tip,
  size = 17,
  active = false,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon
  tip: string
  size?: number
  active?: boolean
}) {
  return (
    <button
      aria-label={tip.split('|')[0]}
      data-tip={tip}
      className={'icon-btn ' + (active ? 'active ' : '') + className}
      {...props}
    >
      <Icon size={size} />
    </button>
  )
}
export function Select({ children, className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className={'select-wrap ' + className}>
      <select {...props}>{children}</select>
      <ChevronDown size={13} />
    </div>
  )
}
export function Range({
  value,
  min = 0,
  max = 1,
  step = 0.01,
  onChange,
  label,
  disabled,
  className = '',
}: {
  value: number
  min?: number
  max?: number
  step?: number
  label: string
  onChange: (n: number) => void
  disabled?: boolean
  className?: string
}) {
  return (
    <input
      className={'range ' + className}
      type="range"
      aria-label={label}
      disabled={disabled}
      value={value}
      min={min}
      max={max}
      step={step}
      style={{ '--range': clamp((value - min) / (max - min)) * 100 + '%' } as CSSProperties}
      onChange={e => onChange(e.currentTarget.valueAsNumber)}
    />
  )
}
export function NumberField({
  value,
  min = -1e6,
  max = 1e6,
  digits = 1,
  step = 1,
  onChange,
  prefix,
  suffix,
  label,
  disabled,
  className = '',
}: {
  value: number
  min?: number
  max?: number
  digits?: number
  step?: number
  onChange: (value: number) => void
  prefix?: ReactNode
  suffix?: string
  label: string
  disabled?: boolean
  className?: string
}) {
  const [temp, setTemp] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  const display = String(round(value, digits))
  const commit = (s: string) => {
    const n = Number(s.trim().replace(',', '.'))
    if (s.trim() && Number.isFinite(n) && round(value, digits) !== n) onChange(clamp(n, min, max))
    setTemp(null)
  }
  return (
    <div
      className={'number-field ' + className + (disabled ? ' disabled' : '')}
      onClick={() => {
        ref.current?.focus()
        ref.current?.select()
      }}
    >
      {prefix && <span>{prefix}</span>}
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={temp ?? display}
        onChange={e => setTemp(e.target.value)}
        onFocus={e => e.target.select()}
        onBlur={e => commit(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            e.currentTarget.value = display
            e.currentTarget.blur()
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const n = clamp(
              (Number(temp) || value) + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1),
              min,
              max,
            )
            setTemp(String(round(n, digits)))
            onChange(n)
          }
        }}
      />
      {suffix && <span>{suffix}</span>}
    </div>
  )
}
export function TimeInput({
  value,
  fps,
  label,
  onChange,
  short = false,
  disabled,
}: {
  value: number
  fps: number
  label: string
  onChange: (n: number) => void
  short?: boolean
  disabled?: boolean
}) {
  const [temp, setTemp] = useState<string | null>(null)
  return (
    <input
      type="text"
      className="time-input"
      disabled={disabled}
      aria-label={label}
      data-tip={label}
      value={temp ?? timecode(value, fps, short)}
      onFocus={e => {
        setTemp(e.target.value)
        e.target.select()
      }}
      onChange={e => setTemp(e.target.value)}
      onBlur={e => {
        const time = e.target.value
        const n = parseTime(short && time.split(':').length === 3 ? '00:' + time : time, fps)
        if (temp !== null && temp !== timecode(value, fps, short) && Number.isFinite(n))
          onChange(Math.max(0, n))
        setTemp(null)
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = timecode(value, fps, short)
          e.currentTarget.blur()
        }
      }}
    />
  )
}
export function TextField({
  value,
  onChange,
  className = '',
  label,
  placeholder,
  max = 180,
}: {
  value: string
  onChange: (s: string) => void
  label: string
  className?: string
  placeholder?: string
  max?: number
}) {
  const [temp, setTemp] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      className={className}
      placeholder={placeholder}
      value={temp ?? value}
      maxLength={max}
      onFocus={e => e.target.select()}
      onChange={e => setTemp(e.target.value)}
      onBlur={e => {
        const s = e.target.value.trim()
        if (s && s !== value) onChange(s)
        setTemp(null)
      }}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = value
          e.currentTarget.blur()
        }
      }}
    />
  )
}
export function ColorField({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (v: string) => void
  label: string
}) {
  return (
    <label className="color-field" data-tip={label}>
      <span style={{ backgroundColor: value }} />
      <input type="color" aria-label={label} value={value} onChange={e => onChange(e.target.value)} />
      {value.toUpperCase()}
    </label>
  )
}
export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      className={'toggle' + (value ? ' on' : '')}
      role="switch"
      aria-checked={value}
      aria-label={label}
      data-tip={label}
      onClick={() => onChange(!value)}
    >
      <span />
    </button>
  )
}
export function Section({
  title,
  children,
  actions,
  reset,
  collapsed = false,
}: {
  title: string
  children: ReactNode
  actions?: ReactNode
  reset?: () => void
  collapsed?: boolean
}) {
  const [open, setOpen] = useState(!collapsed)
  return (
    <section className={'section' + (open ? ' open' : '')}>
      <div className="section-header">
        <button className="section-title" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {title}
        </button>
        {actions}
        {reset && (
          <IconButton icon={RotateCcw} tip={'Reset ' + title.toLowerCase()} size={14} onClick={reset} />
        )}
      </div>
      {open && <div className="section-content">{children}</div>}
    </section>
  )
}
export function Field({
  label,
  children,
  className = '',
}: {
  label: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={'field ' + className}>
      <span className="field-label">{label}</span>
      <div className="field-control">{children}</div>
    </div>
  )
}
type SliderProps = {
  value: number
  label: string
  onChange: (n: number) => void
  min?: number
  max?: number
  step?: number
  scale?: number
  suffix?: string
  digits?: number
  reset?: number
}
export function Slider({
  value,
  label,
  onChange,
  min = 0,
  max = 1,
  step = 0.01,
  scale = 100,
  suffix = '%',
  digits = 0,
  reset,
}: SliderProps) {
  return (
    <Field
      label={
        <span
          onDoubleClick={() => {
            if (reset != null) onChange(reset)
          }}
        >
          {label}
        </span>
      }
      className="slider-field"
    >
      <Range {...{ value, min, max, step, label, onChange }} />
      <NumberField
        className={suffix.length > 1 ? 'wide-value' : ''}
        label={label + ' value'}
        value={value * scale}
        min={min * scale}
        max={max * scale}
        step={step * scale}
        digits={digits}
        suffix={suffix}
        onChange={n => onChange(n / scale)}
      />
    </Field>
  )
}

export function openMenu(
  e: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void },
  items: Context['items'],
) {
  e.preventDefault()
  e.stopPropagation()
  set({ context: { x: e.clientX, y: e.clientY, items } })
}
export function menuFor(el: HTMLElement, items: Context['items'], right = false) {
  const rect = el.getBoundingClientRect()
  set({ context: { x: right ? rect.right - 208 : rect.left, y: rect.bottom + 6, items } })
}
export function ContextMenu() {
  const menu = useEditor(s => s.context)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!menu || !el) return
    el.style.top = clamp(menu.y, 6, window.innerHeight - el.offsetHeight - 6) + 'px'
    el.style.left = clamp(menu.x, 6, window.innerWidth - el.offsetWidth - 6) + 'px'
    const hide = (e: Event) => {
      if (!el.contains(e.target as Node)) set({ context: undefined })
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        set({ context: undefined })
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const rows = Array.from(el.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
        rows[
          (rows.indexOf(document.activeElement as HTMLButtonElement) +
            (e.key === 'ArrowDown' ? 1 : -1) +
            rows.length) %
            rows.length
        ]?.focus()
      }
    }
    window.addEventListener('pointerdown', hide, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('wheel', hide, true)
    return () => {
      window.removeEventListener('pointerdown', hide, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', hide, true)
    }
  }, [menu])
  if (!menu) return null
  return (
    <div className="context-menu" ref={ref} role="menu" onContextMenu={e => e.preventDefault()}>
      {menu.items.map((v, j) =>
        v ? (
          <button
            key={j}
            role="menuitem"
            disabled={v.disabled}
            className={v.danger ? 'danger' : ''}
            onClick={() => {
              set({ context: undefined })
              v.run()
            }}
          >
            {v.icon ? <v.icon size={15} /> : <span style={{ width: 15 }} />}
            <span>{v.label}</span>
            {v.hint && <kbd>{v.hint}</kbd>}
          </button>
        ) : (
          <hr key={j} />
        ),
      )}
    </div>
  )
}
export function Modal({
  title,
  children,
  footer,
  width = 460,
  subtitle,
  onClose = closeDialog,
  className = '',
}: {
  title: string
  children: ReactNode
  footer?: ReactNode
  width?: number
  subtitle?: string
  onClose?: () => void
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement
    if (!ref.current?.contains(before)) ref.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !state().context) {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'Tab') {
        const buttons = Array.from(
          ref.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select,textarea,[tabindex="0"]',
          ) ?? [],
        )
        if (e.shiftKey && document.activeElement === buttons[0]) {
          buttons.at(-1)?.focus()
          e.preventDefault()
        } else if (!e.shiftKey && document.activeElement === buttons.at(-1)) {
          buttons[0]?.focus()
          e.preventDefault()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
  }, [onClose])
  return (
    <div
      className="backdrop"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={'modal ' + className}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width }}
        ref={ref}
        tabIndex={-1}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton icon={X} tip="Close|Esc" onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}
export function Flash() {
  const toast = useEditor(s => s.toast)
  return toast ? (
    <div className={'toast' + (toast.error ? ' error' : '')} key={toast.key} role="status">
      {toast.error ? <Info size={16} /> : <Check size={16} />}
      <span>{toast.message}</span>
      <IconButton tip="Dismiss" icon={X} size={15} onClick={() => set({ toast: undefined })} />
    </div>
  ) : null
}
export function Tooltips() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current!
    let timer = 0,
      active: HTMLElement | undefined
    const hide = () => {
      clearTimeout(timer)
      active = undefined
      el.hidden = true
    }
    const handle = (e: PointerEvent) => {
      const node = (e.target as HTMLElement)?.closest<HTMLElement>('[data-tip]')
      if (!node || !node.dataset.tip || e.buttons) {
        hide()
        return
      }
      if (node === active) return
      hide()
      active = node
      timer = window.setTimeout(() => {
        if (!node.isConnected) return
        const [tip, shortcut] = node.dataset.tip!.split('|')
        el.replaceChildren(document.createTextNode(tip))
        if (shortcut) {
          const k = document.createElement('kbd')
          k.textContent = shortcut
          el.append(k)
        }
        el.hidden = false
        const b = node.getBoundingClientRect()
        el.style.left =
          clamp(b.left + b.width / 2 - el.offsetWidth / 2, 5, innerWidth - el.offsetWidth - 5) + 'px'
        el.style.top =
          (b.bottom + el.offsetHeight + 12 >= innerHeight ? b.top - el.offsetHeight - 7 : b.bottom + 7) +
          'px'
      }, 450)
    }
    document.addEventListener('pointerover', handle)
    document.addEventListener('pointerdown', hide)
    document.addEventListener('wheel', hide)
    document.addEventListener('keydown', hide)
    document.addEventListener('pointerleave', hide)
    return () => {
      hide()
      document.removeEventListener('pointerover', handle)
      document.removeEventListener('pointerdown', hide)
      document.removeEventListener('wheel', hide)
      document.removeEventListener('keydown', hide)
      document.removeEventListener('pointerleave', hide)
    }
  }, [])
  return <div className="tooltip" hidden ref={ref} />
}

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () =>
      setSize(v =>
        v.w === el.clientWidth && v.h === el.clientHeight ? v : { w: el.clientWidth, h: el.clientHeight },
      )
    const ob = new ResizeObserver(update)
    ob.observe(el)
    update()
    return () => ob.disconnect()
  }, [ref])
  return size
}

export function pointerDrag(
  move: (e: PointerEvent) => void,
  end?: (cancelled: boolean, e?: PointerEvent) => void,
  cursor = 'grabbing',
) {
  const old = document.body.style.cursor
  document.body.style.cursor = cursor
  document.body.classList.add('dragging')
  const cleanup = (cancelled: boolean, e?: PointerEvent) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', cancel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('keydown', key)
    document.body.style.cursor = old
    document.body.classList.remove('dragging')
    end?.(cancelled, e)
  }
  const up = (e: PointerEvent) => cleanup(false, e)
  const cancel = () => cleanup(true)
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancel()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', cancel)
  window.addEventListener('blur', cancel)
  window.addEventListener('keydown', key)
}

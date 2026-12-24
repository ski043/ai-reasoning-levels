import { useState, useEffect } from 'react'
import { X, RotateCcw } from 'lucide-react'
import { S, emit } from './store'
import { clamp } from '../shared/model'
export function Button({
  icon: Icon,
  label,
  children,
  active = false,
  size = 17,
  className = '',
  ...props
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'button ' + className + (active ? ' active' : '')}
      {...props}
    >
      {Icon && <Icon size={size} />}
      {children}
    </button>
  )
}
export function Dialog({ title, children, width = 430 }) {
  return (
    <div
      className="shade"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) emit({ modal: '' })
      }}
    >
      <section className="dialog" role="dialog" aria-label={title} style={{ width }}>
        <header>
          <h2>{title}</h2>
          <Button icon={X} label="Close" onClick={() => emit({ modal: '' })} />
        </header>
        {children}
      </section>
    </div>
  )
}
export function Field({
  label,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  suffix = '',
  prefix = '',
  digits = 2,
  disabled = false,
}) {
  const [draft, set] = useState(null)
  function save(v) {
    if (v !== '' && Number.isFinite(+v)) onChange(clamp(+v, min, max))
    set(null)
  }
  return (
    <label className={'field' + (disabled ? ' disabled' : '')}>
      {prefix && <span>{prefix}</span>}
      <input
        aria-label={label}
        disabled={disabled}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft ?? Number(value.toFixed(digits))}
        onChange={(e) => set(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => draft !== null && save(draft)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
          if (e.key === 'Escape') set(null)
        }}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}
export function Range({ value, min = 0, max = 100, step = 1, label, onChange, ...rest }) {
  return (
    <input
      type="range"
      aria-label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      style={{ '--level': clamp(((value - min) / (max - min)) * 100, 0, 100) + '%' }}
      onChange={(e) => onChange(+e.target.value)}
      {...rest}
    />
  )
}
export function Slider({ label, ...props }) {
  return (
    <div className="row slider">
      <span>{label}</span>
      <Range
        label={label}
        {...{
          value: props.value,
          min: props.min,
          max: props.max,
          step: props.step,
          onChange: props.onChange,
        }}
      />
      <Field label={label + ' value'} {...props} />
    </div>
  )
}
export function Section({ title, reset, children }) {
  const [open, toggle] = useState(true)
  return (
    <section className="section">
      <header>
        <button onClick={() => toggle(!open)}>
          <span className={'triangle ' + (open ? 'expanded' : '')} /> {title}
        </button>
        {reset && <Button icon={RotateCcw} label={'Reset ' + title} size={14} onClick={reset} />}
      </header>
      {open && children}
    </section>
  )
}
export function useSize(ref) {
  const [s, set] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const ro = new ResizeObserver(([el]) =>
      set({ width: el.contentRect.width, height: el.contentRect.height }),
    )
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return s
}
export function drag(e, onMove, onEnd = () => {}) {
  e.preventDefault()
  const move = (ev) => onMove(ev.clientX - e.clientX, ev.clientY - e.clientY, ev)
  const end = (ev) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', end)
    window.removeEventListener('pointercancel', end)
    onEnd(ev)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', end)
  window.addEventListener('pointercancel', end)
}
export function ratio(p = S.p) {
  const gcd = (a, b) => (b ? gcd(b, a % b) : a),
    d = gcd(p.width, p.height)
  return p.width / d + ':' + p.height / d
}

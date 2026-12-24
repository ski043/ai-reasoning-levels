import React, { useState } from 'react'
import { X, ChevronDown, RotateCcw } from 'lucide-react'
import { modal } from './store'
export function Btn({ icon: Icon, label, children, active, className = '', size = 17, ...props }) {
  return (
    <button
      title={label}
      aria-label={label}
      className={'btn ' + (active ? 'active ' : '') + className}
      {...props}
    >
      {Icon && <Icon size={size} />} {children}
    </button>
  )
}
export function Dialog({ name, children, wide = false }) {
  return (
    <div
      className="backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) modal(null)
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={name}
        className={'dialog ' + (wide ? 'wide' : '')}
      >
        <div className="dialogTitle">
          <h2>{name}</h2>
          <Btn label="Close" icon={X} onClick={() => modal(null)} />
        </div>
        {children}
      </div>
    </div>
  )
}
export function Section({ name, reset, children, start = true }) {
  const [open, toggle] = useState(start)
  return (
    <div className="section">
      <div className="sectionTitle">
        <button className="fold" onClick={() => toggle(!open)}>
          <ChevronDown size={15} style={{ transform: open ? '' : 'rotate(-90deg)' }} />
          {name}
        </button>
        {reset && (
          <Btn icon={RotateCcw} size={14} label={'Reset ' + name.toLowerCase()} onClick={reset} />
        )}
      </div>
      {open && <div className="sectionBody">{children}</div>}
    </div>
  )
}
export function Range({ value, min = 0, max = 100, step = 1, onChange, label, ...props }) {
  return (
    <input
      type="range"
      aria-label={label}
      value={value}
      min={min}
      max={max}
      step={step}
      style={{ '--fill': (100 * (value - min)) / (max - min || 1) + '%' }}
      onChange={(e) => onChange(+e.target.value)}
      {...props}
    />
  )
}
export function Options({ value, onChange, children, label }) {
  return (
    <label className="options">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <ChevronDown size={13} />
    </label>
  )
}
export function listenDrag(e, move, end) {
  e.preventDefault()
  const up = (ev) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    end?.(ev)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

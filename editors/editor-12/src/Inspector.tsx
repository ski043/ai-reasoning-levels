import { useRef, useState, type ReactNode } from 'react'
import {
  AudioLines,
  Bold,
  ChevronDown,
  ChevronRight,
  FlipHorizontal2,
  Focus,
  Italic,
  Layers2,
  Maximize2,
  RotateCcw,
  SlidersHorizontal,
  Volume2,
  VolumeX
} from 'lucide-react'
import {
  byId,
  clamp,
  clockTime,
  duration,
  isTitle,
  patchItem,
  projectDuration,
  trackOf,
  uid,
  type Clip,
  type Item,
  type Media,
  type Project,
  type Title
} from './model'
import { fonts } from '../server/title.mjs'
type Setter = (patch: Partial<Item>, group?: string) => void
function Section({
  title,
  icon,
  children,
  reset,
  closed = false
}: {
  title: string
  icon?: ReactNode
  children: ReactNode
  reset?: () => void
  closed?: boolean
}) {
  const [open, toggle] = useState(!closed)
  return (
    <div className="section">
      <div className="section-head">
        <button className="section-title" aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          {icon}
          {title}
        </button>
        {reset && (
          <button title={'Reset ' + title.toLowerCase()} onClick={reset}>
            <RotateCcw size={14} />
          </button>
        )}
      </div>
      {open && <div className="section-body">{children}</div>}
    </div>
  )
}
type NumericProps = {
  value: number
  label: string
  onChange: (n: number, group?: string) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  prefix?: string
}
export function Numeric({
  value,
  label,
  onChange,
  min = 0,
  max = 1e6,
  step = 1,
  unit,
  prefix
}: NumericProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const precision = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3
  const show = +value.toFixed(precision)
  function commit() {
    if (draft !== null && draft.trim() && Number.isFinite(+draft) && +draft !== show)
      onChange(clamp(+draft, min, max))
    setDraft(null)
  }
  function scrub(e: React.PointerEvent) {
    if (draft !== null || e.button !== 0) return
    const key = uid(),
      el = e.currentTarget.querySelector('input')!
    let moved = false
    e.preventDefault()
    const move = (m: PointerEvent) => {
      if (!moved && Math.abs(m.clientX - e.clientX) < 3) return
      moved = true
      onChange(
        clamp(+(value + (m.clientX - e.clientX) * step * (m.shiftKey ? 10 : 1)).toFixed(precision), min, max),
        key
      )
    }
    window.addEventListener('pointermove', move)
    window.addEventListener(
      'pointerup',
      () => {
        window.removeEventListener('pointermove', move)
        if (!moved) {
          el.focus()
          el.select()
        }
      },
      { once: true }
    )
  }
  return (
    <label className="num" onPointerDown={scrub} title={label + ' · Drag to adjust'}>
      {prefix && <span>{prefix}</span>}
      <input
        aria-label={label}
        value={draft ?? show}
        inputMode="decimal"
        onFocus={() => setDraft(String(show))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setDraft(null)
            e.preventDefault()
            requestAnimationFrame(() => {
              ;(e.target as HTMLInputElement).blur()
            })
          }
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const v = clamp(
              (Number(draft) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1),
              min,
              max
            )
            setDraft(String(+v.toFixed(precision)))
            onChange(v)
          }
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  )
}
function Range(props: NumericProps) {
  const { min = 0, max = 100, label, value, step = 1, onChange } = props
  const key = useRef('')
  return (
    <div className="param">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label + ' slider'}
        min={min}
        max={max}
        step={step}
        value={value}
        onPointerDown={() => (key.current = uid())}
        style={{
          background:
            'linear-gradient(to right,var(--accent) ' + (100 * (value - min)) / (max - min) + '%, #3b3c46 0)'
        }}
        onChange={(e) => onChange(+e.target.value, key.current)}
        onPointerUp={() => (key.current = '')}
      />
      <Numeric {...props} max={max} />
    </div>
  )
}
function Fades({ item, set }: { item: Item; set: Setter }) {
  return (
    <Section title="Fades" reset={() => set({ fadeIn: 0, fadeOut: 0 })}>
      <Range
        label="Fade in"
        value={item.fadeIn ?? 0}
        step={0.01}
        max={duration(item)}
        unit="s"
        onChange={(v, g) => set({ fadeIn: v }, g)}
      />
      <Range
        label="Fade out"
        value={item.fadeOut ?? 0}
        step={0.01}
        max={duration(item)}
        unit="s"
        onChange={(v, g) => set({ fadeOut: v }, g)}
      />
    </Section>
  )
}
function Position({ item, set }: { item: Item; set: Setter }) {
  return (
    <div className="param">
      <span>Position</span>
      <div className="pair">
        {(['x', 'y'] as const).map((k) => (
          <Numeric
            key={k}
            label={'Position ' + k}
            value={(item[k] ?? 0.5) * 100}
            min={0}
            max={100}
            step={0.1}
            prefix={k.toUpperCase()}
            onChange={(v, g) => set({ [k]: v / 100 }, g)}
          />
        ))}
      </div>
    </div>
  )
}
function TextEditor({ title: i, set }: { title: Title; set: Setter }) {
  const group = useRef(uid())
  const toggleColor = (v: string) => set({ color: v }, group.current)
  return (
    <>
      <Section
        title="Text"
        reset={() =>
          set({
            font: 'Inter',
            size: 0.1,
            color: '#ffffff',
            bold: true,
            italic: false,
            background: undefined,
            shadow: false
          })
        }
      >
        <textarea
          aria-label="Title text"
          value={i.text}
          rows={2}
          onFocus={() => (group.current = uid())}
          onChange={(e) => set({ text: e.target.value }, group.current)}
        />
        <div className="row text-style">
          <select aria-label="Font" value={i.font ?? 'Inter'} onChange={(e) => set({ font: e.target.value })}>
            {fonts.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <button
            title="Bold"
            className={i.bold !== false ? 'active' : ''}
            onClick={() => set({ bold: i.bold === false })}
          >
            <Bold />
          </button>
          <button
            title="Italic"
            className={i.italic ? 'active' : ''}
            onClick={() => set({ italic: !i.italic })}
          >
            <Italic />
          </button>
        </div>
        <Range
          label="Size"
          unit="%"
          value={i.size * 100}
          min={1}
          max={100}
          step={0.1}
          onChange={(v, g) => set({ size: v / 100 }, g)}
        />
        <div className="param">
          <span>Color</span>
          <div className="pair">
            <label className="color-btn">
              <input
                type="color"
                value={i.color.slice(0, 7)}
                onPointerDown={() => (group.current = uid())}
                onChange={(e) => toggleColor(e.target.value)}
              />
              {i.color.slice(0, 7).toUpperCase()}
            </label>
            <button className={i.shadow ? 'chip active' : 'chip'} onClick={() => set({ shadow: !i.shadow })}>
              Shadow
            </button>
          </div>
        </div>
        <div className="param">
          <span>Box</span>
          <div className="pair">
            <button
              className={'switch ' + (i.background ? 'on' : '')}
              aria-label="Title background"
              onClick={() => set({ background: i.background ? undefined : '#171821' })}
            />
            {i.background && (
              <label className="color-btn">
                <input
                  aria-label="Background color"
                  type="color"
                  value={i.background.slice(0, 7)}
                  onPointerDown={() => (group.current = uid())}
                  onChange={(e) => set({ background: e.target.value }, group.current)}
                />
                {i.background.slice(0, 7).toUpperCase()}
              </label>
            )}
          </div>
        </div>
        <Position item={i} set={set} />
      </Section>
      <Fades item={i} set={set} />
      <Section title="Timing">
        <div className="param">
          <span>Duration</span>
          <Numeric
            label="Title duration"
            value={duration(i)}
            min={0.04}
            step={0.01}
            unit="s"
            onChange={(v, g) => set({ end: i.start + v }, g)}
          />
        </div>
      </Section>
    </>
  )
}
function Transform({ clip: c, set, p, m }: { clip: Clip; set: Setter; p: Project; m: Media }) {
  const fill = clamp(
    Math.max(p.width / m.width!, p.height / m.height!) / Math.min(p.width / m.width!, p.height / m.height!),
    0.1,
    5
  )
  return (
    <>
      <Section title="Transform" reset={() => set({ x: 0.5, y: 0.5, scale: 1, rotation: 0, flipX: false })}>
        <Range
          label="Scale"
          value={(c.scale ?? 1) * 100}
          min={10}
          max={500}
          unit="%"
          onChange={(v, g) => set({ scale: v / 100 }, g)}
        />
        <Position item={c} set={set} />
        <Range
          label="Rotation"
          value={c.rotation ?? 0}
          min={-180}
          max={180}
          unit="°"
          onChange={(v, g) => set({ rotation: v }, g)}
        />
        <div className="param">
          <span>Frame</span>
          <div className="frame-btns">
            <button title="Fit frame" onClick={() => set({ scale: 1, x: 0.5, y: 0.5 })}>
              <Focus /> Fit
            </button>
            <button title="Fill frame" onClick={() => set({ scale: fill, x: 0.5, y: 0.5 })}>
              <Maximize2 />
              Fill
            </button>
            <button
              title="Flip horizontally"
              className={c.flipX ? 'active' : ''}
              onClick={() => set({ flipX: !c.flipX })}
            >
              <FlipHorizontal2 />
            </button>
          </div>
        </div>
      </Section>
      <Section title="Compositing" reset={() => set({ opacity: 1 })}>
        <Range
          label="Opacity"
          value={(c.opacity ?? 1) * 100}
          unit="%"
          onChange={(v, g) => set({ opacity: v / 100 }, g)}
        />
      </Section>
      <Fades item={c} set={set} />
    </>
  )
}
function Sound({ clip: c, set, detach }: { clip: Clip; set: Setter; detach?: () => void }) {
  return (
    <>
      <Section title="Audio" reset={() => set({ volume: 1, muted: false })}>
        <Range
          label="Volume"
          value={c.volume * 100}
          max={200}
          unit="%"
          onChange={(v, g) => set({ volume: v / 100, muted: false }, g)}
        />
        <div className="row">
          <button className={'chip ' + (c.muted ? 'active' : '')} onClick={() => set({ muted: !c.muted })}>
            {c.muted ? <VolumeX /> : <Volume2 />}
            {c.muted ? 'Unmute' : 'Mute'}
          </button>
          {detach && (
            <button className="chip" onClick={detach}>
              <AudioLines />
              Detach audio
            </button>
          )}
        </div>
      </Section>
      <Fades item={c} set={set} />
    </>
  )
}
type Props = {
  project: Project
  media: Media[]
  selected: string | null
  change: (p: Project, g?: string) => void
  action: (s: string) => void
  settings: () => void
}
export default function Inspector({ project: p, media, selected, change, action, settings }: Props) {
  const i = byId(p, selected)
  const [choice, tab] = useState('Video')
  const track = i ? trackOf(p, i.id) : null
  const m = i && !isTitle(i) ? media.find((m) => m.id === i.mediaId) : undefined
  const audio = track === 'audio'
  const tabs = !i
    ? []
    : isTitle(i)
      ? ['Title']
      : audio
        ? ['Audio', 'Speed']
        : ['Video', 'Color', ...(m?.hasAudio ? ['Audio'] : []), ...(m?.type === 'image' ? [] : ['Speed'])]
  const current = tabs.includes(choice) ? choice : tabs[0]
  const set: Setter = (patch, group) => i && change(patchItem(p, i.id, patch), group)
  return (
    <aside className="inspector">
      {!i ? (
        <>
          <div className="panel-head">
            <b>Project details</b>
          </div>
          <div className="section">
            <h3>{p.name}</h3>
            {Object.entries({
              Resolution: p.width + ' × ' + p.height,
              'Frame rate': p.fps + ' fps',
              Duration: clockTime(projectDuration(p)),
              Clips: p.clips.length + (p.overlays?.length || 0),
              Titles: p.titles.length
            }).map(([k, v]) => (
              <div className="detail" key={k}>
                <span>{k}</span>
                {v}
              </div>
            ))}
            <button className="wide chip" onClick={settings}>
              <SlidersHorizontal />
              Project settings
            </button>
          </div>
          <p className="hint">Select a clip or title on the timeline to edit its properties.</p>
        </>
      ) : (
        <>
          <div className="tabs">
            {tabs.map((name) => (
              <button key={name} className={current === name ? 'chosen' : ''} onClick={() => tab(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="scroll inspector-scroll" key={current}>
            {isTitle(i) ? (
              <TextEditor title={i} set={set} />
            ) : (
              m && (
                <>
                  {current === 'Video' && <Transform clip={i} set={set} p={p} m={m} />}
                  {current === 'Color' && (
                    <Section
                      title="Adjustments"
                      reset={() => set({ brightness: 1, contrast: 1, saturation: 1 })}
                    >
                      {(['brightness', 'contrast', 'saturation'] as const).map((k) => (
                        <Range
                          key={k}
                          label={k[0].toUpperCase() + k.slice(1)}
                          value={((i[k] ?? 1) - 1) * 100}
                          min={-100}
                          max={100}
                          onChange={(v, g) => set({ [k]: 1 + v / 100 }, g)}
                        />
                      ))}
                    </Section>
                  )}
                  {current === 'Audio' && (
                    <Sound clip={i} set={set} detach={!audio ? () => action('detach') : undefined} />
                  )}
                  {current === 'Speed' && (
                    <Section title="Speed" reset={() => set({ speed: 1 })}>
                      <Range
                        label="Rate"
                        unit="×"
                        value={i.speed ?? 1}
                        min={0.25}
                        max={4}
                        step={0.01}
                        onChange={(v, g) => set({ speed: v }, g)}
                      />
                      <div className="row">
                        {[0.5, 1, 1.5, 2, 4].map((v) => (
                          <button
                            className={'chip ' + ((i.speed ?? 1) === v ? 'active' : '')}
                            key={v}
                            onClick={() => set({ speed: v })}
                          >
                            {v}×
                          </button>
                        ))}
                      </div>
                      <div className="detail">
                        <span>Duration</span>
                        {duration(i).toFixed(2)} s
                      </div>
                      {m.hasAudio && <div className="subtle">Audio keeps its original pitch.</div>}
                    </Section>
                  )}
                  <Section title="Source" closed>
                    <strong className="wrap">{m.name}</strong>
                    {m.width && (
                      <div className="detail">
                        <span>Dimensions</span>
                        {m.width} × {m.height}
                      </div>
                    )}
                    {m.type === 'image' ? (
                      <div className="param">
                        <span>Duration</span>
                        <Numeric
                          label="Image duration"
                          unit="s"
                          step={0.01}
                          min={1 / p.fps}
                          value={duration(i)}
                          onChange={(v, g) => set({ out: v * (i.speed ?? 1) }, g)}
                        />
                      </div>
                    ) : (
                      <>
                        <div className="param">
                          <span>In</span>
                          <Numeric
                            label="Source in"
                            unit="s"
                            step={0.01}
                            max={i.out - 0.001}
                            value={i.in}
                            onChange={(v, g) => set({ in: v }, g)}
                          />
                        </div>
                        <div className="param">
                          <span>Out</span>
                          <Numeric
                            label="Source out"
                            unit="s"
                            step={0.01}
                            min={i.in + 0.001}
                            max={m.duration!}
                            value={i.out}
                            onChange={(v, g) => set({ out: v }, g)}
                          />
                        </div>
                      </>
                    )}
                    {track === 'overlays' && (
                      <button className="chip" onClick={() => action('front')}>
                        <Layers2 />
                        Bring to front
                      </button>
                    )}
                  </Section>
                </>
              )
            )}
          </div>
        </>
      )}
    </aside>
  )
}

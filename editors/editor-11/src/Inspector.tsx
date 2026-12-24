import { useState, type ReactNode } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AudioLines,
  ChevronDown,
  ChevronRight,
  FlipHorizontal2,
  FlipVertical2,
  RotateCcw,
  RotateCw,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { clamp, duration, end, fonts, motions, transitions } from '../shared/edit.js'
import { arrange, clock, move, original, replace, s, trim, useStudio, type Item } from './model'

type Numeric = {
  value: number
  step?: number
  min: number
  max: number
  unit?: string
  prefix?: string
  label: string
  onChange: (value: number) => void
}
function NumberField({ value, min, max, step = 1, unit = '', prefix, label, onChange }: Numeric) {
  const [draft, setDraft] = useState<string | null>(null)
  const apply = (v: number) => {
    if (Number.isFinite(v)) onChange(clamp(v, min, max))
  }
  const digits = Math.max(0, Math.ceil(-Math.log10(step)))
  return (
    <label className="number-field">
      {prefix && <span>{prefix}</span>}
      <input
        aria-label={label}
        inputMode="decimal"
        type="text"
        value={draft ?? Number(value.toFixed(digits))}
        onFocus={(e) => {
          setDraft(String(+value.toFixed(digits)))
          e.target.select()
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() && +draft !== +value.toFixed(digits)) apply(+draft)
          setDraft(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(null)
            setTimeout(() => e.target instanceof HTMLInputElement && e.target.blur())
          }
          if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault()
            const v = clamp(
              (+(draft ?? value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1),
              min,
              max,
            )
            setDraft(String(+v.toFixed(digits)))
            apply(v)
          }
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  )
}
function Range(props: Numeric) {
  const { label, value, min, max, step = 1, onChange } = props
  return (
    <div className="field range-field">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label + ' slider'}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        style={{ '--amount': ((value - min) / (max - min)) * 100 + '%' } as React.CSSProperties}
      />
      <NumberField {...props} />
    </div>
  )
}
function Section({
  title,
  children,
  reset,
  closed = false,
}: {
  title: string
  children: ReactNode
  reset?: () => void
  closed?: boolean
}) {
  const [open, setOpen] = useState(!closed)
  return (
    <section className="properties">
      <div className="section-title">
        <button onClick={() => setOpen(!open)}>
          {open ? <ChevronDown /> : <ChevronRight />}
          {title}
        </button>
        {reset && (
          <button title={'Reset ' + title.toLowerCase()} onClick={reset}>
            <RotateCcw size={14} />
          </button>
        )}
      </div>
      {open && children}
    </section>
  )
}
function Segments({
  value,
  labels,
  values,
  onSelect,
}: {
  value: string
  labels: string[]
  values?: string[]
  onSelect: (v: string) => void
}) {
  return (
    <div className="segments">
      {labels.map((label, k) => {
        const v = values?.[k] ?? label
        return (
          <button key={v} className={value === v ? 'on' : ''} onClick={() => onSelect(v)}>
            {label}
          </button>
        )
      })}
    </div>
  )
}
function Position({ i }: { i: Item }) {
  const title = i.end != null
  return (
    <div className="field">
      <span>Position</span>
      {(['x', 'y'] as const).map((key) => {
        const dim = key === 'x' ? s.p.width : s.p.height
        return (
          <NumberField
            key={key}
            label={'Position ' + key.toUpperCase()}
            prefix={key.toUpperCase()}
            min={-dim * (title ? 0.5 : 1.5)}
            max={dim * (title ? 0.5 : 1.5)}
            value={((i[key] ?? 0.5) - 0.5) * dim}
            onChange={(v) => s.change({ [key]: v / dim + 0.5 }, key)}
          />
        )
      })}
    </div>
  )
}
function Rotation({ i }: { i: Item }) {
  return (
    <div className="field">
      <span>Rotation</span>
      <NumberField
        label="Rotation"
        value={i.rotation ?? 0}
        min={-360}
        max={360}
        unit="°"
        onChange={(v) => s.change({ rotation: v }, 'rotation')}
      />
      <button
        className="square"
        title="Rotate clockwise"
        onClick={() => s.change({ rotation: ((i.rotation ?? 0) + 90) % 360 })}
      >
        <RotateCw />
      </button>
      <button
        className={'square ' + (i.flipX ? 'active' : '')}
        title="Flip horizontally"
        onClick={() => s.change({ flipX: !i.flipX })}
      >
        <FlipHorizontal2 />
      </button>
      <button
        className={'square ' + (i.flipY ? 'active' : '')}
        title="Flip vertically"
        onClick={() => s.change({ flipY: !i.flipY })}
      >
        <FlipVertical2 />
      </button>
    </div>
  )
}
const opacity = (i: Item) => (
  <Range
    label="Opacity"
    min={0}
    max={100}
    value={(i.opacity ?? 1) * 100}
    unit="%"
    onChange={(v) => s.change({ opacity: v / 100 }, 'opacity')}
  />
)
function Transform({ i }: { i: Item }) {
  return (
    <Section
      title="Transform"
      reset={() =>
        s.change({
          x: 0.5,
          y: 0.5,
          scale: 1,
          rotation: 0,
          flipX: false,
          flipY: false,
          opacity: 1,
          fit: 'contain',
        })
      }
    >
      <div className="field">
        <span>Resize</span>
        <Segments
          value={i.fit ?? 'contain'}
          labels={['Fit', 'Fill', 'Stretch']}
          values={['contain', 'cover', 'stretch']}
          onSelect={(fit) => s.change({ fit })}
        />
      </div>
      <Range
        label="Scale"
        min={5}
        max={400}
        value={(i.scale ?? 1) * 100}
        unit="%"
        onChange={(v) => s.change({ scale: v / 100 }, 'scale')}
      />
      <Position i={i} />
      <Rotation i={i} />
      {opacity(i)}
    </Section>
  )
}
function Crop({ i }: { i: Item }) {
  const fields = ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'] as const
  return (
    <Section
      title="Crop"
      closed
      reset={() => s.change({ cropTop: 0, cropBottom: 0, cropLeft: 0, cropRight: 0 })}
    >
      {fields.map((key, k) => (
        <Range
          key={key}
          label={key.slice(4)}
          min={0}
          max={Math.floor(98 - (i[fields[k ^ 1]] ?? 0) * 100)}
          value={(i[key] ?? 0) * 100}
          unit="%"
          onChange={(v) => s.change({ [key]: v / 100 }, key)}
        />
      ))}
    </Section>
  )
}
function LayersOrder() {
  const lane = s.selected?.lane
  if (!lane || !['overlays', 'titles'].includes(lane) || s.p[lane].length < 2) return null
  return (
    <Section title="Layer order">
      <div className="layer-order">
        <button className="secondary" disabled={s.current === s.p[lane][0]} onClick={() => s.stack(false)}>
          Send to back
        </button>
        <button className="secondary" disabled={s.current === s.p[lane].at(-1)} onClick={() => s.stack(true)}>
          Bring to front
        </button>
      </div>
    </Section>
  )
}
function Transition({ i }: { i: Item }) {
  const before = s.p.clips.find((c) => Math.abs(end(c) - i.start) < 1e-6)
  if (!before || s.selected?.lane !== 'clips') return null
  const limit = Math.min(5, duration(i), duration(before))
  const mode = i.transition ?? 'cut'
  return (
    <Section title="Transition in" reset={() => s.change({ transition: 'cut', transitionTime: 0.6 })}>
      <Segments
        value={mode}
        labels={['Cut', 'Dissolve', 'Push', 'Dip']}
        values={transitions}
        onSelect={(transition) => s.change({ transition })}
      />
      {mode !== 'cut' && (
        <Range
          label="Duration"
          value={Math.min(limit, i.transitionTime ?? 0.6)}
          unit="s"
          min={0.01}
          max={limit}
          step={0.01}
          onChange={(transitionTime) => s.change({ transitionTime }, 'transition')}
        />
      )}
    </Section>
  )
}
function Fades({ i }: { i: Item }) {
  return (
    <Section title="Fades" reset={() => s.change({ fadeIn: 0, fadeOut: 0 })}>
      {(['fadeIn', 'fadeOut'] as const).map((key, k) => (
        <Range
          key={key}
          label={k ? 'Fade out' : 'Fade in'}
          value={i[key] ?? 0}
          min={0}
          max={duration(i)}
          unit="s"
          step={0.01}
          onChange={(v) => s.change({ [key]: v }, key)}
        />
      ))}
    </Section>
  )
}
function Motion({ i }: { i: Item }) {
  return (
    <Section title="Motion" closed={false} reset={() => s.change({ motion: 'none' })}>
      <div className="field">
        <span>Entrance</span>
        <select
          aria-label="Entrance"
          value={i.motion ?? 'none'}
          onChange={(e) => s.change({ motion: e.target.value })}
        >
          {motions.map((v) => (
            <option value={v} key={v}>
              {v === 'none' ? 'None' : v === 'rise' ? 'Rise up' : v === 'drop' ? 'Drop down' : 'Slide ' + v}
            </option>
          ))}
        </select>
      </div>
    </Section>
  )
}
function Timing({ i }: { i: Item }) {
  const p = s.p,
    l = s.selected!.lane,
    m = s.assets.get(i.mediaId!)
  const set = (item: Item) => {
    if (!s.canEdit(l)) return
    const next =
      l === 'clips'
        ? {
            ...p,
            clips: arrange(
              p.clips.filter((c) => c !== i),
              item,
            ),
          }
        : replace(p, l, item)
    s.commit(next, 'timing-' + i.id)
  }
  return (
    <Section title="Timing">
      <div className="field">
        <span>Start</span>
        <NumberField
          label="Start time"
          unit="s"
          min={0}
          max={86400}
          value={i.start}
          step={0.001}
          onChange={(v) => set(move(i, v))}
        />
      </div>
      <div className="field">
        <span>Duration</span>
        <NumberField
          label="Duration"
          unit="s"
          min={1 / p.fps}
          max={86400}
          value={duration(i)}
          step={0.001}
          onChange={(v) => set(trim(i, 'right', i.start + v, m, p.fps))}
        />
      </div>
      {!!m?.duration && (
        <>
          <div className="field">
            <span>Source in</span>
            <NumberField
              label="Source in"
              unit="s"
              value={i.in!}
              min={0}
              max={Math.max(0, i.out! - 0.001)}
              step={0.001}
              onChange={(v) => s.change({ in: v }, 'sourceIn')}
            />
          </div>
          <div className="field">
            <span>Source out</span>
            <NumberField
              label="Source out"
              unit="s"
              value={i.out!}
              min={i.in! + 0.001}
              max={m.duration}
              step={0.001}
              onChange={(v) => s.change({ out: v }, 'sourceOut')}
            />
          </div>
        </>
      )}
    </Section>
  )
}
function AudioSettings({ i }: { i: Item }) {
  return (
    <>
      <Section title="Sound" reset={() => s.change({ volume: 1, muted: false })}>
        <Range
          label="Volume"
          min={0}
          max={200}
          value={i.volume! * 100}
          unit="%"
          onChange={(v) => s.change({ volume: v / 100, muted: false }, 'volume')}
        />
        <button className="secondary wide" onClick={() => s.change({ muted: !i.muted })}>
          {i.muted ? <VolumeX /> : <Volume2 />}
          {i.muted ? 'Unmute clip' : 'Mute clip'}
        </button>
        {s.selected?.lane !== 'audio' && (
          <button className="secondary wide" onClick={s.detach}>
            <AudioLines />
            Detach audio
          </button>
        )}
      </Section>
      <Fades i={i} />
      <Timing i={i} />
    </>
  )
}
function Speed({ i }: { i: Item }) {
  const change = (speed: number) => s.change({ speed }, 'speed')
  return (
    <>
      <Section title="Playback speed" reset={() => s.change({ speed: 1 })}>
        <Range label="Speed" value={i.speed ?? 1} min={0.25} max={4} step={0.05} unit="×" onChange={change} />
        <Segments
          value={(i.speed ?? 1) + '×'}
          labels={['0.5×', '1×', '1.5×', '2×', '4×']}
          onSelect={(v) => change(parseFloat(v))}
        />
      </Section>
      <Timing i={i} />
    </>
  )
}
function Color({ i }: { i: Item }) {
  return (
    <Section title="Adjustments" reset={() => s.change(original)}>
      {(['brightness', 'contrast', 'saturation', 'sepia'] as const).map((k, n) => (
        <Range
          key={k}
          label={['Exposure', 'Contrast', 'Saturation', 'Sepia'][n]}
          min={n === 3 ? 0 : -100}
          max={100}
          value={((i[k] ?? original[k]) - original[k]) * 100}
          onChange={(v) => s.change({ [k]: original[k] + v / 100 }, k)}
        />
      ))}
      <button
        className="secondary wide"
        onClick={() => {
          s.tab = 'Filters'
          s.update()
        }}
      >
        Browse filters
      </button>
    </Section>
  )
}
function Swatch({ label, value, onChange }: { label: string; value: string; onChange: (c: string) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <label className="color-field">
        <input type="color" value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} />
        {value.toUpperCase().slice(0, 7)}
      </label>
    </div>
  )
}
function Title({ i }: { i: Item }) {
  const [text, draft] = useState<string | null>(null)
  return (
    <>
      <Section title={i.shape ? 'Shape' : 'Text'}>
        {!i.shape && (
          <>
            <textarea
              aria-label="Title text"
              rows={2}
              value={text ?? i.text}
              onBlur={() => draft(null)}
              onChange={(e) => {
                draft(e.target.value)
                if (e.target.value.trim()) s.change({ text: e.target.value }, 'text')
              }}
            />
            <div className="field">
              <span>Font</span>
              <select
                aria-label="Font"
                value={i.font ?? 'Modern'}
                onChange={(e) => s.change({ font: e.target.value })}
              >
                {fonts.map((font) => (
                  <option key={font}>{font}</option>
                ))}
              </select>
            </div>
          </>
        )}
        <Range
          label="Size"
          value={i.size! * 100}
          unit="%"
          min={1}
          max={i.shape ? 100 : 45}
          step={0.1}
          onChange={(v) => s.change({ size: v / 100 }, 'size')}
        />
        {i.shape ? (
          <Range
            label="Ratio"
            value={i.ratio ?? 1}
            min={0.1}
            max={i.shape === 'line' ? 40 : 7}
            step={0.1}
            onChange={(v) => s.change({ ratio: v }, 'ratio')}
          />
        ) : (
          <>
            <Range
              label="Spacing"
              value={(i.tracking ?? 0) * 100}
              min={-5}
              max={60}
              onChange={(v) => s.change({ tracking: v / 100 }, 'spacing')}
            />
            <div className="field">
              <span>Align</span>
              <div className="segments">
                {[AlignLeft, AlignCenter, AlignRight].map((Icon, k) => {
                  const a = ['left', 'center', 'right'][k]
                  return (
                    <button
                      key={a}
                      className={(i.align ?? 'center') === a ? 'on' : ''}
                      title={'Align ' + a}
                      onClick={() => s.change({ align: a })}
                    >
                      <Icon />
                    </button>
                  )
                })}
              </div>
            </div>
          </>
        )}
        <Swatch label="Color" value={i.color!} onChange={(color) => s.change({ color }, 'color')} />
        <Position i={i} />
        <Rotation i={i} />
        {opacity(i)}
      </Section>
      <LayersOrder />
      <Section title="Style">
        <label className="field check">
          <input
            type="checkbox"
            checked={!!i.shadow}
            onChange={(e) => s.change({ shadow: e.target.checked })}
          />
          Shadow
        </label>
        {!i.shape && (
          <>
            <label className="field check">
              <input
                type="checkbox"
                checked={!!i.background}
                onChange={(e) => s.change({ background: e.target.checked ? '#000000' : null })}
              />
              Background
            </label>
            {i.background && (
              <Swatch
                label="Fill"
                value={i.background}
                onChange={(background) => s.change({ background }, 'bg')}
              />
            )}
            <Range
              label="Outline"
              value={(i.outline ?? 0) * 100}
              min={0}
              max={14}
              unit="%"
              onChange={(v) => s.change({ outline: v / 100 }, 'outline')}
            />
            {!!i.outline && (
              <Swatch
                label="Stroke"
                value={i.stroke ?? '#000000'}
                onChange={(stroke) => s.change({ stroke }, 'stroke')}
              />
            )}
          </>
        )}
        {i.shape === 'rectangle' && (
          <Range
            label="Corners"
            value={(i.radius ?? 0) * 100}
            min={0}
            max={100}
            unit="%"
            onChange={(v) => s.change({ radius: v / 100 }, 'radius')}
          />
        )}
      </Section>
    </>
  )
}
function InspectorBody({ i }: { i: Item }) {
  const lane = s.selected!.lane,
    m = s.assets.get(i.mediaId!)
  const [tab, setTab] = useState(
    lane === 'titles'
      ? i.shape
        ? 'Shape'
        : 'Text'
      : lane === 'audio'
        ? 'Audio'
        : m?.type === 'image'
          ? 'Image'
          : 'Video',
  )
  const labels =
    lane === 'titles'
      ? [i.shape ? 'Shape' : 'Text', 'Motion', 'Timing']
      : lane === 'audio'
        ? ['Audio', 'Speed']
        : m?.type === 'image'
          ? ['Image', 'Color', 'Timing']
          : ['Video', 'Audio', 'Color', 'Speed']
  return (
    <>
      <div className="inspector-tabs">
        {labels.map((v) => (
          <button
            key={v}
            className={tab === v ? 'on' : ''}
            disabled={v === 'Audio' && !m?.hasAudio}
            title={v === 'Audio' && !m?.hasAudio ? 'No audio in this file' : v}
            onClick={() => setTab(v)}
          >
            {v}
          </button>
        ))}
      </div>
      <div className="properties-scroll" key={tab}>
        {s.locked && <div className="locked-hint">Track locked</div>}
        {['Video', 'Image'].includes(tab) ? (
          <>
            <Transition i={i} />
            <Transform i={i} />
            <Fades i={i} />
            <Crop i={i} />
            <LayersOrder />
            <Motion i={i} />
            <Timing i={i} />
          </>
        ) : tab === 'Audio' ? (
          <AudioSettings i={i} />
        ) : tab === 'Color' ? (
          <Color i={i} />
        ) : tab === 'Speed' ? (
          <Speed i={i} />
        ) : tab === 'Timing' ? (
          <Timing i={i} />
        ) : tab === 'Motion' ? (
          <>
            <Motion i={i} />
            <Fades i={i} />
          </>
        ) : (
          <Title i={i} />
        )}
      </div>
    </>
  )
}
export function Inspector() {
  const { p, current } = useStudio()
  return (
    <aside className="inspector panel">
      {current ? (
        <InspectorBody key={current.id + s.selected!.lane} i={current} />
      ) : (
        <>
          <div className="panel-title">
            <h2>Project</h2>
            <button className="flex-end" title="Project settings" onClick={() => s.show('settings')}>
              <Settings2 />
            </button>
          </div>
          <div className="project-info">
            <h2>{p.name}</h2>
            <p>
              <span>Resolution</span>
              {p.width} × {p.height}
            </p>
            <p>
              <span>Frame rate</span>
              {p.fps} fps
            </p>
            <p>
              <span>Duration</span>
              {clock(s.total, p.fps)}
            </p>
            <button className="secondary wide" onClick={() => s.show('settings')}>
              Project settings
            </button>
            <div className="project-hint">Select a clip on the timeline to edit its properties.</div>
          </div>
        </>
      )}
    </aside>
  )
}

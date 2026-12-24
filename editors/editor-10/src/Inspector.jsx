import React, { useState } from 'react'
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  FlipHorizontal,
  FlipVertical,
  AudioLines,
  SlidersHorizontal,
  Crop,
} from 'lucide-react'
import { useStore, S, locate, patch, set, detach, modal, pretty, clock, edit } from './store'
import { clamp, duration, end, fonts, length } from '../shared/model'
import { Btn, Range, Section, Options } from './common'
function Num({ value, min, max, step = 0.01, onChange, unit = '', prefix = '', label }) {
  const [text, change] = useState(null)
  function commit(e) {
    if (text !== null && text.trim() !== '' && Number.isFinite(+text))
      onChange(clamp(Number(text), min, max))
    change(null)
  }
  return (
    <label className="num">
      {prefix && <b>{prefix}</b>}
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={text ?? Number(value.toFixed(3))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => change(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur()
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            change(null)
            onChange(clamp(value + (e.key === 'ArrowUp' ? 1 : -1) * step, min, max))
          }
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  )
}
function Slider({
  label,
  k,
  min = 0,
  max = 100,
  step = 1,
  value,
  unit = '%',
  factor = 100,
  def = 1,
  onChange,
}) {
  const { c } = locate()
  const props = {
    label,
    value: value ?? +((c[k] ?? def) * factor).toFixed(3),
    min,
    max,
    step,
    onChange: onChange || ((v) => patch({ [k]: v / factor }, k)),
  }
  return (
    <div className="control">
      <span>{label}</span>
      <Range {...props} />
      <Num {...props} unit={unit} />
    </div>
  )
}
function Position({ title = false, last = false }) {
  const { c } = locate(),
    { project: p } = S
  return (
    <div className="control">
      <span>{last ? 'End' : 'Position'}</span>
      {(last ? ['endX', 'endY'] : ['x', 'y']).map((k, i) => {
        const size = i ? p.height : p.width
        return (
          <Num
            label={'Position ' + k.toUpperCase()}
            key={k}
            prefix={i ? 'Y' : 'X'}
            min={size * (title ? -0.5 : -1.5)}
            max={size * (title ? 0.5 : 1.5)}
            value={Math.round(((c[k] ?? 0.5) - 0.5) * size)}
            step={1}
            onChange={(v) => patch({ [k]: v / size + 0.5 }, k)}
          />
        )
      })}
    </div>
  )
}
const resetTransform = { scale: 1, x: 0.5, y: 0.5, flipX: false, flipY: false, rotation: 0, fill: false }
export const normal = { brightness: 1, contrast: 1, saturation: 1 }
function Video({ c }) {
  return (
    <>
      <Section name="Transform" reset={() => patch(resetTransform)}>
        <Slider label="Scale" k="scale" min={5} max={300} />
        <Position />
        <Slider label="Rotation" k="rotation" min={-180} max={180} unit="°" def={0} factor={1} />
        <div className="control">
          <span>Framing</span>
          <div className="segments">
            <button className={!c.fill ? 'chosen' : ''} onClick={() => patch({ fill: false })}>
              Fit
            </button>
            <button className={c.fill ? 'chosen' : ''} onClick={() => patch({ fill: true })}>
              Fill
            </button>
          </div>
          <Btn
            className="box"
            label="Flip horizontally"
            icon={FlipHorizontal}
            size={15}
            active={c.flipX}
            onClick={() => patch({ flipX: !c.flipX })}
          />
          <Btn
            className="box"
            label="Flip vertically"
            icon={FlipVertical}
            size={15}
            active={c.flipY}
            onClick={() => patch({ flipY: !c.flipY })}
          />
        </div>
      </Section>
      <Section name="Opacity" reset={() => patch({ opacity: 1 })}>
        <Slider label="Opacity" k="opacity" />
      </Section>
    </>
  )
}
function Fade({ c }) {
  return (
    <Section name="Fades" reset={() => patch({ fadeIn: 0, fadeOut: 0, audioFadeOut: undefined })}>
      <Slider label="Fade in" k="fadeIn" max={duration(c)} step={0.05} def={0} factor={1} unit="s" />
      <Slider
        label="Fade out"
        k="fadeOut"
        onChange={(fadeOut) => patch({ fadeOut, audioFadeOut: undefined }, 'fadeOut')}
        max={duration(c)}
        step={0.05}
        def={0}
        factor={1}
        unit="s"
      />
      {c.end != null && (
        <Toggle label="Rise on entry" checked={c.slide} onChange={(v) => patch({ slide: v })} />
      )}
    </Section>
  )
}
function Toggle({ label, checked, onChange }) {
  return (
    <button className={'toggle ' + (checked ? 'on' : '')} onClick={() => onChange(!checked)}>
      <span>{label}</span>
      <i />
    </button>
  )
}
function Text({ c }) {
  return (
    <>
      <Section name="Text">
        <textarea
          aria-label="Title text"
          value={c.text}
          onChange={(e) => patch({ text: e.target.value }, 'text')}
          rows={3}
        />
        <div className="control">
          <Options label="Font" value={c.font || 'Modern'} onChange={(font) => patch({ font })}>
            {Object.keys(fonts).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </Options>
          <label className="swatch" title="Text color">
            <input
              type="color"
              value={c.color.slice(0, 7)}
              onChange={(e) => patch({ color: e.target.value }, 'color')}
            />
            {c.color.slice(0, 7).toUpperCase()}
          </label>
        </div>
        <Slider
          label="Size"
          k="size"
          max={Math.round(S.project.height / 2)}
          min={4}
          unit="px"
          factor={S.project.height}
        />
        <Slider label="Spacing" k="spacing" def={0} min={-10} max={60} />
        <Position title />
        <div className="control">
          <span>Alignment</span>
          <div className="segments">
            {[AlignLeft, AlignCenter, AlignRight].map((Icon, i) => {
              const v = ['left', 'center', 'right'][i]
              return (
                <button
                  key={i}
                  title={'Align ' + v}
                  className={(c.align || 'center') === v ? 'chosen' : ''}
                  onClick={() => patch({ align: v })}
                >
                  <Icon size={15} />
                </button>
              )
            })}
          </div>
        </div>
      </Section>
      <Section name="Style">
        <Slider label="Opacity" k="opacity" />
        <Toggle label="Shadow" checked={c.shadow} onChange={(v) => patch({ shadow: v })} />
        {['outline', 'background'].map((k) => (
          <div className="control" key={k}>
            <Toggle
              label={k === 'outline' ? 'Outline' : 'Background'}
              checked={!!c[k]}
              onChange={(v) => patch({ [k]: v ? '#101114' : null })}
            />
            {c[k] && (
              <input
                aria-label={k + ' color'}
                type="color"
                value={c[k].slice(0, 7)}
                onChange={(e) => patch({ [k]: e.target.value }, k)}
              />
            )}
          </div>
        ))}
      </Section>
    </>
  )
}
function Sound({ c, k }) {
  return (
    <Section name="Audio" reset={() => patch({ volume: 1, muted: false })}>
      <Slider label="Volume" k="volume" max={200} />
      <Toggle label="Mute clip" checked={c.muted} onChange={(v) => patch({ muted: v })} />
      {k !== 'audio' && (
        <Btn icon={AudioLines} className="box" label="Detach audio" onClick={detach}>
          Detach audio
        </Btn>
      )}
    </Section>
  )
}
function Speed({ c }) {
  return (
    <Section name="Playback speed" reset={() => patch({ speed: 1 })}>
      <Slider label="Speed" k="speed" min={0.25} max={4} step={0.05} unit="×" factor={1} />
      <div className="segments">
        {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => (
          <button
            key={v}
            className={(c.speed || 1) === v ? 'chosen' : ''}
            onClick={() => patch({ speed: v })}
          >
            {v}×
          </button>
        ))}
      </div>
      <div className="control">
        <span>Duration</span>
        <strong>{pretty(duration(c), true, S.project.fps)}</strong>
      </div>
    </Section>
  )
}
function Color() {
  return (
    <Section name="Adjustments" reset={() => patch(normal)}>
      <Slider label="Brightness" k="brightness" max={200} />
      <Slider label="Contrast" k="contrast" max={200} />
      <Slider label="Saturation" k="saturation" max={200} />
      <Btn
        className="box"
        icon={SlidersHorizontal}
        label="Browse filters"
        onClick={() => set({ panel: 'Filters' })}
      >
        Browse filters
      </Btn>
    </Section>
  )
}
function CropMotion({ c }) {
  return (
    <>
      <Section name="Crop" start={false} reset={() => patch({ left: 0, right: 0, top: 0, bottom: 0 })}>
        {['Left', 'Right', 'Top', 'Bottom'].map((label, i) => (
          <Slider
            key={label}
            label={label}
            k={label.toLowerCase()}
            def={0}
            max={95 - 100 * (c[['right', 'left', 'bottom', 'top'][i]] || 0)}
          />
        ))}
      </Section>
      <Section
        name="Motion"
        start={false}
        reset={() => patch({ pan: false, endX: c.x ?? 0.5, endY: c.y ?? 0.5 })}
      >
        <Toggle
          label="Animate position"
          checked={c.pan}
          onChange={(pan) => patch({ pan, endX: c.endX ?? c.x ?? 0.5, endY: c.endY ?? c.y ?? 0.5 })}
        />
        {c.pan && (
          <>
            <Position />
            <Position last />
            <div className="segments">
              <button
                onClick={() => {
                  clock.pause()
                  clock.seek(c.start)
                }}
              >
                View start
              </button>
              <button
                onClick={() => {
                  clock.pause()
                  clock.seek(Math.max(c.start, end(c) - 1 / S.project.fps))
                }}
              >
                View end
              </button>
            </div>
          </>
        )}
      </Section>
    </>
  )
}
function Timing({ c, k, m }) {
  const min = 1 / S.project.fps
  return (
    <Section name="Timing" start={false}>
      <div className="control">
        <span>Start</span>
        <strong>{pretty(c.start, true, S.project.fps)}</strong>
      </div>
      {m?.duration ? (
        <>
          <div className="control">
            <span>Source in</span>
            <Num
              label="Source in"
              value={c.in}
              min={0}
              max={Math.max(0, c.out - min)}
              unit="s"
              onChange={(v) => patch({ in: v })}
            />
          </div>
          <div className="control">
            <span>Source out</span>
            <Num
              label="Source out"
              value={c.out}
              min={Math.min(m.duration, c.in + min)}
              max={m.duration}
              unit="s"
              onChange={(v) => patch({ out: v })}
            />
          </div>
        </>
      ) : (
        <div className="control">
          <span>Duration</span>
          <Num
            label="Duration"
            value={duration(c)}
            min={min}
            max={86400}
            unit="s"
            onChange={(v) => patch(k === 'titles' ? { end: c.start + v } : { out: v })}
          />
        </div>
      )}
      {m && <small>{m.name}</small>}
    </Section>
  )
}
export function Inspector() {
  const { tab, project: p } = useStore()
  const { c, k, m, locked } = locate()
  if (!c)
    return (
      <aside className="inspector">
        <div className="bar">
          <h3>Project details</h3>
        </div>
        <Section name={p.name}>
          <div className="control">
            <span>Canvas</span>
            {p.width} × {p.height}
          </div>
          <div className="control">
            <span>Frame rate</span>
            {p.fps} fps
          </div>
          <div className="control">
            <span>Duration</span>
            {pretty(length(p), true, p.fps)}
          </div>
          <Btn className="box" label="Project settings" onClick={() => modal('settings')}>
            Project settings
          </Btn>
        </Section>
        <p className="empty">Select a clip to edit its properties.</p>
      </aside>
    )
  const tabs =
    k === 'titles'
      ? ['Text', 'Animation']
      : k === 'audio'
        ? ['Audio', 'Speed']
        : [
            'Video',
            ...(m?.hasAudio ? ['Audio'] : []),
            'Color',
            ...(m?.type === 'video' ? ['Speed'] : []),
          ]
  const current = tabs.includes(tab) ? tab : tabs[0]
  return (
    <aside className="inspector">
      <div className="tabs">
        {tabs.map((t) => (
          <button className={t === current ? 'current' : ''} key={t} onClick={() => set({ tab: t })}>
            {t}
          </button>
        ))}
      </div>
      <div className="inspectorBody" key={c.id + current}>
        {locked ? (
          <div className="empty">Unlock this track to edit its clips.</div>
        ) : (
          <>
            {current === 'Video' && <Video c={c} />}
            {current === 'Audio' && <Sound c={c} k={k} />}
            {current === 'Speed' && <Speed c={c} />}
            {current === 'Color' && <Color />}
            {current === 'Text' && <Text c={c} />}
            {['Video', 'Audio', 'Animation'].includes(current) && <Fade c={c} />}
            {current === 'Video' && <CropMotion c={c} />}
            <Timing c={c} k={k} m={m} />
          </>
        )}
      </div>
    </aside>
  )
}

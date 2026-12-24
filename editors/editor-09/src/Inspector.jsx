import { useState, useLayoutEffect } from 'react'
import {
  Diamond,
  ChevronLeft,
  ChevronRight,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyCenter,
  FlipHorizontal,
  RotateCw,
  Expand,
  Shrink,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Lock,
  SlidersHorizontal,
  Settings2,
  AudioLines,
  Trash2,
} from 'lucide-react'
import {
  S,
  find,
  media,
  patch,
  commit,
  laneOf,
  locked,
  emit,
  detach,
  toast,
  tc,
  seek,
  time,
  changeClip,
  watch,
  pause,
} from './store'
import {
  end,
  length,
  speed,
  fonts,
  clamp,
  dimensions,
  duration,
  position,
  keyAt,
  setPosition,
} from '../shared/model'
import { Field, Slider, Section, Button, ratio } from './ui'
import { trimPatch } from './Timeline'
export const looks = [
  ['Original', 1, 1, 1],
  ['Vivid', 1.05, 1.18, 1.48],
  ['Noir', 1.02, 1.35, 0],
  ['Faded', 1.1, 0.76, 0.74],
  ['Dusk', 0.81, 1.14, 1.28],
  ['Pearl', 1.18, 0.94, 0.4],
  ['Chrome', 1, 1.64, 0.79],
  ['Dream', 1.22, 0.74, 1.32],
]
export function Looks({ c }) {
  const m = media(c?.mediaId)
  return (
    <div className="looks">
      {looks.map(([name, brightness, contrast, saturation]) => (
        <button
          key={name}
          className={
            c &&
            (c.brightness ?? 1) === brightness &&
            (c.contrast ?? 1) === contrast &&
            (c.saturation ?? 1) === saturation
              ? 'current'
              : ''
          }
          onClick={() =>
            c
              ? patch(c, { brightness, contrast, saturation })
              : toast('Select a video or an image first.')
          }
        >
          <div
            style={{
              backgroundImage: m?.thumb
                ? 'url(/api/media/' + m.id + '/thumb)'
                : 'linear-gradient(145deg,#334262,#fea883,#99404f)',
              filter: `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`,
            }}
          />
          {name}
        </button>
      ))}
    </div>
  )
}
function Color({ label, value, onChange }) {
  return (
    <div className="row">
      <span>{label}</span>
      <label className="color">
        <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
        {value.toUpperCase()}
      </label>
    </div>
  )
}
function Toggle({ label, value, onChange }) {
  return (
    <div className="row">
      <span>{label}</span>
      <button
        className={'switch ' + (value ? 'on' : '')}
        role="switch"
        aria-label={label}
        aria-checked={!!value}
        onClick={() => onChange(!value)}
      />
    </div>
  )
}
function Timing({ c }) {
  const change = (target, side) => patch(c, trimPatch(c, side, target))
  const k = laneOf(c)
  function start(v) {
    let t = v
    if (k === 'clips') {
      const prev = Math.max(0, ...S.p.clips.filter((x) => x.start < c.start).map(end))
      const next = Math.min(Infinity, ...S.p.clips.filter((x) => x.start > c.start).map((x) => x.start))
      t = clamp(v, prev, next - length(c))
    }
    patch(c, k === 'titles' ? { start: t, end: t + length(c) } : { start: t })
    seek(t)
  }
  return (
    <Section title="Timing">
      <div className="row">
        <span>Start</span>
        <Field
          label="Start time"
          value={c.start}
          max={999999}
          suffix="s"
          step={0.01}
          digits={3}
          onChange={start}
        />
      </div>
      <div className="row">
        <span>Duration</span>
        <Field
          label="Duration"
          value={length(c)}
          min={1 / S.p.fps}
          max={999999}
          suffix="s"
          step={0.01}
          digits={3}
          onChange={(v) => change(c.start + v, 'right')}
        />
      </div>
      {c.mediaId && media(c.mediaId).type !== 'image' && (
        <div className="row">
          <span>Source in</span>
          <Field
            label="Source in"
            value={c.in}
            suffix="s"
            max={c.out - 1 / S.p.fps}
            step={0.01}
            digits={3}
            onChange={(v) => change(c.start + (v - c.in) / speed(c), 'left')}
          />
        </div>
      )}
    </Section>
  )
}
function Fades({ c }) {
  return (
    <Section title="Fades" reset={() => patch(c, { fadeIn: 0, fadeOut: 0, soundOut: undefined })}>
      {['fadeIn', 'fadeOut'].map((key, i) => (
        <Slider
          key={key}
          label={i ? 'Fade out' : 'Fade in'}
          suffix="s"
          value={c[key] || 0}
          max={length(c)}
          step={0.05}
          onChange={(v) => patch(c, { [key]: v }, key)}
        />
      ))}
    </Section>
  )
}
function Transform({ c, p, m }) {
  const [now, update] = useState(time.now)
  useLayoutEffect(
    () =>
      watch((t) => {
        if (!S.playing || c.motion?.length) update(t)
      }),
    [c],
  )
  const coords = position(c, now),
    key = keyAt(c, now)
  const set = (name, v) =>
    patch(c, ['x', 'y'].includes(name) ? setPosition(c, time.now, { [name]: v }) : { [name]: v }, name)
  function toggleKey() {
    pause()
    if (key) {
      const rest = c.motion.filter((v) => v !== key)
      patch(c, { motion: rest, ...(!rest.length ? coords : {}) })
    } else patch(c, setPosition(c, time.now, {}, true))
  }
  function nextKey(sign) {
    const t = c.motion
      .map((v) => c.start + v.at * length(c))
      .sort((a, b) => sign * (a - b))
      .find((t) => sign * (t - now) > 0.0005)
    if (t != null) {
      pause()
      seek(t)
    }
  }
  const [w, h] = m ? dimensions(p, m, c) : [0, 0]
  const pos = (axis, n) =>
    set(axis, clamp(0.5 + n * (0.5 - (axis === 'x' ? w / p.width : h / p.height) / 2), 0, 1))
  return (
    <Section
      title="Transform"
      reset={() => patch(c, { scale: 1, rotation: 0, x: 0.5, y: 0.5, flip: false, motion: [] })}
    >
      {m && (
        <Slider
          label="Scale"
          value={(c.scale ?? 1) * 100}
          min={1}
          max={500}
          suffix="%"
          onChange={(v) => set('scale', v / 100)}
        />
      )}
      <div className="row position">
        <span>Position</span>
        {['x', 'y'].map((k, i) => {
          const n = i ? p.height : p.width
          return (
            <Field
              key={k}
              label={'Position ' + k}
              prefix={k.toUpperCase()}
              min={-n / 2}
              max={n / 2}
              value={(coords[k] - 0.5) * n}
              onChange={(v) => set(k, 0.5 + v / n)}
            />
          )
        })}
        <Button
          label={key ? 'Remove position keyframe' : 'Add position keyframe'}
          size={13}
          icon={Diamond}
          active={!!key}
          onClick={toggleKey}
        />
      </div>
      {!!c.motion?.length && (
        <div className="key-row">
          <Button label="Previous keyframe" icon={ChevronLeft} onClick={() => nextKey(-1)} />
          {c.motion.length} position key{c.motion.length === 1 ? '' : 's'}
          <Button label="Next keyframe" icon={ChevronRight} onClick={() => nextKey(1)} />
          <Button
            label="Clear motion"
            icon={Trash2}
            size={14}
            onClick={() => patch(c, { motion: [], ...coords })}
          />
        </div>
      )}
      <div className="row">
        <span>Rotation</span>
        <Field
          label="Rotation"
          suffix="°"
          min={-360}
          max={360}
          value={c.rotation || 0}
          onChange={(v) => set('rotation', v)}
        />
        <Button
          icon={RotateCw}
          label="Rotate 90°"
          onClick={() => set('rotation', ((c.rotation || 0) + 90) % 360)}
        />
        {m && (
          <Button
            icon={FlipHorizontal}
            active={c.flip}
            label="Flip horizontally"
            onClick={() => set('flip', !c.flip)}
          />
        )}
      </div>
      {m && (
        <div className="align">
          {[
            AlignHorizontalJustifyStart,
            AlignHorizontalJustifyCenter,
            AlignHorizontalJustifyEnd,
            AlignVerticalJustifyStart,
            AlignVerticalJustifyCenter,
            AlignVerticalJustifyEnd,
          ].map((Icon, i) => (
            <Button
              size={16}
              label={'Align ' + ['left', 'center', 'right', 'top', 'middle', 'bottom'][i]}
              icon={Icon}
              key={i}
              onClick={() => pos(i < 3 ? 'x' : 'y', (i % 3) - 1)}
            />
          ))}
        </div>
      )}
      {m && (
        <div className="row fit-buttons">
          <Button
            icon={Shrink}
            label="Fit to canvas"
            onClick={() => patch(c, { scale: 1, x: 0.5, y: 0.5, motion: [] })}
          >
            Fit
          </Button>
          <Button
            label="Fill canvas"
            icon={Expand}
            onClick={() =>
              patch(c, {
                scale: Math.min(
                  10,
                  Math.max(p.width / m.width, p.height / m.height) /
                    Math.min(p.width / m.width, p.height / m.height),
                ),
                x: 0.5,
                y: 0.5,
                motion: [],
              })
            }
          >
            Fill
          </Button>
        </div>
      )}
    </Section>
  )
}
function TitleForm({ c }) {
  const set = (key, v) => patch(c, { [key]: v }, key)
  const [draft, draftSet] = useState(null)
  return (
    <>
      <Section title="Text">
        <textarea
          aria-label="Title text"
          className="text-input"
          value={draft ?? c.text}
          onChange={(e) => {
            const v = e.target.value
            draftSet(v.trim() ? null : v)
            if (v.trim()) set('text', v)
          }}
          onBlur={() => draftSet(null)}
        />
        <div className="row">
          <span>Font</span>
          <select
            aria-label="Font"
            value={c.font || 'Modern'}
            onChange={(e) => set('font', e.target.value)}
          >
            {Object.keys(fonts).map((f) => (
              <option style={{ fontFamily: 'Rivet' + f }} key={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <Slider
          label="Size"
          value={c.size * 100}
          suffix="%"
          step={0.1}
          min={0.5}
          max={100}
          onChange={(v) => set('size', v / 100)}
        />
        <Slider
          label="Spacing"
          value={(c.spacing || 0) * 100}
          suffix="%"
          max={60}
          onChange={(v) => set('spacing', v / 100)}
        />
        <Color label="Color" value={c.color} onChange={(v) => set('color', v)} />
        <div className="row">
          <span>Alignment</span>
          {[AlignLeft, AlignCenter, AlignRight].map((Icon, i) => {
            const a = ['left', 'center', 'right'][i]
            return (
              <Button
                key={a}
                label={'Align ' + a}
                active={(c.align || 'center') === a}
                icon={Icon}
                onClick={() => set('align', a)}
              />
            )
          })}
        </div>
        <Toggle label="Shadow" value={c.shadow} onChange={(v) => set('shadow', v)} />
        <Toggle
          label="Background"
          value={!!c.background}
          onChange={(v) => set('background', v ? '#101010' : null)}
        />
        {c.background && (
          <Color label="Fill" value={c.background} onChange={(v) => set('background', v)} />
        )}
        <Slider
          label="Outline"
          suffix="%"
          max={30}
          value={(c.outline || 0) * 100}
          onChange={(v) => set('outline', v / 100)}
        />
        {!!c.outline && (
          <Color label="Stroke" value={c.stroke || '#000000'} onChange={(v) => set('stroke', v)} />
        )}
      </Section>
    </>
  )
}
function Speed({ c, k }) {
  function set(rate) {
    const diff = (c.out - c.in) / rate - length(c)
    let p = changeClip(S.p, c, { speed: rate })
    if (k === 'clips')
      p.clips = p.clips.map((x) => (x.start > c.start ? { ...x, start: x.start + diff } : x))
    commit(p, c.id, 'speed')
  }
  return (
    <Section title="Playback speed" reset={() => set(1)}>
      <Slider label="Rate" min={0.25} max={4} step={0.05} suffix="×" value={speed(c)} onChange={set} />
      <div className="align">
        {[0.5, 1, 1.5, 2, 4].map((n) => (
          <Button key={n} label={n + '×'} active={speed(c) === n} onClick={() => set(n)}>
            {n}×
          </Button>
        ))}
      </div>
      <div className="row">
        <span>Duration</span>
        {tc(length(c))}
      </div>
      {k === 'clips' && (
        <p className="help">Changing speed moves the following video clips to keep the same gaps.</p>
      )}
    </Section>
  )
}
function Editor({ c, k, m }) {
  const { p } = S,
    video = k === 'clips' || k === 'overlays',
    image = m?.type === 'image',
    audio = k === 'audio',
    title = k === 'titles'
  const tabs = title
    ? ['Text', 'Layout']
    : audio
      ? ['Audio', 'Speed']
      : [
          image ? 'Image' : 'Video',
          'Adjust',
          ...(!image ? ['Speed'] : []),
          ...(m.hasAudio ? ['Audio'] : []),
        ]
  const [tab, setTab] = useState(tabs[0])
  const transform = tab === 'Layout' || (video && tab === tabs[0])
  return (
    <>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t} className={t === tab ? 'current' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {locked(c) && (
        <p className="help">
          <Lock size={15} /> Unlock this track to edit it.
        </p>
      )}
      <fieldset disabled={locked(c)} className="scroll">
        {tab === 'Text' && <TitleForm c={c} />}
        {transform && (
          <>
            <Transform {...{ p, c, m }} />
            <Section title="Appearance" reset={() => patch(c, { opacity: 1 })}>
              <Slider
                label="Opacity"
                suffix="%"
                value={(c.opacity ?? 1) * 100}
                onChange={(n) => patch(c, { opacity: n / 100 }, 'opacity')}
              />
            </Section>
          </>
        )}
        {tab === 'Audio' && (
          <Section title="Audio" reset={() => patch(c, { volume: 1, muted: false })}>
            <Slider
              label="Volume"
              value={c.volume * 100}
              suffix="%"
              max={200}
              onChange={(n) => patch(c, { volume: n / 100, muted: false }, 'volume')}
            />
            {c.soundOut != null && (
              <Slider
                label="Audio out"
                suffix="s"
                value={c.soundOut}
                max={length(c)}
                step={0.05}
                onChange={(v) => patch(c, { soundOut: v }, 'soundOut')}
              />
            )}
            <Toggle label="Mute clip" value={c.muted} onChange={(v) => patch(c, { muted: v })} />
            {video && (
              <Button
                icon={AudioLines}
                label="Detach audio"
                className="subtle wide"
                onClick={() => detach(c)}
              >
                Detach audio
              </Button>
            )}
          </Section>
        )}
        {tab === 'Speed' && <Speed {...{ c, k }} />}
        {tab === 'Adjust' && (
          <>
            <Section title="Color" reset={() => patch(c, { brightness: 1, contrast: 1, saturation: 1 })}>
              {['Brightness', 'Contrast', 'Saturation'].map((v) => {
                const key = v.toLowerCase()
                return (
                  <Slider
                    key={v}
                    label={v}
                    suffix="%"
                    min={0}
                    max={200}
                    value={(c[key] ?? 1) * 100}
                    onChange={(n) => patch(c, { [key]: n / 100 }, key)}
                  />
                )
              })}
            </Section>
            <Section title="Filters">
              <Looks c={c} />
            </Section>
          </>
        )}
        {tab !== 'Adjust' && tab !== 'Speed' && (
          <>
            <Fades c={c} />
            <Timing c={c} />
          </>
        )}
        {m && (
          <Section title="Source">
            <p className="filename">{m.name}</p>
            <p className="help">
              {m.width ? m.width + ' × ' + m.height + '  ' : ''}
              {m.duration ? tc(m.duration) : ''}
            </p>
          </Section>
        )}
      </fieldset>
    </>
  )
}
export default function Inspector() {
  const c = find(),
    k = laneOf(c),
    p = S.p
  return (
    <aside className="panel inspector">
      {c ? (
        <Editor key={c.id} c={c} k={k} m={media(c.mediaId)} />
      ) : (
        <>
          <header>
            <h3>Project details</h3>
            <Button
              icon={Settings2}
              label="Project settings"
              onClick={() => emit({ modal: 'settings' })}
            />
          </header>
          <Section title="Canvas">
            <div className="row">
              <span>Resolution</span>
              {p.width} × {p.height}
            </div>
            <div className="row">
              <span>Aspect ratio</span>
              {ratio()}
            </div>
            <div className="row">
              <span>Frame rate</span>
              {p.fps} fps
            </div>
            <div className="row">
              <span>Duration</span>
              {tc(duration(p))}
            </div>
            <Button
              label="Edit project settings"
              className="wide subtle"
              onClick={() => emit({ modal: 'settings' })}
            >
              Edit project settings
            </Button>
          </Section>
          <div className="empty">
            <SlidersHorizontal />
            <p>Select a clip to edit its properties</p>
          </div>
        </>
      )}
    </aside>
  )
}

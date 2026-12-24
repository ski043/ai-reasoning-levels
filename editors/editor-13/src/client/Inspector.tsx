import type { LucideIcon } from 'lucide-react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowRight,
  AudioLines,
  Bold,
  ChevronLeft,
  ChevronRight,
  Diamond,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Italic,
  Link2,
  Lock,
  Pause,
  Pipette,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  TextCursorInput,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { defaultKey } from '../shared/chroma'
import { family, fontFor, fonts } from '../shared/fonts'
import { selectionDetails } from '../shared/grouping'
import {
  type Asset,
  type Clip,
  type Item,
  type Project,
  type Title,
  type Track,
  type Transform,
  type Transition,
  clamp,
  duration,
  endOf,
  findItem,
  isTitle,
  lengthOf,
  rate,
  round,
  sourceGain,
  timecode,
  tracksOf,
  transformAt,
} from '../shared/model'
import { gradeDefaults, looks } from '../shared/scene'
import {
  applyLook,
  applyTransition,
  changeSpeed,
  changeTrack,
  changeTransform,
  cutAvailable,
  detach,
  duplicate,
  freezeFrame,
  groupSelection,
  keyframe,
  locked,
  patch,
  remove,
  setStart,
  trimRecipe,
} from './actions'
import { GainControl } from './AudioTools'
import { Mixer } from './Mixer'
import { Scopes } from './Scopes'
import { clock, edit, pause, seek, select, set, useEditor, useTransport } from './store'
import {
  ColorField,
  Field,
  IconButton,
  NumberField,
  Range,
  Section,
  Select,
  Slider,
  TextField,
  TimeInput,
  Toggle,
} from './ui'
import { TonePanel } from './TonePanel'
import { Waveform } from './Waveform'

function Tabs({ tabs, current, change }: { tabs: string[]; current: string; change: (v: string) => void }) {
  return (
    <div className="inspector-tabs" role="tablist">
      {tabs.map(v => (
        <button
          key={v}
          role="tab"
          aria-selected={current === v}
          className={current === v ? 'chosen' : ''}
          onClick={() => change(v)}
        >
          {v}
        </button>
      ))}
    </div>
  )
}
function Sizes({
  value,
  values,
  onChange,
}: {
  value: string
  values: { key: string; title: string; icon?: LucideIcon }[]
  onChange: (s: string) => void
}) {
  return (
    <div className="segmented">
      {values.map(v => (
        <button key={v.key} className={v.key === value ? 'current' : ''} onClick={() => onChange(v.key)}>
          {v.icon && <v.icon size={14} />}
          {v.title}
        </button>
      ))}
    </div>
  )
}
function KeyframeBar({ item }: { item: Item }) {
  const fps = useEditor(s => s.p.fps)
  const at = useTransport(s => clamp(s.time - item.start, 0, lengthOf(item)))
  const keys = item.motion ?? []
  const epsilon = 0.5 / fps
  const selected = keys.some(k => Math.abs(k.at - at) < epsilon)
  const a = keys.findLast(k => k.at < at - epsilon),
    b = keys.find(k => k.at > at + epsilon)
  const jump = (v: number) => {
    pause()
    seek(item.start + v, false)
  }
  return (
    <div className="key-buttons">
      {keys.length > 0 && (
        <IconButton
          tip="Previous keyframe"
          icon={ChevronLeft}
          size={13}
          disabled={!a}
          onClick={() => jump(a!.at)}
        />
      )}
      <IconButton
        className={selected ? 'keyed' : ''}
        tip={selected ? 'Remove keyframe|K' : 'Add keyframe|K'}
        icon={Diamond}
        size={14}
        onClick={() => keyframe(item.id)}
      />
      {keys.length > 0 && (
        <IconButton
          tip="Next keyframe"
          icon={ChevronRight}
          size={13}
          disabled={!b}
          onClick={() => jump(b!.at)}
        />
      )}
    </div>
  )
}
function TransformSection({ i, p, compact = false }: { i: Item; p: Project; compact?: boolean }) {
  const time = useTransport(s => (i.motion?.length ? s.time : 0))
  const m = transformAt(i, time - i.start)
  const on = (v: Partial<Transform>) => changeTransform(i.id, v)
  const clip = isTitle(i) ? undefined : i
  const isText = isTitle(i)
  const reset = () =>
    patch(
      i.id,
      {
        scale: 1,
        rotation: 0,
        x: 0.5,
        y: 0.5,
        motion: undefined,
        flipX: false,
        flipY: false,
        fit: 'contain',
      },
      'Reset transform',
      false,
    )
  return (
    <Section title="Transform" actions={<KeyframeBar item={i} />} reset={reset} collapsed={compact}>
      <Slider
        label="Scale"
        value={m.scale}
        min={0.02}
        max={4}
        step={0.01}
        onChange={scale => on({ scale })}
        reset={1}
      />
      <Field label="Position">
        <NumberField
          label="Position X"
          prefix="X"
          digits={0}
          min={-5 * p.width}
          max={5 * p.width}
          value={(m.x - 0.5) * p.width}
          onChange={x => on({ x: x / p.width + 0.5 })}
        />
        <NumberField
          label="Position Y"
          prefix="Y"
          digits={0}
          min={-5 * p.height}
          max={5 * p.height}
          value={(m.y - 0.5) * p.height}
          onChange={y => on({ y: y / p.height + 0.5 })}
        />
      </Field>
      <Field label="Rotation">
        <NumberField
          label="Rotation"
          value={m.rotation}
          min={-36000}
          max={36000}
          prefix={<RotateCw size={13} />}
          suffix="°"
          onChange={rotation => on({ rotation })}
        />
        <div className="mini-buttons">
          <IconButton
            icon={RotateCcw}
            tip="Rotate left 90°"
            onClick={() => on({ rotation: (m.rotation - 90) % 360 })}
            size={15}
          />
          <IconButton
            icon={RotateCw}
            tip="Rotate right 90°"
            onClick={() => on({ rotation: (m.rotation + 90) % 360 })}
            size={15}
          />
        </div>
      </Field>
      {clip && (
        <>
          <Field label="Flip">
            <div className="pair-buttons">
              <button
                data-tip="Flip horizontally"
                aria-label="Flip horizontally"
                className={i && clip.flipX ? 'toggled' : ''}
                onClick={() => patch(i.id, { flipX: !clip.flipX }, 'Flip horizontally', false)}
              >
                <FlipHorizontal2 size={16} />
              </button>
              <button
                data-tip="Flip vertically"
                aria-label="Flip vertically"
                className={clip.flipY ? 'toggled' : ''}
                onClick={() => patch(i.id, { flipY: !clip.flipY }, 'Flip vertically', false)}
              >
                <FlipVertical2 size={16} />
              </button>
            </div>
          </Field>
          <Field label="Sizing">
            <Sizes
              value={clip.fit || 'contain'}
              values={[
                { key: 'contain', title: 'Fit' },
                { key: 'cover', title: 'Fill' },
                { key: 'stretch', title: 'Stretch' },
              ]}
              onChange={v => patch(i.id, { fit: v as Clip['fit'] }, 'Resize', false)}
            />
          </Field>
        </>
      )}
      {isText && (
        <Slider label="Opacity" value={m.opacity} onChange={opacity => on({ opacity })} reset={1} />
      )}
      {!!i.motion?.length && (
        <>
          <Field label="Easing">
            <Select
              value={i.easing ?? 'linear'}
              aria-label="Keyframe easing"
              onChange={e =>
                patch(i.id, { easing: e.target.value as Item['easing'] }, 'Change easing', false)
              }
            >
              <option value="linear">Linear</option>
              <option value="smooth">Ease in and out</option>
            </Select>
          </Field>
          <button
            className="secondary small"
            onClick={() =>
              patch(
                i.id,
                {
                  motion: undefined,
                  x: m.x,
                  y: m.y,
                  rotation: m.rotation,
                  opacity: m.opacity,
                  scale: m.scale,
                },
                'Remove animation',
                false,
              )
            }
          >
            Clear {i.motion.length} keyframe{i.motion.length === 1 ? '' : 's'}
          </button>
        </>
      )}
    </Section>
  )
}
function Fades({ i }: { i: Item }) {
  const max = round(lengthOf(i), 4)
  return (
    <>
      <Slider
        label="Fade in"
        value={i.fadeIn || 0}
        onChange={fadeIn => patch(i.id, { fadeIn }, 'Fade in')}
        scale={1}
        min={0}
        max={max}
        step={0.05}
        digits={2}
        suffix="s"
        reset={0}
      />
      <Slider
        label="Fade out"
        value={i.fadeOut || 0}
        onChange={fadeOut => patch(i.id, { fadeOut }, 'Fade out')}
        scale={1}
        min={0}
        max={max}
        step={0.05}
        digits={2}
        suffix="s"
        reset={0}
      />
    </>
  )
}
function Timing({ i, p, m, open = false }: { i: Item; p: Project; m?: Asset; open?: boolean }) {
  return (
    <Section title="Timing" collapsed={!open}>
      <Field label="Start">
        <TimeInput label="Clip start" value={i.start} fps={p.fps} onChange={v => setStart(i.id, v)} />
      </Field>
      <Field label="Duration">
        <TimeInput
          label="Clip duration"
          value={lengthOf(i)}
          fps={p.fps}
          onChange={v => edit('Set duration', trimRecipe(i.id, 'right', i.start + v, true))}
        />
      </Field>
      {!isTitle(i) && m && m.type !== 'image' && i.freeze == null && (
        <>
          <Field label="Source in">
            <NumberField
              label="Source in"
              value={i.in}
              suffix="s"
              min={0}
              max={Math.max(0, i.out - rate(i) / p.fps)}
              step={1 / p.fps}
              digits={3}
              onChange={v =>
                edit('Trim source in', trimRecipe(i.id, 'left', i.start + (v - i.in) / rate(i)))
              }
            />
          </Field>
          <Field label="Source out">
            <NumberField
              label="Source out"
              value={i.out}
              suffix="s"
              min={Math.min(m.duration!, i.in + rate(i) / p.fps)}
              max={m.duration!}
              step={1 / p.fps}
              digits={3}
              onChange={v =>
                edit('Trim source out', trimRecipe(i.id, 'right', i.start + (v - i.in) / rate(i), true))
              }
            />
          </Field>
        </>
      )}
    </Section>
  )
}
function Keying({ c }: { c: Clip }) {
  const sampling = useEditor(s => s.sampling === c.id)
  const changed = (values: Partial<NonNullable<Clip['chroma']>>) =>
    patch(c.id, { chroma: { ...c.chroma!, ...values } }, 'Adjust chroma key')
  const sample = () => {
    if (sampling) {
      set({ sampling: undefined })
      return
    }
    pause()
    const now = clock().time
    if (now < c.start || now >= endOf(c)) seek(c.start + lengthOf(c) / 2)
    set({ sampling: c.id })
  }
  return (
    <Section
      title="Chroma key"
      reset={() => patch(c.id, { chroma: undefined }, 'Remove chroma key', false)}
    >
      <Field label="Enabled">
        <Toggle
          label="Chroma key"
          value={!!c.chroma}
          onChange={v =>
            patch(c.id, { chroma: v ? { ...defaultKey } : undefined }, 'Toggle chroma key', false)
          }
        />
      </Field>
      {c.chroma && (
        <>
          <Field label="Key color">
            <ColorField label="Key color" value={c.chroma.color} onChange={color => changed({ color })} />
            <IconButton
              icon={Pipette}
              tip="Sample from picture"
              className="key-sampler"
              active={sampling}
              onClick={sample}
            />
          </Field>
          <Slider
            label="Tolerance"
            value={c.chroma.tolerance}
            onChange={tolerance => changed({ tolerance })}
          />
          <Slider label="Softness" value={c.chroma.softness} onChange={softness => changed({ softness })} />
          <Slider label="Spill" value={c.chroma.spill} onChange={spill => changed({ spill })} />
        </>
      )}
    </Section>
  )
}
function VideoTab({ c, p, m }: { c: Clip; p: Project; m: Asset }) {
  const t = useTransport(v => (c.motion?.length ? v.time : 0))
  const opacity = transformAt(c, t - c.start).opacity
  const crop = c.crop ?? { left: 0, right: 0, top: 0, bottom: 0 }
  return (
    <>
      <TransformSection i={c} p={p} />
      {c.transition && cutAvailable(p, c.id) && (
        <Section
          title="Transition"
          actions={
            <IconButton tip="Remove transition" icon={X} onClick={() => applyTransition(c.id)} size={14} />
          }
        >
          <Field label="Style">
            <Select
              aria-label="Transition style"
              value={c.transition.type}
              onChange={e =>
                applyTransition(
                  c.id,
                  { duration: c.transition!.duration, type: e.target.value as Transition['type'] },
                  false,
                )
              }
            >
              {['dissolve', 'wipe', 'slide', 'zoom', 'dip', 'flash', 'iris'].map(s => (
                <option key={s} value={s}>
                  {s[0].toUpperCase() + s.slice(1)}
                </option>
              ))}
            </Select>
          </Field>
          <Slider
            label="Length"
            value={c.transition.duration}
            min={0.05}
            max={Math.min(5, lengthOf(c))}
            scale={1}
            step={0.05}
            digits={2}
            suffix="s"
            onChange={duration =>
              patch(c.id, { transition: { ...c.transition!, duration } }, 'Transition duration')
            }
          />
        </Section>
      )}
      <Section
        title="Compositing"
        reset={() => patch(c.id, { mix: 'source-over', opacity: 1, radius: 0 }, 'Reset compositing', false)}
      >
        <Slider
          label="Opacity"
          value={opacity}
          onChange={v => changeTransform(c.id, { opacity: v })}
          reset={1}
        />
        <Field label="Blend">
          <Select
            aria-label="Blend mode"
            value={c.mix || 'source-over'}
            onChange={e => patch(c.id, { mix: e.target.value as Clip['mix'] }, 'Change blend mode', false)}
          >
            <option value="source-over">Normal</option>
            {['screen', 'multiply', 'overlay', 'lighten', 'darken'].map(v => (
              <option key={v} value={v}>
                {v[0].toUpperCase() + v.slice(1)}
              </option>
            ))}
          </Select>
        </Field>
        {p.overlays?.some(x => x.id === c.id) && (
          <Slider
            label="Corners"
            value={c.radius || 0}
            max={0.5}
            onChange={radius => patch(c.id, { radius }, 'Round corners')}
          />
        )}
      </Section>
      <Section title="Fades" reset={() => patch(c.id, { fadeIn: 0, fadeOut: 0 }, 'Reset fades', false)}>
        <Fades i={c} />
      </Section>
      <Section
        title="Mask & background"
        reset={() =>
          patch(c.id, { backdrop: undefined, mask: undefined }, 'Clear mask and background', false)
        }
      >
        <Field label="Mask">
          <Select
            aria-label="Mask shape"
            value={c.mask || ''}
            onChange={e =>
              patch(c.id, { mask: (e.target.value || undefined) as Clip['mask'] }, 'Change mask', false)
            }
          >
            <option value="">None</option>
            <option value="circle">Circle</option>
            <option value="ellipse">Ellipse</option>
            <option value="diamond">Diamond</option>
          </Select>
        </Field>
        {p.clips.some(i => i.id === c.id) && (
          <>
            <Field label="Blur fill">
              <Toggle
                label="Blur background"
                value={!!c.backdrop}
                onChange={v => patch(c.id, { backdrop: v ? 0.042 : undefined }, 'Blur background', false)}
              />
            </Field>
            {!!c.backdrop && (
              <Slider
                label="Blur"
                value={c.backdrop}
                min={0.001}
                max={0.1}
                step={0.001}
                scale={1000}
                onChange={backdrop => patch(c.id, { backdrop }, 'Background blur')}
              />
            )}
          </>
        )}
      </Section>
      <Keying c={c} />
      <Section title="Crop" collapsed reset={() => patch(c.id, { crop: undefined }, 'Reset crop', false)}>
        {(['left', 'right', 'top', 'bottom'] as const).map((key, n) => {
          const opposite = (['right', 'left', 'bottom', 'top'] as const)[n]
          return (
            <Slider
              key={key}
              label={key[0].toUpperCase() + key.slice(1)}
              max={0.98 - crop[opposite]}
              value={crop[key]}
              onChange={v => patch(c.id, { crop: { ...crop, [key]: v } }, 'Crop')}
            />
          )
        })}
      </Section>
      <Timing i={c} p={p} m={m} />
      {m.type === 'video' && c.freeze == null && (
        <div className="inspector-actions">
          <button
            className="secondary"
            onClick={() => {
              pause()
              set({ dialog: 'scenes' })
            }}
          >
            <Film size={14} />
            Detect scenes
          </button>
          {p.clips.some(v => v.id === c.id) && (
            <button className="secondary" onClick={() => freezeFrame(c.id)}>
              <Pause size={14} />
              Hold frame at playhead
            </button>
          )}
        </div>
      )}
    </>
  )
}
function AudioTab({ c, m, p, t }: { c: Clip; m: Asset; p: Project; t: Track }) {
  const alone = t.group === 'audio'
  if (!m.hasAudio || c.freeze != null)
    return (
      <div className="empty-state">
        <VolumeX size={28} />
        <strong>No clip audio</strong>
        <p>Add a soundtrack or record your own narration.</p>
        <button className="secondary" onClick={() => set({ panel: 'Audio' })}>
          Browse audio
        </button>
        <button className="ghost" onClick={() => set({ dialog: 'record' })}>
          Record voiceover
        </button>
      </div>
    )
  return (
    <>
      <Section
        title="Clip audio"
        reset={() => patch(c.id, { volume: 1, trimDb: 0, pan: 0, muted: false }, 'Reset audio', false)}
      >
        <div className="audio-card">
          <div className="audio-name">
            <AudioLines size={14} />
            <span>{m.name}</span>
            <IconButton
              icon={c.muted ? VolumeX : Volume2}
              size={16}
              tip={c.muted ? 'Unmute clip' : 'Mute clip'}
              onClick={() => patch(c.id, { muted: !c.muted }, 'Mute', false)}
            />
          </div>
          <Waveform
            m={m}
            from={c.in}
            to={c.out}
            gain={c.muted ? 0 : sourceGain(c)}
            levels={c.levels}
            fadeIn={c.fadeIn}
            fadeOut={c.fadeOut}
            fadeInRange={c.fadeInRange}
            fadeOutRange={c.fadeOutRange}
            speed={rate(c)}
          />
        </div>
        <Slider
          label="Volume"
          value={c.volume}
          max={2}
          onChange={volume => patch(c.id, { volume, muted: false }, 'Adjust volume')}
          reset={1}
        />
        <Slider
          label="Balance"
          value={c.pan || 0}
          min={-1}
          max={1}
          onChange={pan => patch(c.id, { pan }, 'Adjust balance')}
          reset={0}
          suffix=""
        />
        {c.trimDb != null && (
          <Slider
            label="Trim gain"
            min={-36}
            max={36}
            scale={1}
            suffix="dB"
            step={0.1}
            digits={1}
            value={c.trimDb}
            onChange={trimDb => patch(c.id, { trimDb }, 'Adjust trim gain')}
            reset={0}
          />
        )}
        <button
          className="secondary"
          onClick={() => {
            pause()
            set({ dialog: 'loudness' })
          }}
        >
          <AudioLines size={15} />
          Normalize audio
        </button>
        {!alone && (
          <button className="secondary" onClick={() => detach(c.id)}>
            <AudioLines size={15} />
            Detach audio
          </button>
        )}
      </Section>
      <Section title="Fades" reset={() => patch(c.id, { fadeIn: 0, fadeOut: 0 }, 'Reset fades', false)}>
        <Fades i={c} />
      </Section>
      <TonePanel c={c} />
      <GainControl c={c} m={m} t={t} />
      <Section title="Mixer">
        <Slider
          label="Track"
          value={t.volume ?? 1}
          max={2}
          onChange={volume => changeTrack(t.id, { volume })}
          reset={1}
        />
        <Slider
          label="Master"
          value={p.masterVolume ?? 1}
          max={2}
          onChange={v =>
            edit(
              'Master volume',
              p => {
                p.masterVolume = v
              },
              'master',
            )
          }
          reset={1}
        />
      </Section>
      {alone && <Timing i={c} p={p} m={m} />}
    </>
  )
}
function SpeedTab({ c, p, m }: { c: Clip; p: Project; m: Asset }) {
  const speed = rate(c)
  return (
    <>
      <Section title="Playback speed" reset={() => changeSpeed(c.id, 1)}>
        <div className="big-value">
          {round(speed, 2)}
          <span>×</span>
        </div>
        <Range
          label="Speed"
          value={speed}
          min={0.25}
          max={4}
          step={0.05}
          onChange={v => changeSpeed(c.id, v)}
        />
        <div className="speed-values">
          {[0.25, 0.5, 1, 1.5, 2, 4].map(v => (
            <button key={v} className={v === speed ? 'chosen' : ''} onClick={() => changeSpeed(c.id, v)}>
              {v}×
            </button>
          ))}
        </div>
        <Field label="Speed">
          <NumberField
            label="Speed multiplier"
            min={0.25}
            max={4}
            value={speed}
            digits={2}
            step={0.05}
            onChange={v => changeSpeed(c.id, v)}
            suffix="×"
          />
        </Field>
        <div className="speed-duration">
          <span>{round(c.out - c.in, 2)}s</span>
          <ArrowRight size={14} />
          <b>{round(lengthOf(c), 2)}s</b>
        </div>
        {m.hasAudio && <p className="hint">Audio pitch stays constant when you change speed.</p>}
      </Section>
      <Timing i={c} p={p} m={m} open />
    </>
  )
}
function ColorTab({ c }: { c: Clip }) {
  const sliders = [
    ['brightness', 'Brightness', 0, 2],
    ['contrast', 'Contrast', 0, 2],
    ['saturation', 'Saturation', 0, 2.5],
    ['hue', 'Hue', -180, 180],
    ['sepia', 'Sepia', 0, 1],
    ['vignette', 'Vignette', 0, 1],
    ['blur', 'Blur', 0, 0.04],
  ] as const
  return (
    <>
      <Scopes />
      <Section
        title="Color & light"
        reset={() => patch(c.id, { ...gradeDefaults, look: 'Original' }, 'Reset color', false)}
      >
        <Field label="Look">
          <Select
            aria-label="Color preset"
            value={c.look ?? 'Original'}
            onChange={e => {
              const v = looks.find(l => l.name === e.target.value)
              if (v) applyLook(c.id, v.name, v.grade)
            }}
          >
            {c.look === 'Custom' && <option value="Custom">Custom</option>}
            {looks.map(l => (
              <option key={l.name}>{l.name}</option>
            ))}
          </Select>
        </Field>
        {sliders.map(([k, label, min, max]) => (
          <Slider
            key={k}
            label={label}
            value={c[k] ?? gradeDefaults[k]}
            min={min}
            max={max}
            scale={k === 'hue' ? 1 : k === 'blur' ? 1000 : 100}
            step={k === 'hue' ? 1 : k === 'blur' ? 0.001 : 0.01}
            suffix={k === 'hue' ? '°' : k === 'blur' ? '' : '%'}
            reset={gradeDefaults[k]}
            onChange={v => patch(c.id, { [k]: v, look: 'Custom' }, 'Adjust ' + label.toLowerCase())}
          />
        ))}
      </Section>
    </>
  )
}
export function captionStyle(i: Title) {
  const {
    font,
    bold,
    italic,
    size,
    tracking,
    lineHeight,
    align,
    shadow,
    background,
    bgOpacity,
    color,
    stroke,
    strokeColor,
    x,
    y,
    padding,
    radius,
  } = i
  return {
    font,
    bold,
    italic,
    size,
    tracking,
    lineHeight,
    align,
    shadow,
    background,
    bgOpacity,
    color,
    stroke,
    strokeColor,
    x,
    y,
    padding,
    radius,
  }
}
function TitleTab({ i, p }: { i: Title; p: Project }) {
  const update = (values: Partial<Title>, coalesce = true) =>
    patch(i.id, values, i.shape ? 'Edit graphic' : 'Edit text', coalesce)
  const applyAll = () =>
    edit('Style all captions', p => {
      for (const t of p.titles) if (t.caption && !locked(t.id)) Object.assign(t, captionStyle(i))
    })
  return (
    <>
      {!i.shape ? (
        <Section
          title={i.caption ? 'Caption' : 'Text'}
          actions={
            <IconButton
              icon={TextCursorInput}
              tip="Edit on canvas"
              size={15}
              onClick={() => {
                pause()
                seek(i.start + lengthOf(i) / 2)
                set({ editing: i.id })
              }}
            />
          }
        >
          <textarea
            key={i.id}
            aria-label="Title text"
            dir="auto"
            maxLength={50000}
            className="title-contents"
            rows={3}
            spellCheck={false}
            value={i.text}
            onChange={e => update({ text: e.target.value })}
            onKeyDown={e => {
              if (e.key === 'Escape') e.currentTarget.blur()
            }}
          />
          <div className="font-select">
            <Select
              value={i.font || 'inter'}
              aria-label="Font family"
              onChange={e => update({ font: e.target.value }, false)}
            >
              {fonts.map(f => (
                <option value={f.id} key={f.id} style={{ fontFamily: family(f.id) }}>
                  {f.name}
                </option>
              ))}
            </Select>
            <NumberField
              label="Text height"
              min={1}
              max={p.height * 2}
              suffix="px"
              digits={0}
              value={i.size * p.height}
              onChange={n => update({ size: n / p.height })}
            />
          </div>
          <div className="format-row">
            <div className="mini-buttons">
              <IconButton
                tip="Bold"
                icon={Bold}
                active={!!i.bold}
                disabled={fontFor(i.font).bold === fontFor(i.font).normal}
                onClick={() => update({ bold: !i.bold }, false)}
                size={15}
              />
              <IconButton
                tip="Italic"
                icon={Italic}
                active={!!i.italic}
                onClick={() => update({ italic: !i.italic }, false)}
                size={15}
              />
            </div>
            <div className="mini-buttons">
              {(['left', 'center', 'right'] as const).map((v, j) => (
                <IconButton
                  key={v}
                  tip={'Align ' + v}
                  icon={[AlignLeft, AlignCenter, AlignRight][j]}
                  active={(i.align ?? 'center') === v}
                  onClick={() => update({ align: v }, false)}
                  size={15}
                />
              ))}
            </div>
          </div>
          <Field label="Color">
            <ColorField label="Text color" value={i.color} onChange={color => update({ color })} />
          </Field>
          <Slider
            label="Spacing"
            value={i.tracking || 0}
            min={-0.15}
            max={1}
            onChange={tracking => update({ tracking })}
            reset={0}
          />
          <Slider
            label="Line height"
            value={i.lineHeight ?? 1.45}
            min={0.8}
            max={3}
            onChange={lineHeight => update({ lineHeight })}
            reset={1.45}
          />
          {i.caption && (
            <button className="secondary" onClick={applyAll}>
              Apply style to all captions
            </button>
          )}
        </Section>
      ) : (
        <Section title="Graphic">
          <Field label="Fill">
            <ColorField label="Graphic color" value={i.color} onChange={color => update({ color })} />
          </Field>
          <Field label="Width">
            <NumberField
              label="Graphic width"
              min={1}
              max={p.width * 3}
              suffix="px"
              digits={0}
              value={(i.width ?? i.size) * p.height}
              onChange={v => update({ width: v / p.height })}
            />
          </Field>
          <Field label="Height">
            <NumberField
              label="Graphic height"
              min={1}
              max={p.height * 3}
              suffix="px"
              digits={0}
              value={i.size * p.height}
              onChange={v => update({ size: v / p.height })}
            />
          </Field>
          {i.shape === 'box' && (
            <Slider
              label="Corners"
              value={i.radius || 0}
              max={0.5}
              onChange={radius => update({ radius })}
            />
          )}
        </Section>
      )}
      <Section title="Style">
        {!i.shape && (
          <>
            <Field label="Background">
              <Toggle
                label="Text background"
                value={!!i.background}
                onChange={v => update({ background: v ? '#121214' : undefined }, false)}
              />
            </Field>
            {i.background && (
              <>
                <Field label="Fill">
                  <ColorField
                    label="Background color"
                    value={i.background}
                    onChange={background => update({ background })}
                  />
                </Field>
                <Slider
                  label="Opacity"
                  value={i.bgOpacity ?? 0.8}
                  onChange={bgOpacity => update({ bgOpacity })}
                />
                <Slider
                  label="Padding"
                  value={i.padding ?? 0.31}
                  max={1}
                  onChange={padding => update({ padding })}
                />
                <Slider
                  label="Corners"
                  value={i.radius ?? 0.14}
                  max={1}
                  onChange={radius => update({ radius })}
                />
              </>
            )}
          </>
        )}
        <Slider label="Shadow" value={i.shadow ?? 0} onChange={shadow => update({ shadow })} />
        <Slider
          label="Stroke"
          value={i.stroke ?? (['check', 'ring'].includes(i.shape ?? '') ? 0.08 : 0)}
          min={i.shape === 'check' || i.shape === 'ring' ? 0.01 : 0}
          max={0.25}
          onChange={stroke => update({ stroke })}
        />
        {!!i.stroke && i.shape !== 'ring' && i.shape !== 'check' && (
          <Field label="Outline">
            <ColorField
              label="Outline color"
              value={i.strokeColor || '#000000'}
              onChange={strokeColor => update({ strokeColor })}
            />
          </Field>
        )}
      </Section>
      <TransformSection i={i} p={p} compact />
    </>
  )
}
function MotionTab({ i, p }: { i: Title; p: Project }) {
  return (
    <>
      <Section title="Animation">
        <div className="animations">
          {(['none', 'rise', 'pop', 'slide', 'drift', 'type'] as const)
            .filter(a => a !== 'type' || !i.shape)
            .map(a => (
              <button
                key={a}
                onClick={() => {
                  patch(i.id, { animation: a }, 'Animate text', false)
                  pause()
                  seek(i.start + Math.min(0.18, lengthOf(i) / 2))
                }}
                className={(i.animation ?? 'none') === a ? 'chosen' : ''}
              >
                <span className={'ani-' + a}>Aa</span>
                {a === 'type' ? 'Typewriter' : a[0].toUpperCase() + a.slice(1)}
              </button>
            ))}
        </div>
        {i.animation && i.animation !== 'none' && i.animation !== 'drift' && (
          <Slider
            label="Duration"
            value={Math.min(i.animationDuration ?? 0.5, lengthOf(i))}
            max={lengthOf(i)}
            min={0.03}
            scale={1}
            suffix="s"
            digits={2}
            step={0.05}
            onChange={animationDuration => patch(i.id, { animationDuration }, 'Adjust animation')}
          />
        )}
      </Section>
      <Section title="Fades">
        <Fades i={i} />
      </Section>
      <TransformSection i={i} p={p} />
    </>
  )
}
export function ProjectSummary({ p }: { p: Project }) {
  return (
    <>
      <div className="inspector-label">Project details</div>
      <div className="inspector-scroll">
        <Section title="Canvas">
          <Field label="Name">
            <TextField
              label="Project name"
              value={p.name}
              onChange={v =>
                edit('Rename project', p => {
                  p.name = v
                })
              }
            />
          </Field>
          <Field label="Resolution">
            <span>
              {p.width} × {p.height}
            </span>
          </Field>
          <Field label="Frame rate">
            <span>{p.fps} fps</span>
          </Field>
          <Field label="Duration">
            <span className="mono">{timecode(duration(p), p.fps)}</span>
          </Field>
          <Field label="Background">
            <ColorField
              label="Canvas background"
              value={p.background || '#000000'}
              onChange={v =>
                edit(
                  'Canvas color',
                  p => {
                    p.background = v
                  },
                  'canvascolor',
                )
              }
            />
          </Field>
          <button className="secondary" onClick={() => set({ dialog: 'settings' })}>
            <SlidersHorizontal size={14} />
            Project settings
          </button>
        </Section>
        <Section title="Audio mixer">
          <Slider
            label="Master"
            value={p.masterVolume ?? 1}
            max={2}
            onChange={v =>
              edit(
                'Master volume',
                p => {
                  p.masterVolume = v
                },
                'master',
              )
            }
            reset={1}
          />
          {tracksOf(p)
            .filter(t => t.group !== 'titles')
            .map(t => (
              <Slider
                key={t.id}
                label={t.name}
                value={t.volume ?? 1}
                max={2}
                onChange={volume => changeTrack(t.id, { volume })}
                reset={1}
              />
            ))}
        </Section>
      </div>
    </>
  )
}
export function Inspector() {
  const p = useEditor(s => s.p),
    selected = useEditor(s => s.selection),
    cur = useEditor(s => s.inspector)
  const assets = useEditor(s => s.assets)
  const hit = findItem(p, selected.at(-1)),
    i = hit?.item
  const mixer = useEditor(s => s.mixer)
  if (mixer) return <Mixer />
  if (!i || !hit)
    return (
      <aside className="inspector">
        <ProjectSummary p={p} />
      </aside>
    )
  const m = !isTitle(i) ? assets[i.mediaId] : undefined
  const t = tracksOf(p).find(t => t.id === hit.track)!
  if (selected.length > 1) {
    const info = selectionDetails(p, selected)
    const sounds = info.items.filter(
      (v): v is Clip =>
        !isTitle(v) && v.freeze == null && assets[v.mediaId]?.hasAudio && !info.locked.has(v.id),
    )
    const soundIds = new Set(sounds.map(i => i.id))
    const volume = sounds.reduce((v, c) => v + c.volume, 0) / Math.max(1, sounds.length)
    const editSound = (values: Partial<Clip>) =>
      edit(
        'Adjust selected audio',
        draft => {
          for (const i of [...draft.clips, ...draft.audio, ...(draft.overlays || [])])
            if (soundIds.has(i.id)) Object.assign(i, values)
        },
        values.volume !== undefined ? 'selection-volume' + selected.join() : undefined,
      )
    return (
      <aside className="inspector">
        <div className="inspector-label">
          {selected.length} items {info.singleGroup ? 'grouped' : 'selected'}
        </div>
        <div className="inspector-scroll">
          <Section title="Selection">
            {info.canGroup && !info.singleGroup && (
              <button className="secondary" onClick={() => groupSelection()}>
                <Link2 size={15} />
                Group selected
              </button>
            )}
            {info.canUngroup && (
              <button className="secondary" onClick={() => groupSelection(true)}>
                <Unlink size={15} />
                Ungroup
              </button>
            )}
            {info.singleGroup && (
              <p className="hint">
                Move, split or duplicate the group together. Alt-click a clip to edit it individually.
              </p>
            )}
            {info.blocked && <p className="hint">Unlock the selected tracks to edit all items.</p>}
            <button className="secondary" onClick={duplicate}>
              <Plus size={15} />
              Duplicate selected
            </button>
            <button className="secondary" onClick={() => remove()}>
              <Trash2 size={15} />
              Delete selected
            </button>
            <button className="ghost" onClick={() => select([])}>
              Deselect all
            </button>
          </Section>
          {!!sounds.length && (
            <Section title="Audio">
              <Field label="Mute clips">
                <Toggle
                  label="Mute selected"
                  value={sounds.every(c => c.muted)}
                  onChange={v => editSound({ muted: v })}
                />
              </Field>
              <Slider
                label="Volume"
                min={0}
                max={2}
                value={volume}
                step={0.01}
                onChange={v => editSound({ volume: v })}
              />
              {sounds.some(c => Math.abs(c.volume - volume) > 0.0001) && (
                <p className="hint">
                  The slider shows the average. Moving it sets the same volume on all selected clips with
                  audio.
                </p>
              )}
            </Section>
          )}
        </div>
      </aside>
    )
  }
  const tabs = isTitle(i)
    ? [i.shape ? 'Graphic' : 'Text', 'Motion', 'Timing']
    : hit.group === 'audio'
      ? ['Audio', 'Speed']
      : m?.type === 'image' || i.freeze != null
        ? ['Video', 'Adjust']
        : ['Video', 'Audio', 'Speed', 'Adjust']
  const current = tabs.includes(cur) ? cur : tabs[0]
  return (
    <aside className="inspector" aria-label="Inspector">
      <Tabs current={current} tabs={tabs} change={v => set({ inspector: v })} />
      {t.locked && (
        <button className="lock-message" onClick={() => changeTrack(t.id, { locked: false })}>
          <Lock size={14} />
          Unlock track to edit
        </button>
      )}
      <div className="inspector-scroll" key={hit.group + current} inert={!!t.locked}>
        {isTitle(i) ? (
          current === 'Motion' ? (
            <MotionTab i={i} p={p} />
          ) : current === 'Timing' ? (
            <Timing i={i} p={p} open />
          ) : (
            <TitleTab i={i} p={p} />
          )
        ) : (
          m && (
            <>
              {current === 'Video' && <VideoTab c={i} p={p} m={m} />}
              {current === 'Audio' && <AudioTab c={i} p={p} m={m} t={t} />}
              {current === 'Speed' && <SpeedTab c={i} p={p} m={m} />}
              {current === 'Adjust' && <ColorTab c={i} />}
            </>
          )
        )}
      </div>
    </aside>
  )
}

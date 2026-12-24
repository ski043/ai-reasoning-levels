// Properties of the selection: titles, clips, sounds, transitions, or the
// project when nothing is selected.
import { useEffect, useState, type ReactNode } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, AudioLines, Bold, Diamond, Download, FlipHorizontal2, FlipVertical2, Italic, Pipette, RotateCcw,
  Trash2, CaseUpper, Scissors, CopyPlus, Copy, Snowflake, Drum,
} from 'lucide-react';
import type { AnimatableProp, AnimType, AudioClip, BlendMode, Clip, ColorAdjust, ProjectData, Title, TransitionType } from '../../shared/model.ts';
import { findRef, isLocked, removeKeyframe, setKeyframe, setSpeed, type ItemRef } from '../../shared/ops.ts';
import { clipDuration, formatTimecode, keyframeValue, speedOf } from '../../shared/time.ts';
import { FONTS, fontById } from '../../shared/fonts.ts';
import { FPS_PRESETS, MOTION_PRESETS, SIZE_PRESETS, TRANSITIONS } from '../../shared/presets.ts';
import { edit, get, setModal, useStore } from '../store.ts';
import {
  addTransitionsEverywhere, deleteSelection, detachSelectionAudio, duplicate, freezeFrame, markBeats, setTitleText, splitAtPlayhead,
} from '../actions.ts';
import { playback } from '../engine/preview.ts';
import { transport } from '../engine/transport.ts';
import { Button, ColorField, IconButton, NumberInput, Section, Segmented, Select, Slider, Toggle } from './controls.tsx';

// Every kind of item at once, for changes that apply to a whole selection. The
// colour and shadow fields differ between kinds, so they stay untyped here.
type AnyItem = Omit<Clip & AudioClip & Title, 'color' | 'shadow'> & { color?: any; shadow?: any };

function apply(ids: string[], label: string, change: (item: AnyItem, ref: ItemRef, p: ProjectData) => void, gesture?: string): void {
  edit(label, (p) => {
    for (const id of ids) {
      const ref = findRef(p, id);
      if (ref && !isLocked(p, ref)) change(ref.item as AnyItem, ref, p);
    }
  }, gesture ? { merge: gesture } : {});
}

/** The playhead within the item, following along while paused. */
function useLocalTime(item: { start: number }, duration: number): number {
  const fps = useStore((s) => s.data!.fps);
  const read = () => Math.round(Math.max(0, Math.min(duration, transport.now() - item.start)) * fps) / fps;
  const [time, setTime] = useState(read);
  useEffect(() => {
    setTime(read());
    return playback.onTime(() => !transport.playing && setTime(read()));
  }, [item.start, duration, fps]);
  return time;
}

interface Keyed {
  id: string;
  local: number;
  item: AnyItem;
  single: boolean;
}

/** Sets a property, or a keyframe at the playhead once the property has keyframes. */
function setAnimatable(k: Keyed, ids: string[], label: string, prop: AnimatableProp, value: number, gesture: string, base: (item: AnyItem, v: number) => void): void {
  apply(ids, label, (item, _ref, p) => {
    if (k.single && item.keyframes?.[prop]) setKeyframe(item, prop, k.local, value, p.fps);
    else base(item, value);
  }, gesture);
}

function KeyframeButton({ k, prop, value }: { k: Keyed; prop: AnimatableProp; value: number }) {
  const fps = useStore((s) => s.data!.fps);
  if (!k.single) return null;
  const frames = k.item.keyframes?.[prop];
  const here = frames?.some((f) => Math.abs(f.t - k.local) < 0.5 / fps);
  return (
    <button
      type="button"
      className={`kf-button ${frames ? 'has' : ''}`}
      title={here ? 'Remove keyframe' : 'Add keyframe at the playhead'}
      aria-label={`${here ? 'Remove' : 'Add'} ${prop} keyframe`}
      onClick={() =>
        apply([k.id], here ? 'Remove keyframe' : 'Add keyframe', (item, _r, p) => {
          if (here) {
            removeKeyframe(item, prop, k.local, p.fps);
            if (item.keyframes && !item.keyframes[prop]) delete item.keyframes[prop];
            if (item.keyframes && !Object.keys(item.keyframes).length) delete item.keyframes;
          } else setKeyframe(item, prop, k.local, value, p.fps);
        })
      }
    >
      <Diamond size={12} fill={here ? 'currentColor' : 'none'} />
    </button>
  );
}

const ANIMATIONS: { value: AnimType; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' }, { value: 'pop', label: 'Pop' }, { value: 'zoom', label: 'Zoom' },
  { value: 'blur', label: 'Blur' }, { value: 'slide-up', label: 'Slide up' }, { value: 'slide-down', label: 'Slide down' },
  { value: 'slide-left', label: 'Slide left' }, { value: 'slide-right', label: 'Slide right' }, { value: 'bounce', label: 'Bounce' },
  { value: 'wipe', label: 'Wipe' },
];

function AnimControls({ ids, item, text }: { ids: string[]; item: AnyItem; text: boolean }) {
  const options = text ? [...ANIMATIONS, { value: 'typewriter' as AnimType, label: 'Typewriter' }] : ANIMATIONS;
  return (
    <>
      {(['animIn', 'animOut'] as const).map((key) => (
        <div key={key} className="field">
          <Select
            inline
            label={key === 'animIn' ? 'Appear with' : 'Leave with'}
            value={item[key]?.type ?? 'none'}
            options={options}
            onChange={(type) =>
              apply(ids, 'Animation', (it) => {
                if (type === 'none') delete it[key];
                else it[key] = { type, duration: it[key]?.duration ?? (type === 'typewriter' ? 1.5 : 0.5) };
              })
            }
          />
          {item[key] && (
            <Slider label={`${key === 'animIn' ? 'Entry' : 'Exit'} length`} value={item[key]!.duration} min={0.1} max={4} step={0.05} digits={2} suffix="s" onChange={(v, g) => apply(ids, 'Animation length', (it) => void (it[key] && (it[key]!.duration = v)), g)} />
          )}
        </div>
      ))}
    </>
  );
}

function FadeControls({ ids, item, max, label = 'Fade' }: { ids: string[]; item: AnyItem; max: number; label?: string }) {
  return (
    <>
      <Slider label={`${label} in`} value={item.fadeIn ?? 0} min={0} max={Math.max(0.1, Math.min(10, max))} step={0.05} digits={2} suffix="s" reset={0} onChange={(v, g) => apply(ids, 'Fade in', (it) => void (it.fadeIn = v), g)} />
      <Slider label={`${label} out`} value={item.fadeOut ?? 0} min={0} max={Math.max(0.1, Math.min(10, max))} step={0.05} digits={2} suffix="s" reset={0} onChange={(v, g) => apply(ids, 'Fade out', (it) => void (it.fadeOut = v), g)} />
    </>
  );
}

// ---------------------------------------------------------------- title

function TitleInspector({ ids }: { ids: string[] }) {
  const data = useStore((s) => s.data)!;
  const item = findRef(data, ids[0])!.item as AnyItem;
  const duration = item.end - item.start;
  const local = useLocalTime(item, duration);
  const k: Keyed = { id: ids[0], local, item, single: ids.length === 1 };
  const kf = item.keyframes;
  const font = fontById(item.font);
  const isShape = !!item.shape;
  const x = keyframeValue(kf?.x, local, item.x);
  const y = keyframeValue(kf?.y, local, item.y);
  const rotation = keyframeValue(kf?.rotation, local, item.rotation ?? 0);
  const opacity = keyframeValue(kf?.opacity, local, item.opacity ?? 1);
  const scale = keyframeValue(kf?.scale, local, 1);

  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">
          {isShape ? 'Shape' : item.caption ? 'Caption' : ids.length > 1 ? `${ids.length} titles` : 'Title'}
          <small>{formatTimecode(duration, data.fps)}</small>
        </div>
        {!isShape && ids.length === 1 && (
          <textarea aria-label="Text" data-testid="title-text" rows={Math.min(4, Math.max(2, item.text.split('\n').length))} value={item.text} spellCheck={false} onChange={(e) => setTitleText(ids[0], e.target.value)} />
        )}
      </div>
      <div className="inspector-body">
        {!isShape && (
          <Section title="Text">
            <Select inline label="Font" value={font.id} options={FONTS.map((f) => ({ value: f.id, label: f.name }))} onChange={(v) => apply(ids, 'Font', (it) => {
              const next = fontById(v);
              it.font = v;
              it.weight = next.weights.reduce((best, w) => (Math.abs(w - (it.weight ?? 700)) < Math.abs(best - (it.weight ?? 700)) ? w : best), next.weights[0]);
              if (it.italic && !next.italics?.length) delete it.italic;
            })} />
            <Select inline label="Weight" value={item.weight ?? 700} options={font.weights.map((w) => ({ value: w, label: ({ 400: 'Regular', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' } as Record<number, string>)[w] ?? String(w) }))} onChange={(v) => apply(ids, 'Weight', (it) => void (it.weight = v))} />
            <div className="field-row">
              <span className="field-label">Style</span>
              <span className="field-tools">
                <IconButton icon={Bold} label="Bold" active={(item.weight ?? 700) >= 700} onClick={() => apply(ids, 'Bold', (it) => void (it.weight = (item.weight ?? 700) >= 700 ? font.weights[0] : font.weights.find((w) => w >= 700) ?? font.weights.at(-1)!))} />
                <IconButton icon={Italic} label="Italic" active={!!item.italic} disabled={!font.italics?.length} onClick={() => apply(ids, 'Italic', (it) => void (it.italic = !item.italic))} />
                <IconButton icon={CaseUpper} label="All capitals" active={!!item.uppercase} onClick={() => apply(ids, 'Capitals', (it) => void (it.uppercase = !item.uppercase))} />
                <span className="divider" />
                {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) => (
                  <IconButton key={align} icon={Icon} label={`Align ${align}`} active={(item.align ?? 'center') === align} onClick={() => apply(ids, 'Align', (it) => void (it.align = align))} />
                ))}
              </span>
            </div>
            <Slider label="Size" value={item.size} min={0.02} max={0.5} step={0.002} scale={100} digits={1} suffix="%" onChange={(v, g) => apply(ids, 'Text size', (it) => void (it.size = v), g)} />
            <ColorField label="Colour" value={item.color} onChange={(v, g) => apply(ids, 'Colour', (it) => void (it.color = v), g)} />
            <Toggle label="Gradient" value={!!item.color2} onChange={(on) => apply(ids, 'Gradient', (it) => (on ? void (it.color2 = '#ffb547') : void delete it.color2))} />
            {item.color2 && <ColorField label="Bottom colour" value={item.color2} onChange={(v, g) => apply(ids, 'Colour', (it) => void (it.color2 = v), g)} />}
            <Slider label="Letter spacing" value={item.letterSpacing ?? 0} min={-0.1} max={0.8} step={0.005} scale={100} suffix="%" reset={0} onChange={(v, g) => apply(ids, 'Letter spacing', (it) => void (it.letterSpacing = v), g)} />
            <Slider label="Line height" value={item.lineHeight ?? 1.2} min={0.8} max={2} step={0.05} digits={2} reset={1.2} onChange={(v, g) => apply(ids, 'Line height', (it) => void (it.lineHeight = v), g)} />
            <Slider label="Wrap width" value={item.maxWidth ?? 1} min={0.2} max={1} step={0.01} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Wrap width', (it) => void (it.maxWidth = v), g)} />
          </Section>
        )}
        {item.caption && (
          <Section title="Word highlight">
            <Segmented value={item.highlight?.style ?? 'none'} onChange={(style) => apply(ids, 'Highlight', (it) => {
              if (style === 'none') it.highlight = null;
              else it.highlight = { color: it.highlight?.color ?? '#ffd60a', style };
            })} options={[{ value: 'none', label: 'Off' }, { value: 'color', label: 'Colour' }, { value: 'box', label: 'Box' }, { value: 'grow', label: 'Grow' }, { value: 'reveal', label: 'Reveal' }]} />
            {item.highlight && <ColorField label="Highlight colour" value={item.highlight.color} onChange={(v, g) => apply(ids, 'Highlight colour', (it) => void (it.highlight && (it.highlight.color = v)), g)} />}
            <Button icon={CopyPlus} onClick={() => edit('Style all captions', (p) => {
              const { font: f, weight, italic, size, color, color2, stroke, shadow, box, uppercase, letterSpacing, highlight, x: cx, y: cy, maxWidth, lineHeight } = item;
              for (const t of p.titles) if (t.caption) Object.assign(t, structuredClone({ font: f, weight, italic, size, color, color2, stroke, shadow, box, uppercase, letterSpacing, highlight, x: cx, y: cy, maxWidth, lineHeight }));
            })}>
              Use this style on all captions
            </Button>
          </Section>
        )}
        {isShape && (
          <Section title="Shape">
            <Toggle label="Fill" value={!!item.shape!.fill} onChange={(on) => apply(ids, 'Fill', (it) => void (it.shape!.fill = on ? '#ff7a45' : null))} />
            {item.shape!.fill && <ColorField label="Fill colour" opacity value={item.shape!.fill} onChange={(v, g) => apply(ids, 'Fill colour', (it) => void (it.shape!.fill = v), g)} />}
            <Toggle label="Outline" value={!!item.shape!.stroke} onChange={(on) => apply(ids, 'Outline', (it) => {
              it.shape!.stroke = on ? '#ffffff' : null;
              if (on && !it.shape!.strokeWidth) it.shape!.strokeWidth = 0.008;
            })} />
            {item.shape!.stroke && (
              <>
                <ColorField label="Outline colour" opacity value={item.shape!.stroke} onChange={(v, g) => apply(ids, 'Outline colour', (it) => void (it.shape!.stroke = v), g)} />
                <Slider label="Outline width" value={item.shape!.strokeWidth} min={0.001} max={0.05} step={0.001} scale={1000} onChange={(v, g) => apply(ids, 'Outline width', (it) => void (it.shape!.strokeWidth = v), g)} />
              </>
            )}
            <Slider label="Width" value={item.shape!.width} min={0.01} max={1.2} step={0.005} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Width', (it) => void (it.shape!.width = v), g)} />
            <Slider label="Height" value={item.shape!.height} min={0.005} max={1.2} step={0.005} scale={100} digits={1} suffix="%" onChange={(v, g) => apply(ids, 'Height', (it) => void (it.shape!.height = v), g)} />
            {(item.shape!.type === 'rect' || item.shape!.type === 'progress') && (
              <Slider label="Round corners" value={item.shape!.radius ?? 0} min={0} max={0.5} step={0.01} scale={200} suffix="%" onChange={(v, g) => apply(ids, 'Corners', (it) => void (it.shape!.radius = v), g)} />
            )}
          </Section>
        )}
        {!isShape && (
          <Section title="Outline, shadow, box" open={false}>
            <Toggle label="Outline" value={!!item.stroke} onChange={(on) => apply(ids, 'Outline', (it) => void (it.stroke = on ? { color: '#111111', width: 0.08 } : null))} />
            {item.stroke && (
              <>
                <ColorField label="Outline colour" value={item.stroke.color} onChange={(v, g) => apply(ids, 'Outline colour', (it) => void (it.stroke && (it.stroke.color = v)), g)} />
                <Slider label="Outline width" value={item.stroke.width} min={0.01} max={0.25} step={0.005} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Outline width', (it) => void (it.stroke && (it.stroke.width = v)), g)} />
              </>
            )}
            <Toggle label="Shadow" value={!!item.shadow} onChange={(on) => apply(ids, 'Shadow', (it) => void (it.shadow = on ? { color: 'rgba(0,0,0,0.55)', blur: 0.15, x: 0, y: 0.05 } : null))} />
            {item.shadow && typeof item.shadow === 'object' && (
              <>
                <ColorField label="Shadow colour" opacity value={(item.shadow as Title['shadow'])!.color} onChange={(v, g) => apply(ids, 'Shadow colour', (it) => void ((it.shadow as Title['shadow'])!.color = v), g)} />
                <Slider label="Softness" value={(item.shadow as Title['shadow'])!.blur} min={0} max={1} step={0.01} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Shadow softness', (it) => void ((it.shadow as Title['shadow'])!.blur = v), g)} />
                <Slider label="Distance" value={(item.shadow as Title['shadow'])!.y} min={-0.3} max={0.3} step={0.005} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Shadow distance', (it) => void ((it.shadow as Title['shadow'])!.y = v), g)} />
              </>
            )}
            <Toggle label="Background box" value={!!item.box} onChange={(on) => apply(ids, 'Box', (it) => void (it.box = on ? { color: 'rgba(0,0,0,0.66)', padding: 0.35, radius: 0.2 } : null))} />
            {item.box && (
              <>
                <ColorField label="Box colour" opacity value={item.box.color} onChange={(v, g) => apply(ids, 'Box colour', (it) => void (it.box && (it.box.color = v)), g)} />
                <Slider label="Padding" value={item.box.padding} min={0} max={1.5} step={0.02} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Box padding', (it) => void (it.box && (it.box.padding = v)), g)} />
                <Slider label="Corners" value={item.box.radius} min={0} max={1} step={0.02} scale={100} suffix="%" onChange={(v, g) => apply(ids, 'Box corners', (it) => void (it.box && (it.box.radius = v)), g)} />
                <Toggle label="One box per line" value={!!item.box.perLine} onChange={(on) => apply(ids, 'Box', (it) => void (it.box && (it.box.perLine = on)))} />
              </>
            )}
          </Section>
        )}
        <Section title="Position">
          <Slider label="Horizontal" value={x} min={-0.2} max={1.2} step={0.001} scale={100} digits={1} suffix="%" reset={0.5} keyframe={<KeyframeButton k={k} prop="x" value={x} />} onChange={(v, g) => setAnimatable(k, ids, 'Move', 'x', v, g, (it, n) => void (it.x = n))} />
          <Slider label="Vertical" value={y} min={-0.2} max={1.2} step={0.001} scale={100} digits={1} suffix="%" reset={0.5} keyframe={<KeyframeButton k={k} prop="y" value={y} />} onChange={(v, g) => setAnimatable(k, ids, 'Move', 'y', v, g, (it, n) => void (it.y = n))} />
          <Slider label="Scale" value={scale} min={0.1} max={4} step={0.01} scale={100} suffix="%" reset={1} keyframe={<KeyframeButton k={k} prop="scale" value={scale} />} onChange={(v, g) => setAnimatable(k, ids, 'Scale', 'scale', v, g, (it, n) => void setKeyframe(it, 'scale', 0, n, data.fps))} />
          <Slider label="Rotation" value={rotation} min={-180} max={180} step={0.5} digits={1} suffix="°" reset={0} keyframe={<KeyframeButton k={k} prop="rotation" value={rotation} />} onChange={(v, g) => setAnimatable(k, ids, 'Rotate', 'rotation', v, g, (it, n) => void (it.rotation = n))} />
          <Slider label="Opacity" value={opacity} min={0} max={1} scale={100} suffix="%" reset={1} keyframe={<KeyframeButton k={k} prop="opacity" value={opacity} />} onChange={(v, g) => setAnimatable(k, ids, 'Opacity', 'opacity', v, g, (it, n) => void (it.opacity = n))} />
          <div className="button-row">
            {([['Top', 0.12], ['Middle', 0.5], ['Bottom', 0.86]] as const).map(([name, value]) => (
              <Button key={name} onClick={() => apply(ids, 'Move', (it) => {
                it.x = 0.5;
                it.y = value;
              })}>{name}</Button>
            ))}
          </div>
        </Section>
        <Section title="Animation">
          <AnimControls ids={ids} item={item} text={!isShape} />
          <FadeControls ids={ids} item={item} max={duration} />
        </Section>
        <Section title="Timing" open={false}>
          <Timing ids={ids} item={item} />
        </Section>
      </div>
      <Actions />
    </>
  );
}

function Timing({ ids, item }: { ids: string[]; item: AnyItem }) {
  const fps = useStore((s) => s.data!.fps);
  const title = 'end' in item && 'text' in item;
  const duration = title ? item.end - item.start : clipDuration(item);
  return (
    <>
      <div className="field-row">
        <span className="field-label">Starts at</span>
        <NumberInput label="Start" value={item.start} step={1 / fps} min={0} digits={2} suffix="s" onCommit={(v) => apply(ids, 'Move', (it) => {
          if (title) it.end = v + (it.end - it.start);
          it.start = v;
        })} />
      </div>
      <div className="field-row">
        <span className="field-label">Lasts</span>
        {title ? (
          <NumberInput label="Duration" value={duration} step={1 / fps} min={1 / fps} digits={2} suffix="s" onCommit={(v) => apply(ids, 'Duration', (it) => void (it.end = it.start + v))} />
        ) : (
          <span>{duration.toFixed(2)} s</span>
        )}
      </div>
    </>
  );
}

function Actions() {
  return (
    <div className="inspector-header" style={{ borderTop: '1px solid var(--line)', borderBottom: 0 }}>
      <div className="button-row">
        <Button icon={Scissors} onClick={splitAtPlayhead}>Split</Button>
        <Button icon={Copy} onClick={duplicate}>Duplicate</Button>
        <Button icon={Trash2} variant="danger" onClick={() => deleteSelection()}>Delete</Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- sound

function SoundControls({ ids, item, isAudio }: { ids: string[]; item: AnyItem; isAudio: boolean }) {
  const duration = clipDuration(item);
  const local = useLocalTime(item, duration);
  const k: Keyed = { id: ids[0], local, item, single: ids.length === 1 };
  const volume = keyframeValue(item.keyframes?.volume, local, item.volume);
  return (
    <>
      <Slider label="Volume" value={volume} min={0} max={2} step={0.01} scale={100} suffix="%" reset={1} keyframe={<KeyframeButton k={k} prop="volume" value={volume} />} onChange={(v, g) => setAnimatable(k, ids, 'Volume', 'volume', v, g, (it, n) => {
        it.volume = n;
        delete it.muted;
      })} />
      <Toggle label="Mute" value={!!item.muted} onChange={(on) => apply(ids, 'Mute', (it) => (on ? void (it.muted = true) : void delete it.muted))} />
      <FadeControls ids={ids} item={item} max={duration} label="Fade" />
      <Slider label="Left / right" value={item.pan ?? 0} min={-1} max={1} step={0.05} scale={100} reset={0} onChange={(v, g) => apply(ids, 'Pan', (it) => (v ? void (it.pan = v) : void delete it.pan), g)} />
      <Toggle label="Match loudness" hint="Brings quiet and loud recordings to the same level" value={!!item.normalize} onChange={(on) => apply(ids, 'Loudness', (it) => (on ? void (it.normalize = true) : void delete it.normalize))} />
      <Toggle label="Reduce noise" hint="Removes hiss and hum" value={!!item.denoise} onChange={(on) => apply(ids, 'Noise reduction', (it) => (on ? void (it.denoise = true) : void delete it.denoise))} />
      <Toggle label="Enhance voice" hint="Clearer, fuller speech" value={!!item.voice} onChange={(on) => apply(ids, 'Voice enhance', (it) => (on ? void (it.voice = true) : void delete it.voice))} />
      {isAudio && <Toggle label="Duck under speech" hint="Gets quieter while somebody talks" value={!!item.duck} onChange={(on) => apply(ids, 'Ducking', (it) => (on ? void (it.duck = true) : void delete it.duck))} />}
      {isAudio && ids.length === 1 && <Button icon={Drum} onClick={() => void markBeats(ids[0])}>Mark the beat</Button>}
    </>
  );
}

function SpeedControls({ ids, item, video }: { ids: string[]; item: AnyItem; video: boolean }) {
  const speed = speedOf(item);
  const change = (v: number, gesture?: string) =>
    apply(ids, 'Speed', (it, ref, p) => setSpeed(p, ref.item.id, v, get().prefs.magnetic), gesture);
  return (
    <>
      <Slider label="Speed" value={Math.log2(speed)} min={-3} max={3} step={0.01} onChange={(v, g) => change(Math.round(2 ** v * 100) / 100, g)} />
      <div className="field-row">
        <span className="field-label">Times normal speed</span>
        <NumberInput label="Speed factor" value={speed} step={0.05} min={0.05} max={20} digits={2} suffix="×" onCommit={(v) => change(v)} />
      </div>
      <div className="button-row">
        {[0.25, 0.5, 1, 2, 4].map((v) => (
          <Button key={v} variant={speed === v ? 'primary' : 'secondary'} onClick={() => change(v)}>{`${v}×`}</Button>
        ))}
      </div>
      <p className="panel-note">Now lasts {clipDuration(item).toFixed(2)} s.</p>
      <Toggle label="Play backwards" value={!!item.reversed} onChange={(on) => apply(ids, 'Reverse', (it) => (on ? void (it.reversed = true) : void delete it.reversed))} />
      {video && <Toggle label="Keep pitch" hint="Voices stay natural when faster or slower" value={item.preservePitch !== false} onChange={(on) => apply(ids, 'Pitch', (it) => (on ? void delete it.preservePitch : void (it.preservePitch = false)))} />}
      {!video && <Toggle label="Keep pitch" value={item.preservePitch !== false} onChange={(on) => apply(ids, 'Pitch', (it) => (on ? void delete it.preservePitch : void (it.preservePitch = false)))} />}
    </>
  );
}

// ---------------------------------------------------------------- clips

const BLENDS: { value: BlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' }, { value: 'screen', label: 'Screen' }, { value: 'multiply', label: 'Multiply' }, { value: 'overlay', label: 'Overlay' },
  { value: 'add', label: 'Add' }, { value: 'lighten', label: 'Lighten' }, { value: 'darken', label: 'Darken' }, { value: 'soft-light', label: 'Soft light' },
  { value: 'difference', label: 'Difference' },
];

const COLOR_SLIDERS: { key: keyof ColorAdjust; label: string; min: number; max: number; scale: number }[] = [
  { key: 'exposure', label: 'Exposure', min: -1, max: 1, scale: 100 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1, scale: 100 },
  { key: 'highlights', label: 'Highlights', min: -1, max: 1, scale: 100 },
  { key: 'shadows', label: 'Shadows', min: -1, max: 1, scale: 100 },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1, scale: 100 },
  { key: 'temperature', label: 'Warmth', min: -1, max: 1, scale: 100 },
  { key: 'tint', label: 'Tint', min: -1, max: 1, scale: 100 },
  { key: 'hue', label: 'Hue', min: -180, max: 180, scale: 1 },
  { key: 'sharpen', label: 'Sharpen', min: 0, max: 1, scale: 100 },
  { key: 'blur', label: 'Blur', min: 0, max: 1, scale: 100 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 1, scale: 100 },
];

function setColor(ids: string[], key: keyof ColorAdjust, v: number, gesture: string): void {
  apply(ids, 'Colour', (it) => {
    const color = { ...(it.color as unknown as ColorAdjust | undefined), [key]: v } as ColorAdjust;
    if (!v) delete color[key];
    if (Object.keys(color).length) (it as unknown as Clip).color = color;
    else delete (it as unknown as Clip).color;
  }, gesture);
}

type ClipTab = 'video' | 'color' | 'audio' | 'speed' | 'animate';

function ClipInspector({ ids }: { ids: string[] }) {
  const data = useStore((s) => s.data)!;
  const media = useStore((s) => s.media);
  const [tab, setTab] = useState<ClipTab>(() => (localStorage.getItem('cutwright:clip-tab') as ClipTab) || 'video');
  const ref = findRef(data, ids[0])!;
  const item = ref.item as AnyItem;
  const clip = ref.item as Clip;
  const m = media[item.mediaId];
  const duration = clipDuration(item);
  const local = useLocalTime(item, duration);
  const k: Keyed = { id: ids[0], local, item, single: ids.length === 1 };
  const kf = item.keyframes;
  const transform = clip.transform ?? { x: 0, y: 0, scale: 1, rotation: 0 };
  const x = keyframeValue(kf?.x, local, transform.x);
  const y = keyframeValue(kf?.y, local, transform.y);
  const scale = keyframeValue(kf?.scale, local, transform.scale);
  const rotation = keyframeValue(kf?.rotation, local, transform.rotation);
  const opacity = keyframeValue(kf?.opacity, local, clip.opacity ?? 1);
  const tabs: { value: ClipTab; label: string }[] = [
    { value: 'video', label: 'Picture' },
    { value: 'color', label: 'Colour' },
    ...(m?.hasAudio ? [{ value: 'audio' as const, label: 'Sound' }] : []),
    ...(m?.type !== 'image' ? [{ value: 'speed' as const, label: 'Speed' }] : []),
    { value: 'animate', label: 'Motion' },
  ];
  const current = tabs.some((t) => t.value === tab) ? tab : 'video';

  const setTransform = (prop: 'x' | 'y' | 'scale' | 'rotation', v: number, g: string, label: string) =>
    setAnimatable(k, ids, label, prop, v, g, (it, n) => {
      const c = it as unknown as Clip;
      (c.transform ??= { x: 0, y: 0, scale: 1, rotation: 0 })[prop] = n;
    });

  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{ids.length > 1 ? `${ids.length} clips` : (item.name ?? m?.name ?? 'Clip')}</span>
          <small>{formatTimecode(duration, data.fps)}</small>
        </div>
        <Segmented
          value={current}
          onChange={(v) => {
            setTab(v);
            localStorage.setItem('cutwright:clip-tab', v);
          }}
          options={tabs}
        />
      </div>
      <div className="inspector-body">
        {current === 'video' && (
          <>
            <Section title="Size and position">
              <Segmented value={clip.fit ?? 'contain'} onChange={(v) => apply(ids, 'Fit', (it) => (v === 'contain' ? void delete (it as unknown as Clip).fit : void ((it as unknown as Clip).fit = v)))} options={[{ value: 'contain', label: 'Fit' }, { value: 'cover', label: 'Fill frame' }]} />
              <Slider label="Scale" value={scale} min={0.05} max={4} step={0.005} scale={100} suffix="%" reset={1} keyframe={<KeyframeButton k={k} prop="scale" value={scale} />} onChange={(v, g) => setTransform('scale', v, g, 'Scale')} />
              <Slider label="Horizontal" value={x} min={-1} max={1} step={0.002} scale={100} digits={1} suffix="%" reset={0} keyframe={<KeyframeButton k={k} prop="x" value={x} />} onChange={(v, g) => setTransform('x', v, g, 'Move')} />
              <Slider label="Vertical" value={y} min={-1} max={1} step={0.002} scale={100} digits={1} suffix="%" reset={0} keyframe={<KeyframeButton k={k} prop="y" value={y} />} onChange={(v, g) => setTransform('y', v, g, 'Move')} />
              <Slider label="Rotation" value={rotation} min={-180} max={180} step={0.5} digits={1} suffix="°" reset={0} keyframe={<KeyframeButton k={k} prop="rotation" value={rotation} />} onChange={(v, g) => setTransform('rotation', v, g, 'Rotate')} />
              <div className="button-row">
                <Button icon={FlipVertical2} onClick={() => apply(ids, 'Flip', (it) => {
                  const t = ((it as unknown as Clip).transform ??= { x: 0, y: 0, scale: 1, rotation: 0 });
                  t.flipH = !t.flipH;
                })}>Mirror</Button>
                <Button icon={FlipHorizontal2} onClick={() => apply(ids, 'Flip', (it) => {
                  const t = ((it as unknown as Clip).transform ??= { x: 0, y: 0, scale: 1, rotation: 0 });
                  t.flipV = !t.flipV;
                })}>Flip</Button>
                <Button icon={RotateCcw} onClick={() => apply(ids, 'Reset picture', (it) => {
                  const c = it as unknown as Clip;
                  delete c.transform;
                  delete c.fit;
                  delete c.crop;
                  if (c.keyframes) (delete c.keyframes.x, delete c.keyframes.y, delete c.keyframes.scale, delete c.keyframes.rotation);
                })}>Reset</Button>
              </div>
              {ref.kind === 'overlay' && (
                <>
                  <span className="field-label">Place as picture in picture</span>
                  <div className="button-row">
                    {([['↖', -0.3, -0.3], ['↗', 0.3, -0.3], ['↙', -0.3, 0.3], ['↘', 0.3, 0.3]] as const).map(([label, px, py]) => (
                      <Button key={label} onClick={() => apply(ids, 'Picture in picture', (it) => {
                        const c = it as unknown as Clip;
                        c.transform = { ...(c.transform ?? { rotation: 0 }), x: px, y: py, scale: 0.34 } as Clip['transform'];
                      })}>{label}</Button>
                    ))}
                  </div>
                </>
              )}
              {ref.kind === 'clip' && <Toggle label="Blurred background" hint="Fills empty borders with a soft copy of the picture" value={clip.backdrop === 'blur'} onChange={(on) => apply(ids, 'Background', (it) => (on ? void ((it as unknown as Clip).backdrop = 'blur') : void delete (it as unknown as Clip).backdrop))} />}
            </Section>
            <Section title="Crop" open={false}>
              {(['left', 'right', 'top', 'bottom'] as const).map((side) => (
                <Slider key={side} label={side[0].toUpperCase() + side.slice(1)} value={clip.crop?.[side] ?? 0} min={0} max={0.45} step={0.005} scale={100} suffix="%" reset={0} onChange={(v, g) => apply(ids, 'Crop', (it) => {
                  const c = it as unknown as Clip;
                  const crop = (c.crop ??= { left: 0, top: 0, right: 0, bottom: 0 });
                  crop[side] = v;
                  if (!crop.left && !crop.top && !crop.right && !crop.bottom) delete c.crop;
                }, g)} />
              ))}
            </Section>
            <Section title="Frame and blending" open={false}>
              <Slider label="Opacity" value={opacity} min={0} max={1} scale={100} suffix="%" reset={1} keyframe={<KeyframeButton k={k} prop="opacity" value={opacity} />} onChange={(v, g) => setAnimatable(k, ids, 'Opacity', 'opacity', v, g, (it, n) => void ((it as unknown as Clip).opacity = n))} />
              <Slider label="Round corners" value={clip.radius ?? 0} min={0} max={0.5} step={0.01} scale={200} suffix="%" reset={0} onChange={(v, g) => apply(ids, 'Corners', (it) => void ((it as unknown as Clip).radius = v), g)} />
              <Slider label="Border" value={clip.border?.width ?? 0} min={0} max={0.04} step={0.001} scale={1000} reset={0} onChange={(v, g) => apply(ids, 'Border', (it) => {
                const c = it as unknown as Clip;
                if (v > 0) c.border = { color: c.border?.color ?? '#ffffff', width: v };
                else delete c.border;
              }, g)} />
              {clip.border && <ColorField label="Border colour" value={clip.border.color} onChange={(v, g) => apply(ids, 'Border colour', (it) => void ((it as unknown as Clip).border!.color = v), g)} />}
              <Slider label="Shadow" value={clip.shadow as unknown as number ?? 0} min={0} max={1} scale={100} suffix="%" reset={0} onChange={(v, g) => apply(ids, 'Shadow', (it) => (v ? void ((it as unknown as Clip).shadow = v) : void delete (it as unknown as Clip).shadow), g)} />
              <Select inline label="Blend" value={clip.blend ?? 'normal'} options={BLENDS} onChange={(v) => apply(ids, 'Blend', (it) => (v === 'normal' ? void delete (it as unknown as Clip).blend : void ((it as unknown as Clip).blend = v)))} />
            </Section>
          </>
        )}
        {current === 'color' && (
          <>
            <Section title="Adjust">
              {COLOR_SLIDERS.map((s) => (
                <Slider key={s.key} label={s.label} value={clip.color?.[s.key] ?? 0} min={s.min} max={s.max} step={s.scale === 1 ? 1 : 0.01} scale={s.scale} reset={0} onChange={(v, g) => setColor(ids, s.key, v, g)} />
              ))}
              <Button icon={RotateCcw} onClick={() => apply(ids, 'Reset colour', (it) => void delete (it as unknown as Clip).color)}>Reset all</Button>
            </Section>
            <Section title="Green screen" open={!!clip.chroma}>
              <Toggle label="Remove a background colour" value={!!clip.chroma} onChange={(on) => apply(ids, 'Green screen', (it) => (on ? void ((it as unknown as Clip).chroma = { color: '#00d040', similarity: 0.4, smoothness: 0.12, spill: 0.5 }) : void delete (it as unknown as Clip).chroma))} />
              {clip.chroma && (
                <>
                  <ColorField label="Colour to remove" value={clip.chroma.color} onChange={(v, g) => apply(ids, 'Key colour', (it) => void ((it as unknown as Clip).chroma!.color = v), g)} />
                  {'EyeDropper' in window && (
                    <Button icon={Pipette} onClick={() => {
                      const Picker = (window as unknown as { EyeDropper: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
                      void new Picker().open().then((r) => apply(ids, 'Key colour', (it) => void ((it as unknown as Clip).chroma!.color = r.sRGBHex)), () => {});
                    }}>Pick from the picture</Button>
                  )}
                  <Slider label="Strength" value={clip.chroma.similarity} min={0} max={1} scale={100} onChange={(v, g) => apply(ids, 'Key strength', (it) => void ((it as unknown as Clip).chroma!.similarity = v), g)} />
                  <Slider label="Soft edge" value={clip.chroma.smoothness} min={0} max={1} scale={100} onChange={(v, g) => apply(ids, 'Key edge', (it) => void ((it as unknown as Clip).chroma!.smoothness = v), g)} />
                  <Slider label="Remove colour spill" value={clip.chroma.spill} min={0} max={1} scale={100} onChange={(v, g) => apply(ids, 'Spill', (it) => void ((it as unknown as Clip).chroma!.spill = v), g)} />
                </>
              )}
            </Section>
          </>
        )}
        {current === 'audio' && (
          <Section title="Sound">
            <SoundControls ids={ids} item={item} isAudio={false} />
            <Button icon={AudioLines} onClick={detachSelectionAudio}>Detach sound to its own track</Button>
          </Section>
        )}
        {current === 'speed' && (
          <Section title="Speed">
            <SpeedControls ids={ids} item={item} video />
            {ref.kind === 'clip' && m?.type === 'video' && <Button icon={Snowflake} onClick={() => void freezeFrame()}>Freeze frame at playhead</Button>}
          </Section>
        )}
        {current === 'animate' && (
          <>
            <Section title="Camera moves">
              <div className="button-row">
                {MOTION_PRESETS.map((preset) => (
                  <Button key={preset.id} onClick={() => apply(ids, preset.name, (it) => {
                    const c = it as unknown as Clip;
                    const moves = preset.make(clipDuration(c));
                    const rest = { ...c.keyframes };
                    delete rest.x;
                    delete rest.y;
                    delete rest.scale;
                    c.keyframes = { ...rest, ...moves };
                  })}>{preset.name}</Button>
                ))}
              </div>
              {kf && (
                <Button variant="danger" onClick={() => apply(ids, 'Remove keyframes', (it) => void delete it.keyframes)}>Remove all keyframes</Button>
              )}
              <p className="panel-note">For your own moves, press the diamond next to a property, move the playhead and change it again.</p>
            </Section>
            <Section title="Animation">
              <AnimControls ids={ids} item={item} text={false} />
              <FadeControls ids={ids} item={item} max={duration} />
            </Section>
          </>
        )}
        <Section title="Timing" open={false}>
          <Timing ids={ids} item={item} />
        </Section>
      </div>
      <Actions />
    </>
  );
}

function AudioInspector({ ids }: { ids: string[] }) {
  const data = useStore((s) => s.data)!;
  const media = useStore((s) => s.media);
  const item = findRef(data, ids[0])!.item as AnyItem;
  const m = media[item.mediaId];
  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{ids.length > 1 ? `${ids.length} sounds` : (item.name ?? m?.name ?? 'Sound')}</span>
          <small>{formatTimecode(clipDuration(item), data.fps)}</small>
        </div>
      </div>
      <div className="inspector-body">
        <Section title="Sound">
          <SoundControls ids={ids} item={item} isAudio />
          <Toggle label="This is music" hint="Music stays in place when you cut, and can be ducked" value={item.tag === 'music'} onChange={(on) => apply(ids, 'Music', (it) => (on ? void (it.tag = 'music') : void delete it.tag))} />
        </Section>
        <Section title="Speed" open={false}>
          <SpeedControls ids={ids} item={item} video={false} />
        </Section>
        <Section title="Timing" open={false}>
          <Timing ids={ids} item={item} />
        </Section>
      </div>
      <Actions />
    </>
  );
}

// ---------------------------------------------------------------- others

function TransitionInspector({ id }: { id: string }) {
  const clip = useStore((s) => s.data!.clips.find((c) => c.id === id));
  const t = clip?.transition;
  if (!t) return <ProjectInspector />;
  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">Transition</div>
      </div>
      <div className="inspector-body">
        <Section title="Transition">
          <Select inline label="Style" value={t.type} options={TRANSITIONS.map((x) => ({ value: x.type, label: x.name }))} onChange={(v: TransitionType) => edit('Transition', (p) => void (p.clips.find((c) => c.id === id)!.transition!.type = v))} />
          <Slider label="Length" value={t.duration} min={0.1} max={3} step={0.05} digits={2} suffix="s" onChange={(v, g) => edit('Transition length', (p) => void (p.clips.find((c) => c.id === id)!.transition!.duration = v), { merge: g })} />
          <Button icon={CopyPlus} onClick={() => addTransitionsEverywhere(t.type, t.duration)}>Use on every cut</Button>
          <Button icon={Trash2} variant="danger" onClick={() => deleteSelection()}>Remove transition</Button>
        </Section>
      </div>
    </>
  );
}

function ProjectInspector() {
  const data = useStore((s) => s.data)!;
  const size = SIZE_PRESETS.find((p) => p.width === data.width && p.height === data.height);
  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">Project</div>
      </div>
      <div className="inspector-body">
        <Section title="Format">
          <Select inline label="Frame" value={size?.id ?? 'custom'} options={[...SIZE_PRESETS.map((p) => ({ value: p.id, label: `${p.name} · ${p.width}×${p.height}` })), ...(size ? [] : [{ value: 'custom', label: `Custom ${data.width}×${data.height}` }])]} onChange={(v) => {
            const p = SIZE_PRESETS.find((x) => x.id === v);
            if (p) edit('Frame size', (d) => {
              d.width = p.width;
              d.height = p.height;
              d.formatChosen = true;
            });
          }} />
          <Select inline label="Frame rate" value={data.fps} options={[...new Set([...FPS_PRESETS, data.fps])].sort((a, b) => a - b).map((f) => ({ value: f, label: `${f} fps` }))} onChange={(v) => edit('Frame rate', (d) => void Object.assign(d, { fps: v, formatChosen: true }))} />
          <ColorField label="Background" value={data.background ?? '#000000'} onChange={(v, g) => edit('Background', (d) => (v === '#000000' ? void delete d.background : void (d.background = v)), { merge: g })} />
          <Slider label="Overall volume" value={data.master?.volume ?? 1} min={0} max={2} scale={100} suffix="%" reset={1} onChange={(v, g) => edit('Overall volume', (d) => (v === 1 ? void delete d.master : void (d.master = { volume: v })), { merge: g })} />
          <Button icon={Download} variant="primary" onClick={() => setModal({ type: 'export' })}>Export video</Button>
        </Section>
        <Section title="Tips">
          <p className="panel-note">Select something to change it. Press <kbd>S</kbd> to split at the playhead, <kbd>Space</kbd> to play, and <kbd>?</kbd> for every shortcut.</p>
        </Section>
      </div>
    </>
  );
}

function MultiInspector({ ids }: { ids: string[] }) {
  return (
    <>
      <div className="inspector-header">
        <div className="inspector-title">{ids.length} items</div>
      </div>
      <div className="inspector-body">
        <Section title="All selected">
          <p className="panel-note">Drag to move them together. Select items of one kind to change their settings at once.</p>
        </Section>
      </div>
      <Actions />
    </>
  );
}

export function Inspector() {
  const data = useStore((s) => s.data)!;
  const selection = useStore((s) => s.selection);
  const transition = useStore((s) => s.transitionSelected);
  const refs = selection.map((id) => findRef(data, id)).filter((r): r is ItemRef => !!r);
  const ids = refs.map((r) => r.item.id);
  let body: ReactNode;
  if (transition) body = <TransitionInspector id={transition} />;
  else if (!refs.length) body = <ProjectInspector />;
  else if (refs.every((r) => r.kind === 'title')) body = <TitleInspector key={ids[0]} ids={ids} />;
  else if (refs.every((r) => r.kind === 'clip' || r.kind === 'overlay')) body = <ClipInspector key={ids[0]} ids={ids} />;
  else if (refs.every((r) => r.kind === 'audio')) body = <AudioInspector key={ids[0]} ids={ids} />;
  else body = <MultiInspector ids={ids} />;
  return (
    <aside className="inspector" data-testid="inspector">
      {body}
    </aside>
  );
}

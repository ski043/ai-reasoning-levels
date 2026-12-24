// Everything about a clip on the main track or an overlay track, and about sound clips.

import { FlipHorizontal2, FlipVertical2 } from 'lucide-react';
import { useState } from 'react';
import { findLook } from '../../../../shared/looks.ts';
import { type AudioClip, type AudioPreset, type Clip, type ColorAdjust, type KeyframeProp, clamp, durationOf } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { freezeFrame, mediaById } from '../../actions.ts';
import { command } from '../../commands.ts';
import { seconds } from '../../format.ts';
import { keyframeNear, removeKeyframe, setAnimated, setKeyframe, valueAt } from '../../keyframes.ts';
import { editOptions, useEditor } from '../../state/editor.ts';
import { useTransport } from '../../state/transport.ts';
import { useUi } from '../../state/ui.ts';
import { TRANSITIONS } from '../library/TransitionsTab.tsx';
import { Color, KeyframeButton, NumberField, Section, Segmented, Select, Slider, Toggle, apply } from './controls.tsx';

type Tab = 'video' | 'color' | 'audio' | 'speed' | 'animate';

interface Ctx {
  refs: ops.Ref[];
  clip: Clip;
  rel: number;
  /** Change every selected clip. */
  set: (label: string, change: (c: Clip) => void, key?: string) => void;
}

function useContext(refs: ops.Ref[]): Ctx | null {
  const clip = useEditor((s) => s.project && (ops.findItem(s.project, refs[0]!) as Clip | undefined));
  const time = useTransport((s) => (s.playing ? -1 : s.time));
  if (!clip) return null;
  const rel = clamp((time < 0 ? useTransport.getState().time : time) - clip.start, 0, durationOf(clip));
  const set: Ctx['set'] = (label, change, key) =>
    apply(
      label,
      (draft) => {
        for (const r of refs) {
          const c = ops.findItem(draft, r) as Clip | undefined;
          if (c) change(c);
        }
      },
      key ?? `${label}:${refs.map((r) => r.id).join()}`,
    );
  return { refs, clip, rel, set };
}

/** A slider for a property that can be animated with keyframes. */
function Animated({ ctx, prop, label, min, max, step, fallback, scale, suffix, digits }: { ctx: Ctx; prop: KeyframeProp; label: string; min: number; max: number; step?: number; fallback: number; scale?: number; suffix?: string; digits?: number }) {
  const fps = useEditor((s) => s.project!.fps);
  const { clip, rel, set } = ctx;
  const frames = clip.keyframes?.[prop];
  const value = valueAt(clip, prop, rel, fallback);
  const here = keyframeNear(frames, rel, fps);
  return (
    <Slider
      label={label}
      min={min}
      max={max}
      step={step}
      reset={fallback}
      scale={scale}
      suffix={suffix}
      digits={digits}
      value={value}
      onChange={(v) => set(`Change ${label.toLowerCase()}`, (c) => setAnimated(c, prop, rel, () => v, fallback, fps))}
      keyframe={
        <KeyframeButton
          state={here >= 0 ? 'here' : frames?.length ? 'between' : 'none'}
          onToggle={() =>
            set(
              'Keyframe',
              (c) => {
                const i = keyframeNear(c.keyframes?.[prop], rel, fps);
                if (i >= 0) removeKeyframe(c, prop, i);
                else setKeyframe(c, prop, rel, valueAt(c, prop, rel, fallback), fps);
              },
              `kf:${Math.random()}`,
            )
          }
        />
      }
    />
  );
}

function transformOf(c: Clip) {
  return (c.transform ??= {});
}

function VideoTab({ ctx, overlay }: { ctx: Ctx; overlay: boolean }) {
  const { clip, set } = ctx;
  const tr = clip.transform ?? {};
  const crop = clip.crop ?? {};
  const cropSlider = (side: 'left' | 'top' | 'right' | 'bottom', label: string) => (
    <Slider label={label} min={0} max={0.9} value={crop[side] ?? 0} reset={0} scale={100} suffix="%" onChange={(v) => set('Crop', (c) => void ((c.crop ??= {})[side] = v), `crop-${side}`)} />
  );
  const layout = (scale: number, x: number, y: number) => () =>
    set('Picture in picture', (c) => {
      c.transform = { ...c.transform, scale, x, y };
      delete c.keyframes?.x;
      delete c.keyframes?.y;
      delete c.keyframes?.scale;
    });
  return (
    <>
      <Section title="Position and size">
        <Segmented
          label="Fit"
          value={clip.fit ?? 'contain'}
          options={[
            ['contain', 'Fit', 'Show everything'],
            ['cover', 'Fill', 'Fill the picture, trimming the edges'],
            ['stretch', 'Stretch', 'Distort to fill'],
          ]}
          onChange={(v) => set('Change fit', (c) => void (c.fit = v))}
        />
        <Animated ctx={ctx} prop="scale" label="Scale" min={0.05} max={4} fallback={1} scale={100} suffix="%" />
        <Animated ctx={ctx} prop="x" label="Position X" min={-1} max={1} step={0.002} fallback={0} scale={100} suffix="%" digits={1} />
        <Animated ctx={ctx} prop="y" label="Position Y" min={-1} max={1} step={0.002} fallback={0} scale={100} suffix="%" digits={1} />
        <Animated ctx={ctx} prop="rotation" label="Rotation" min={-180} max={180} step={0.5} fallback={0} suffix="°" digits={1} />
        <Animated ctx={ctx} prop="opacity" label="Opacity" min={0} max={1} fallback={1} scale={100} suffix="%" />
        <div className="row">
          <button title="Flip left to right" aria-label="Flip left to right" className={tr.flipH ? 'wide on' : 'wide'} onClick={() => set('Flip', (c) => void (transformOf(c).flipH = !tr.flipH), `f${Math.random()}`)}>
            <FlipHorizontal2 size={14} /> Flip
          </button>
          <button title="Flip upside down" aria-label="Flip upside down" className={tr.flipV ? 'wide on' : 'wide'} onClick={() => set('Flip', (c) => void (transformOf(c).flipV = !tr.flipV), `f${Math.random()}`)}>
            <FlipVertical2 size={14} /> Flip
          </button>
          <button
            className="wide"
            onClick={() =>
              set('Reset position', (c) => {
                delete c.transform;
                delete c.crop;
                for (const k of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) delete c.keyframes?.[k];
              })
            }
          >
            Reset
          </button>
        </div>
        <div className="field">
          <label>Layouts</label>
          <div className="layouts">
            <button onClick={layout(0.36, -0.3, -0.29)} title="Small, top left" aria-label="Top left">◰</button>
            <button onClick={layout(0.36, 0.3, -0.29)} title="Small, top right" aria-label="Top right">◳</button>
            <button onClick={layout(0.36, -0.3, 0.29)} title="Small, bottom left" aria-label="Bottom left">◱</button>
            <button onClick={layout(0.36, 0.3, 0.29)} title="Small, bottom right" aria-label="Bottom right">◲</button>
            <button onClick={layout(0.5, -0.25, 0)} title="Left half" aria-label="Left half">◧</button>
            <button onClick={layout(0.5, 0.25, 0)} title="Right half" aria-label="Right half">◨</button>
            <button onClick={layout(1, 0, 0)} title="Full picture" aria-label="Full picture">▣</button>
          </div>
        </div>
      </Section>
      {!overlay && (
        <Section title="Background" open={false}>
          <Segmented
            value={!clip.backdrop || clip.backdrop === 'black' ? 'black' : clip.backdrop === 'blur' ? 'blur' : 'color'}
            options={[
              ['black', 'Black'],
              ['blur', 'Blurred copy'],
              ['color', 'Colour'],
            ]}
            onChange={(v) => set('Change background', (c) => void (c.backdrop = v === 'color' ? '#1b1c22' : v === 'black' ? undefined : v))}
          />
          {clip.backdrop && clip.backdrop !== 'blur' && clip.backdrop !== 'black' && <Color label="Colour" value={clip.backdrop} onChange={(v) => set('Change background', (c) => void (c.backdrop = v))} />}
          <p className="hint">Fills the space a vertical or small clip leaves empty.</p>
        </Section>
      )}
      <Section title="Crop" open={false}>
        {cropSlider('left', 'Left')}
        {cropSlider('right', 'Right')}
        {cropSlider('top', 'Top')}
        {cropSlider('bottom', 'Bottom')}
      </Section>
      <Section title="Frame and shape" open={overlay}>
        <Slider label="Round corners" min={0} max={0.5} value={clip.cornerRadius ?? 0} reset={0} scale={200} suffix="%" onChange={(v) => set('Round corners', (c) => void (c.cornerRadius = v))} />
        <Slider label="Border" min={0} max={0.04} step={0.001} value={clip.border?.width ?? 0} reset={0} scale={1000} onChange={(v) => set('Border', (c) => void (c.border = v ? { width: v, color: c.border?.color ?? '#ffffff' } : null))} />
        {clip.border && <Color label="Border colour" value={clip.border.color} onChange={(v) => set('Border colour', (c) => void (c.border && (c.border.color = v)))} />}
        <Slider label="Shadow" min={0} max={1} value={clip.shadow ?? 0} reset={0} scale={100} suffix="%" onChange={(v) => set('Shadow', (c) => void (c.shadow = v))} />
        <Segmented
          label="Mask"
          value={clip.mask?.shape ?? 'none'}
          options={[
            ['none', 'None'],
            ['ellipse', 'Circle'],
            ['rect', 'Soft box'],
          ]}
          onChange={(v) => set('Mask', (c) => void (c.mask = v === 'none' ? null : { shape: v, feather: c.mask?.feather ?? (v === 'rect' ? 0.15 : 0) }))}
        />
        {clip.mask && <Slider label="Feather" min={0} max={1} value={clip.mask.feather ?? 0} reset={0} scale={100} suffix="%" onChange={(v) => set('Feather', (c) => void (c.mask && (c.mask.feather = v)))} />}
        <Select
          label="Blend"
          value={clip.blend ?? 'normal'}
          options={[
            ['normal', 'Normal'],
            ['screen', 'Screen'],
            ['multiply', 'Multiply'],
            ['add', 'Add'],
            ['overlay', 'Overlay'],
          ]}
          onChange={(v) => set('Blend mode', (c) => void (c.blend = v))}
        />
      </Section>
      <Section title="Green screen" open={!!clip.chromaKey}>
        <Toggle label="Remove a colour" checked={!!clip.chromaKey} onChange={(v) => set('Green screen', (c) => void (c.chromaKey = v ? { color: '#00d63a', similarity: 0.4, smoothness: 0.1, spill: 0.5 } : null))} />
        {clip.chromaKey && (
          <>
            <Color label="Key colour" value={clip.chromaKey.color} onChange={(v) => set('Key colour', (c) => void (c.chromaKey && (c.chromaKey.color = v)))} />
            <Slider label="Strength" min={0} max={1} value={clip.chromaKey.similarity} reset={0.4} scale={100} onChange={(v) => set('Key strength', (c) => void (c.chromaKey && (c.chromaKey.similarity = v)))} />
            <Slider label="Softness" min={0} max={0.6} value={clip.chromaKey.smoothness} reset={0.1} scale={100} onChange={(v) => set('Key softness', (c) => void (c.chromaKey && (c.chromaKey.smoothness = v)))} />
            <Slider label="Spill" min={0} max={1} value={clip.chromaKey.spill} reset={0.5} scale={100} onChange={(v) => set('Spill', (c) => void (c.chromaKey && (c.chromaKey.spill = v)))} />
          </>
        )}
      </Section>
    </>
  );
}

const ADJUST: [keyof ColorAdjust, string, number][] = [
  ['exposure', 'Exposure', -1],
  ['contrast', 'Contrast', -1],
  ['highlights', 'Highlights', -1],
  ['shadows', 'Shadows', -1],
  ['saturation', 'Saturation', -1],
  ['vibrance', 'Vibrance', -1],
  ['temperature', 'Warmth', -1],
  ['tint', 'Tint', -1],
  ['hue', 'Hue', -1],
  ['fade', 'Fade', 0],
  ['vignette', 'Vignette', -1],
  ['grain', 'Grain', 0],
  ['sharpen', 'Sharpen', 0],
  ['blur', 'Blur', 0],
];

const AUTO: ColorAdjust = { contrast: 0.12, vibrance: 0.25, highlights: -0.08, shadows: 0.1, sharpen: 0.2 };

function ColorTab({ ctx }: { ctx: Ctx }) {
  const { clip, set } = ctx;
  const color = clip.color ?? {};
  return (
    <>
      {clip.look && (
        <Section title={`Look: ${findLook(clip.look.id)?.name ?? clip.look.id}`}>
          <Slider label="Strength" min={0} max={1} value={clip.look.amount} reset={1} scale={100} suffix="%" onChange={(v) => set('Look strength', (c) => void (c.look && (c.look.amount = v)))} />
          <button className="wide" onClick={() => set('Remove look', (c) => void (c.look = null))}>
            Remove look
          </button>
        </Section>
      )}
      <Section title="Adjust">
        <div className="row">
          <button className="wide" onClick={() => set('Auto enhance', (c) => void (c.color = { ...c.color, ...AUTO }))}>
            Auto enhance
          </button>
          <button className="wide" onClick={() => set('Reset colour', (c) => void delete c.color)}>
            Reset
          </button>
        </div>
        {ADJUST.map(([key, label, min]) => (
          <Slider
            key={key}
            label={label}
            min={min}
            max={1}
            value={color[key] ?? 0}
            reset={0}
            scale={100}
            onChange={(v) =>
              set(`Change ${label.toLowerCase()}`, (c) => {
                const next = (c.color ??= {});
                if (v) next[key] = v;
                else delete next[key];
                if (!Object.keys(next).length) delete c.color;
              })
            }
          />
        ))}
      </Section>
    </>
  );
}

const PRESETS: [AudioPreset | 'none', string][] = [
  ['none', 'None'],
  ['telephone', 'Telephone'],
  ['radio', 'Old radio'],
  ['megaphone', 'Megaphone'],
  ['echo', 'Echo'],
  ['reverb', 'Room reverb'],
  ['deep', 'Deep voice'],
  ['chipmunk', 'Chipmunk'],
  ['robot', 'Robot'],
  ['bass', 'More bass'],
  ['treble', 'More treble'],
];

export function SoundControls({ ctx, track }: { ctx: Ctx; track: boolean }) {
  const { clip, set } = ctx;
  const audio = clip as unknown as AudioClip;
  const length = durationOf(clip);
  return (
    <>
      <Section title="Sound">
        <Animated ctx={ctx} prop="volume" label="Volume" min={0} max={2} fallback={1} scale={100} suffix="%" />
        <Slider label="Fade in" min={0} max={Math.min(10, length)} step={0.05} value={clip.fadeIn} reset={0} digits={2} suffix="s" onChange={(v) => set('Fade in', (c) => void (c.fadeIn = Math.min(v, durationOf(c))))} />
        <Slider label="Fade out" min={0} max={Math.min(10, length)} step={0.05} value={clip.fadeOut} reset={0} digits={2} suffix="s" onChange={(v) => set('Fade out', (c) => void (c.fadeOut = Math.min(v, durationOf(c))))} />
        <Toggle label="Mute" checked={!!clip.muted} onChange={(v) => set('Mute', (c) => void (c.muted = v))} />
      </Section>
      {track && (
        <Section title="Mix">
          <Segmented
            label="This is"
            value={audio.role ?? 'none'}
            options={[
              ['music', 'Music'],
              ['voice', 'Voice'],
              ['sfx', 'Effect'],
              ['none', 'Other'],
            ]}
            onChange={(v) => set('Sound type', (c) => void ((c as unknown as AudioClip).role = v === 'none' ? undefined : v))}
          />
          <Slider label="Duck under speech" min={0} max={1} value={audio.duck ?? 0} reset={0} scale={100} suffix="%" onChange={(v) => set('Ducking', (c) => void ((c as unknown as AudioClip).duck = v || undefined))} />
          <Slider label="Balance" min={-1} max={1} value={audio.pan ?? 0} reset={0} scale={100} onChange={(v) => set('Balance', (c) => void ((c as unknown as AudioClip).pan = v || undefined))} />
          <p className="hint">Ducking lowers this sound whenever video sound or a voice-over is speaking.</p>
        </Section>
      )}
      <Section title="Clean up and effects">
        <Toggle label="Enhance voice" checked={!!clip.fx?.voice} onChange={(v) => set('Enhance voice', (c) => void (c.fx = { ...c.fx, voice: v || undefined }))} />
        <Slider label="Reduce noise" min={0} max={1} step={0.05} value={clip.fx?.denoise ?? 0} reset={0} scale={100} suffix="%" onChange={(v) => set('Noise reduction', (c) => void (c.fx = { ...c.fx, denoise: v || undefined }))} />
        <Select label="Effect" value={clip.fx?.preset ?? 'none'} options={PRESETS} onChange={(v) => set('Sound effect', (c) => void (c.fx = { ...c.fx, preset: v === 'none' ? undefined : v }))} />
      </Section>
    </>
  );
}

function SpeedTab({ ctx }: { ctx: Ctx }) {
  const { clip, refs, set } = ctx;
  const media = mediaById(clip.mediaId);
  const speed = clip.speed ?? 1;
  const change = (v: number) =>
    apply(
      'Change speed',
      (draft) => {
        for (const r of refs) ops.setSpeed(draft, r, v, editOptions());
      },
      'speed',
    );
  if (media?.type === 'image') return <p className="hint pad">A picture has no speed. Drag its edges to change how long it shows.</p>;
  return (
    <Section title="Speed">
      <div className="chips">
        {[0.25, 0.5, 1, 1.5, 2, 4, 8].map((v) => (
          <button key={v} className={Math.abs(speed - v) < 0.001 ? 'on' : ''} onClick={() => change(v)}>
            {v}×
          </button>
        ))}
      </div>
      <div className="field slider">
        <label>Speed</label>
        <input type="range" min={Math.log(0.1)} max={Math.log(16)} step={0.01} value={Math.log(speed)} onChange={(e) => change(+Math.exp(Number(e.target.value)).toFixed(2))} onPointerDown={() => useEditor.getState().gestureStart('Change speed')} onPointerUp={() => setTimeout(() => useEditor.getState().gestureEnd())} aria-label="Speed" />
        <NumberField label="Speed value" value={speed} suffix="×" min={0.1} max={16} step={0.05} onCommit={change} />
      </div>
      <p className="hint">Length on the timeline: {seconds(durationOf(clip))}</p>
      <Toggle label="Keep the voice pitch" checked={clip.preservePitch !== false} onChange={(v) => set('Pitch', (c) => void (c.preservePitch = v ? undefined : false))} />
      <Toggle label="Play backwards" checked={!!clip.reversed} onChange={(v) => set('Reverse', (c) => void (c.reversed = v || undefined))} />
      <button className="wide" onClick={() => void freezeFrame()}>
        Freeze the frame at the playhead
      </button>
    </Section>
  );
}

const ANIMATIONS = [
  ['none', 'None'],
  ['fade', 'Fade'],
  ['zoom', 'Zoom'],
  ['slide-left', 'Slide from right'],
  ['slide-right', 'Slide from left'],
  ['slide-up', 'Slide from below'],
  ['slide-down', 'Slide from above'],
  ['spin', 'Spin'],
  ['bounce', 'Bounce'],
] as const;

function AnimateTab({ ctx }: { ctx: Ctx }) {
  const { clip, set, refs } = ctx;
  const main = refs[0]!.kind === 'clip';
  return (
    <>
      <Section title="Fade picture and sound">
        <Slider label="Fade in" min={0} max={Math.min(10, durationOf(clip))} step={0.05} value={clip.fadeIn} reset={0} digits={2} suffix="s" onChange={(v) => set('Fade in', (c) => void (c.fadeIn = Math.min(v, durationOf(c))))} />
        <Slider label="Fade out" min={0} max={Math.min(10, durationOf(clip))} step={0.05} value={clip.fadeOut} reset={0} digits={2} suffix="s" onChange={(v) => set('Fade out', (c) => void (c.fadeOut = Math.min(v, durationOf(c))))} />
        <p className="hint">{main ? 'Main track clips fade from and to black.' : 'Overlays fade from and to what is under them.'}</p>
      </Section>
      {main && (
        <Section title="Transition into this clip">
          <Select
            label="Type"
            value={clip.transition?.type ?? 'none'}
            options={[['none', 'Hard cut'] as const, ...TRANSITIONS.map((t) => [t.type, t.name] as const)]}
            onChange={(v) => set('Transition', (c) => void (c.transition = v === 'none' ? null : { type: v, duration: c.transition?.duration ?? Math.min(0.6, durationOf(c) / 2) }))}
          />
          {clip.transition && <Slider label="Length" min={0.1} max={Math.max(0.2, Math.min(4, durationOf(clip)))} step={0.05} value={clip.transition.duration} reset={0.6} digits={2} suffix="s" onChange={(v) => set('Transition length', (c) => void (c.transition && (c.transition.duration = v)))} />}
        </Section>
      )}
      <Section title="Camera move">
        <Select
          label="Move"
          value={clip.motion?.type ?? 'none'}
          options={[
            ['none', 'None'],
            ['zoom-in', 'Slow zoom in'],
            ['zoom-out', 'Slow zoom out'],
            ['pan-left', 'Pan left'],
            ['pan-right', 'Pan right'],
            ['pan-up', 'Pan up'],
            ['pan-down', 'Pan down'],
          ]}
          onChange={(v) => set('Camera move', (c) => void (c.motion = v === 'none' ? null : { type: v, amount: c.motion?.amount ?? 0.15 }))}
        />
        {clip.motion && <Slider label="Amount" min={0.02} max={0.8} value={clip.motion.amount} reset={0.15} scale={100} suffix="%" onChange={(v) => set('Move amount', (c) => void (c.motion && (c.motion.amount = v)))} />}
      </Section>
      <Section title="Entrance and exit">
        <Select label="In" value={clip.animIn ?? 'none'} options={ANIMATIONS} onChange={(v) => set('Entrance', (c) => void (c.animIn = v === 'none' ? null : v))} />
        <Select label="Out" value={clip.animOut ?? 'none'} options={ANIMATIONS} onChange={(v) => set('Exit', (c) => void (c.animOut = v === 'none' ? null : v))} />
        {(clip.animIn || clip.animOut) && <Slider label="Duration" min={0.1} max={2} step={0.05} value={clip.animDuration ?? 0.5} reset={0.5} digits={2} suffix="s" onChange={(v) => set('Animation length', (c) => void (c.animDuration = v))} />}
      </Section>
      <Section title="Effect">
        <Select
          label="Effect"
          value={clip.effect?.type ?? 'none'}
          options={[
            ['none', 'None'],
            ['shake', 'Camera shake'],
            ['zoom-pulse', 'Beat zoom'],
            ['glitch', 'Glitch'],
            ['rgb-split', 'Colour split'],
            ['vhs', 'Old tape'],
            ['pixelate', 'Pixelate'],
            ['mirror', 'Mirror'],
          ]}
          onChange={(v) => set('Effect', (c) => void (c.effect = v === 'none' ? null : { type: v, amount: c.effect?.amount ?? 0.5 }))}
        />
        {clip.effect && <Slider label="Intensity" min={0.05} max={1} value={clip.effect.amount} reset={0.5} scale={100} suffix="%" onChange={(v) => set('Effect intensity', (c) => void (c.effect && (c.effect.amount = v)))} />}
      </Section>
    </>
  );
}

export function ClipInspector({ refs }: { refs: ops.Ref[] }) {
  const ctx = useContext(refs);
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('kerf.cliptab') as Tab) ?? 'video');
  if (!ctx) return null;
  const media = mediaById(ctx.clip.mediaId);
  const audioOnly = refs[0]!.kind === 'audio';
  const tabs: [Tab, string][] = audioOnly
    ? [
        ['audio', 'Sound'],
        ['speed', 'Speed'],
      ]
    : [
        ['video', 'Video'],
        ['color', 'Color'],
        ...(media?.hasAudio ? [['audio', 'Sound'] as [Tab, string]] : []),
        ['speed', 'Speed'],
        ['animate', 'Animate'],
      ];
  const current = tabs.some(([t]) => t === tab) ? tab : tabs[0]![0];
  return (
    <>
      <header className="inspector-title">
        <strong title={media?.name}>{refs.length > 1 ? `${refs.length} clips` : media?.name}</strong>
        <span>
          {audioOnly ? 'Sound' : refs[0]!.kind === 'overlay' ? 'Overlay' : 'Clip'} · {seconds(durationOf(ctx.clip))}
        </span>
      </header>
      <div className="tabs" role="tablist">
        {tabs.map(([id, name]) => (
          <button
            key={id}
            role="tab"
            aria-selected={current === id}
            className={current === id ? 'on' : ''}
            onClick={() => {
              sessionStorage.setItem('kerf.cliptab', id);
              setTab(id);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="inspector-body">
        {current === 'video' && <VideoTab ctx={ctx} overlay={refs[0]!.kind === 'overlay'} />}
        {current === 'color' && <ColorTab ctx={ctx} />}
        {current === 'audio' && <SoundControls ctx={ctx} track={audioOnly} />}
        {current === 'speed' && <SpeedTab ctx={ctx} />}
        {current === 'animate' && <AnimateTab ctx={ctx} />}
        <div className="row pad">
          {!audioOnly && media?.hasAudio && (
            <button className="wide" onClick={command('detach').run} disabled={ctx.clip.muted}>
              Detach sound
            </button>
          )}
          {media?.hasAudio && (
            <button className="wide" onClick={() => useUi.getState().open('silence')}>
              Remove silences
            </button>
          )}
        </div>
      </div>
    </>
  );
}

// Titles and captions.

import { AlignCenter, AlignLeft, AlignRight, Italic } from 'lucide-react';
import { FONTS, findFont } from '../../../../shared/fonts.ts';
import { type CaptionStyle, type KeyframeProp, type Project, type TextStyle, type Title, clamp } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { CAPTION_STYLES, TITLE_PRESETS } from '../../../../shared/presets.ts';
import { timecode } from '../../format.ts';
import { keyframeNear, removeKeyframe, setAnimated, setKeyframe, valueAt } from '../../keyframes.ts';
import { useEditor } from '../../state/editor.ts';
import { useTransport } from '../../state/transport.ts';
import { TextPreview } from '../TextPreview.tsx';
import { Color, KeyframeButton, NumberField, Section, Segmented, Select, Slider, Toggle, apply } from './controls.tsx';

type Set = (label: string, change: (t: TextStyle & { size: number; color: string }) => void, key?: string) => void;

/** Font, outline, shadow and box: shared by titles and captions. */
function StyleControls({ style, set }: { style: TextStyle & { size: number; color: string }; set: Set }) {
  const font = findFont(style.font);
  const weight = style.weight ?? 700;
  return (
    <>
      <Section title="Text">
        <Select label="Font" value={font.id} options={FONTS.map((f) => [f.id, f.name] as const)} onChange={(v) => set('Font', (t) => void (t.font = v))} />
        <Slider label="Size" min={0.02} max={0.4} step={0.002} value={style.size} scale={1000} onChange={(v) => set('Text size', (t) => void (t.size = v))} />
        <Color label="Colour" value={style.color} onChange={(v) => set('Text colour', (t) => void (t.color = v))} />
        {font.weights.length > 1 && (
          <Segmented
            label="Weight"
            value={String(font.weights.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a)))}
            options={font.weights.map((w) => [String(w), w <= 400 ? 'Regular' : w <= 700 ? 'Bold' : 'Black'] as const)}
            onChange={(v) => set('Weight', (t) => void (t.weight = Number(v)))}
          />
        )}
        <div className="row">
          <button className={style.italic ? 'wide on' : 'wide'} onClick={() => set('Italic', (t) => void (t.italic = !style.italic), `i${Math.random()}`)} aria-pressed={!!style.italic}>
            <Italic size={14} /> Italic
          </button>
          <button className={style.uppercase ? 'wide on' : 'wide'} onClick={() => set('Capitals', (t) => void (t.uppercase = !style.uppercase), `u${Math.random()}`)} aria-pressed={!!style.uppercase}>
            AA Capitals
          </button>
        </div>
        <Segmented
          label="Align"
          value={style.align ?? 'center'}
          options={[
            ['left', <AlignLeft size={14} key="l" />, 'Left'],
            ['center', <AlignCenter size={14} key="c" />, 'Centre'],
            ['right', <AlignRight size={14} key="r" />, 'Right'],
          ]}
          onChange={(v) => set('Alignment', (t) => void (t.align = v))}
        />
        <Slider label="Letter spacing" min={-0.08} max={0.5} step={0.005} value={style.letterSpacing ?? 0} reset={0} scale={100} onChange={(v) => set('Letter spacing', (t) => void (t.letterSpacing = v))} />
        <Slider label="Line spacing" min={0.8} max={2.2} value={style.lineHeight ?? 1.25} reset={1.25} digits={2} scale={1} onChange={(v) => set('Line spacing', (t) => void (t.lineHeight = v))} />
        <Slider label="Line width" min={0.2} max={1} value={style.maxWidth ?? 0.92} reset={0.92} scale={100} suffix="%" onChange={(v) => set('Line width', (t) => void (t.maxWidth = v))} />
      </Section>
      <Section title="Outline" open={!!style.stroke}>
        <Slider label="Outline" min={0} max={0.3} value={style.stroke?.width ?? 0} reset={0} scale={100} onChange={(v) => set('Outline', (t) => void (t.stroke = v ? { color: t.stroke?.color ?? '#000000', width: v } : null))} />
        {style.stroke && <Color label="Outline colour" value={style.stroke.color} onChange={(v) => set('Outline colour', (t) => void (t.stroke && (t.stroke.color = v)))} />}
      </Section>
      <Section title="Shadow" open={!!style.shadow}>
        <Toggle label="Drop shadow" checked={!!style.shadow} onChange={(v) => set('Text shadow', (t) => void (t.shadow = v ? { color: 'rgba(0,0,0,0.5)', blur: 0.18, x: 0, y: 0.06 } : null))} />
        {style.shadow && (
          <>
            <Slider label="Softness" min={0} max={0.8} value={style.shadow.blur} scale={100} onChange={(v) => set('Shadow softness', (t) => void (t.shadow && (t.shadow.blur = v)))} />
            <Slider label="Offset X" min={-0.3} max={0.3} value={style.shadow.x} scale={100} onChange={(v) => set('Shadow offset', (t) => void (t.shadow && (t.shadow.x = v)))} />
            <Slider label="Offset Y" min={-0.3} max={0.3} value={style.shadow.y} scale={100} onChange={(v) => set('Shadow offset', (t) => void (t.shadow && (t.shadow.y = v)))} />
            <Color label="Shadow colour" value={style.shadow.color} onChange={(v) => set('Shadow colour', (t) => void (t.shadow && (t.shadow.color = v)))} />
          </>
        )}
      </Section>
      <Section title="Box behind" open={!!style.background}>
        <Toggle label="Background box" checked={!!style.background} onChange={(v) => set('Text box', (t) => void (t.background = v ? { color: '#000000', opacity: 0.75, padding: 0.4, radius: 0.18 } : null))} />
        {style.background && (
          <>
            <Color label="Box colour" value={style.background.color} onChange={(v) => set('Box colour', (t) => void (t.background && (t.background.color = v)))} />
            <Slider label="Box opacity" min={0.05} max={1} value={style.background.opacity} scale={100} suffix="%" onChange={(v) => set('Box opacity', (t) => void (t.background && (t.background.opacity = v)))} />
            <Slider label="Padding" min={0} max={1.2} value={style.background.padding} scale={100} onChange={(v) => set('Box padding', (t) => void (t.background && (t.background.padding = v)))} />
            <Slider label="Corners" min={0} max={1} value={style.background.radius} scale={100} onChange={(v) => set('Box corners', (t) => void (t.background && (t.background.radius = v)))} />
            <Toggle label="One box per line" checked={!!style.background.perLine} onChange={(v) => set('Box lines', (t) => void (t.background && (t.background.perLine = v)))} />
          </>
        )}
      </Section>
    </>
  );
}

const TEXT_ANIMATIONS = [
  ['none', 'None'],
  ['fade', 'Fade'],
  ['rise', 'Rise'],
  ['drop', 'Drop'],
  ['pop', 'Pop'],
  ['zoom', 'Zoom'],
  ['slide-left', 'Slide from right'],
  ['slide-right', 'Slide from left'],
  ['blur', 'Blur'],
  ['typewriter', 'Typewriter'],
  ['words', 'Word by word'],
  ['wipe', 'Wipe'],
] as const;

export function TitleInspector({ id }: { id: string }) {
  const title = useEditor((s) => s.project!.titles.find((t) => t.id === id));
  const fps = useEditor((s) => s.project!.fps);
  const time = useTransport((s) => (s.playing ? -1 : s.time));
  if (!title) return null;
  const rel = clamp((time < 0 ? useTransport.getState().time : time) - title.start, 0, title.end - title.start);
  const change = (label: string, fn: (t: Title) => void, key?: string) =>
    apply(
      label,
      (draft: Project) => {
        const t = draft.titles.find((x) => x.id === id);
        if (t) fn(t);
      },
      key ?? `${label}:${id}`,
    );

  const animated = (prop: KeyframeProp, label: string, min: number, max: number, fallback: number, scale: number, suffix: string) => {
    const frames = title.keyframes?.[prop];
    const here = keyframeNear(frames, rel, fps);
    return (
      <Slider
        label={label}
        min={min}
        max={max}
        step={prop === 'rotation' ? 0.5 : 0.002}
        scale={scale}
        suffix={suffix}
        digits={1}
        reset={fallback}
        value={valueAt(title, prop, rel, fallback)}
        onChange={(v) => change(label, (t) => setAnimated(t, prop, rel, () => v, fallback, fps))}
        keyframe={
          <KeyframeButton
            state={here >= 0 ? 'here' : frames?.length ? 'between' : 'none'}
            onToggle={() =>
              change(
                'Keyframe',
                (t) => {
                  const i = keyframeNear(t.keyframes?.[prop], rel, fps);
                  if (i >= 0) removeKeyframe(t, prop, i);
                  else setKeyframe(t, prop, rel, valueAt(t, prop, rel, fallback), fps);
                },
                `kf:${Math.random()}`,
              )
            }
          />
        }
      />
    );
  };

  return (
    <>
      <header className="inspector-title">
        <strong>Title</strong>
        <span>
          {timecode(title.start, fps)} – {timecode(title.end, fps)}
        </span>
      </header>
      <div className="inspector-body">
        <textarea className="title-text" value={title.text} rows={3} aria-label="Title text" onChange={(e) => change('Edit title text', (t) => void (t.text = e.target.value), `text:${id}`)} />
        <div className="chips scroll">
          {TITLE_PRESETS.map((p) => (
            <button
              key={p.id}
              title={`Use the style "${p.name}"`}
              onClick={() =>
                change(
                  'Title style',
                  (t) => {
                    const { text: _t, x: _x, y: _y, ...look } = structuredClone(p.title);
                    for (const k of ['font', 'weight', 'italic', 'align', 'letterSpacing', 'lineHeight', 'uppercase', 'stroke', 'shadow', 'background', 'rotation', 'animIn', 'animOut', 'animDuration', 'maxWidth'] as const) delete t[k];
                    Object.assign(t, look);
                  },
                  `style:${Math.random()}`,
                )
              }
            >
              <TextPreview preset={{ ...p.title, text: 'Ag' }} width={46} height={34} />
            </button>
          ))}
        </div>
        <StyleControls style={title} set={(label, fn, key) => change(label, fn as (t: Title) => void, key)} />
        <Section title="Animation">
          <Select label="In" value={title.animIn ?? 'none'} options={TEXT_ANIMATIONS} onChange={(v) => change('Title entrance', (t) => void (t.animIn = v === 'none' ? null : v))} />
          <Select label="Out" value={title.animOut ?? 'none'} options={TEXT_ANIMATIONS} onChange={(v) => change('Title exit', (t) => void (t.animOut = v === 'none' ? null : v))} />
          {(title.animIn || title.animOut) && <Slider label="Duration" min={0.1} max={3} step={0.05} value={title.animDuration ?? 0.45} reset={0.45} digits={2} scale={1} suffix="s" onChange={(v) => change('Animation length', (t) => void (t.animDuration = v))} />}
        </Section>
        <Section title="Position and timing">
          {animated('x', 'Position X', 0, 1, title.x, 100, '%')}
          {animated('y', 'Position Y', 0, 1, title.y, 100, '%')}
          {animated('rotation', 'Rotation', -180, 180, title.rotation ?? 0, 1, '°')}
          {animated('opacity', 'Opacity', 0, 1, title.opacity ?? 1, 100, '%')}
          {title.keyframes?.scale && animated('scale', 'Scale', 0.1, 4, 1, 100, '%')}
          <div className="field">
            <label>Starts at</label>
            <NumberField label="Start" value={title.start} suffix="s" min={0} step={1 / fps} onCommit={(v) => change('Title start', (t) => ((t.end += ops.snapFrame(v, fps) - t.start), void (t.start = ops.snapFrame(v, fps))), `s${Math.random()}`)} />
          </div>
          <div className="field">
            <label>Length</label>
            <NumberField label="Length" value={title.end - title.start} suffix="s" min={1 / fps} step={0.1} onCommit={(v) => change('Title length', (t) => void (t.end = ops.tidy(t.start + ops.snapFrame(v, fps))), `l${Math.random()}`)} />
          </div>
        </Section>
      </div>
    </>
  );
}

export function CaptionInspector({ id }: { id: string }) {
  const captions = useEditor((s) => s.project!.captions);
  const fps = useEditor((s) => s.project!.fps);
  const item = captions?.items.find((c) => c.id === id);
  if (!captions || !item) return null;
  const style = captions.style;
  type Caption = typeof item;
  const change = (label: string, fn: (s: CaptionStyle) => void, key?: string) => apply(label, (p) => void (p.captions && fn(p.captions.style)), key ?? `cap:${label}`);
  const own = (label: string, fn: (c: Caption) => void, key: string) =>
    apply(label, (p) => void fn(p.captions!.items.find((c) => c.id === id)!), key);
  return (
    <>
      <header className="inspector-title">
        <strong>Caption</strong>
        <span>
          {timecode(item.start, fps)} – {timecode(item.end, fps)}
        </span>
      </header>
      <div className="inspector-body">
        <textarea className="title-text" value={item.text} rows={3} aria-label="Caption text" onChange={(e) => own('Edit caption', (c) => void (c.text = e.target.value), `caption:${id}`)} />
        <Section title="Style for all captions">
          <Select
            label="Preset"
            value={(CAPTION_STYLES.find((s) => s.style.font === style.font && s.style.mode === style.mode)?.id ?? 'custom') as string}
            options={[...CAPTION_STYLES.map((s) => [s.id as string, s.name] as const), ['custom', 'Custom'] as const]}
            onChange={(v) => {
              const preset = CAPTION_STYLES.find((s) => s.id === v);
              if (preset) apply('Caption style', (p) => void (p.captions && (p.captions.style = structuredClone(preset.style))), `capstyle:${v}`);
            }}
          />
          <Segmented
            label="Show"
            value={style.mode ?? 'block'}
            options={[
              ['block', 'Lines'],
              ['karaoke', 'Karaoke'],
              ['word', 'One word'],
            ]}
            onChange={(v) => change('Caption mode', (s) => void (s.mode = v))}
          />
          {style.mode === 'karaoke' && <Color label="Highlight" value={style.highlight ?? '#ffd23f'} onChange={(v) => change('Highlight colour', (s) => void (s.highlight = v))} />}
          <Slider label="Height on screen" min={0.05} max={0.95} value={style.y} scale={100} suffix="%" onChange={(v) => change('Caption position', (s) => void (s.y = v))} />
        </Section>
        <StyleControls style={style} set={(label, fn, key) => change(label, fn as (s: CaptionStyle) => void, key)} />
      </div>
    </>
  );
}

import { useEffect, useState } from 'preact/hooks';
import { DEFAULT_CAPTION } from '../../../shared/render.ts';
import { itemDuration, itemEnd, itemSpeed, keyed } from '../../../shared/timeline.ts';
import { FONTS } from '../../../shared/fonts.ts';
import type { AnimType, MotionType, TextStyle } from '../../../shared/types.ts';
import { edit, findItem, state, toast, useStore, type Kind, type Ref } from '../store.ts';
import * as ops from '../ops.ts';
import { player } from '../engine/player.ts';
import { LOOKS, TITLE_PRESETS, TRANSITIONS } from '../presets.ts';
import { Check, Color, NumberBox, Section, Select, Slider, TextArea } from './fields.tsx';
import { effectName } from './Timeline.tsx';
import { clock } from './common.tsx';
import { setProp } from './Preview.tsx';

const ANIMS: [AnimType, string][] = [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['zoom', 'Zoom'], ['slide-up', 'Rise'], ['slide-down', 'Drop'], ['slide-left', 'From right'], ['slide-right', 'From left'], ['blur', 'Blur']];
const TEXT_ANIMS: [AnimType, string][] = [...ANIMS, ['typewriter', 'Typewriter']];

/** Re-renders when the playhead moves, for values that are animated. */
function usePlayhead() {
  const [t, setT] = useState(player.time);
  useEffect(() => {
    let last = 0;
    const off = player.onTime((v) => { const now = performance.now(); if (!player.playing || now - last > 250) { last = now; setT(v); } });
    return () => { off(); };
  }, []);
  return t;
}

export function Inspector() {
  const s = useStore();
  const time = usePlayhead();
  const p = s.project!;
  const items = s.selection.map((ref) => ({ ref, item: findItem(p, ref) })).filter((x) => x.item);
  if (!items.length) return <aside class="inspector"><ProjectPanel /></aside>;

  const media = items.filter((x) => ops.isMediaKind(x.ref.kind));
  const texts = items.filter((x) => x.ref.kind === 'title');
  const first = items[0];
  const kind: Kind = first.ref.kind;
  const same = items.every((x) => x.ref.kind === kind);
  const title = items.length === 1 ? (ops.isMediaKind(kind) ? s.media.get(first.item.mediaId)?.name : kind === 'title' ? 'Title' : kind === 'caption' ? 'Caption' : effectName(first.item.type)) : `${items.length} items`;

  return (
    <aside class="inspector">
      <header class="insp-head">
        <h3 title={title}>{title}</h3>
        <small>{clock(Math.min(...items.map((x) => x.item.start)), p.fps)} · {(Math.max(...items.map((x) => ops.endOf(x.ref.kind, x.item))) - Math.min(...items.map((x) => x.item.start))).toFixed(2)} s</small>
      </header>
      {media.length === items.length && <MediaPanel items={media} time={time} />}
      {texts.length === items.length && <TitlePanel items={texts} time={time} />}
      {same && kind === 'caption' && <CaptionPanel items={items} />}
      {same && kind === 'effect' && <EffectPanel items={items} />}
      {!(media.length === items.length || same) && <p class="note">Select items of one type to change their settings together.</p>}
      <div class="insp-actions">
        <button onClick={() => ops.duplicate()}>Duplicate</button>
        <button class="danger" onClick={() => ops.remove()}>Delete</button>
      </div>
    </aside>
  );
}

type Sel = { ref: Ref; item: any }[];

/** Applies a change to every selected item. */
const change = (items: Sel, key: string, fn: (it: any, d: any, ref: Ref) => void) =>
  edit((d) => { for (const { ref } of items) { const it = findItem(d, ref); if (it) fn(it, d, ref); } }, `${key}:${items.map((i) => i.ref.id).join()}`);

function useAnimated(items: Sel, time: number) {
  const it = items[0].item;
  const local = Math.max(0, Math.min((it.end ?? itemEnd(it)) - it.start, time - it.start));
  const value = (prop: string, fallback: number) => keyed(it.keyframes?.[prop], local, it[prop] ?? fallback);
  const set = (prop: string, v: number) => change(items, prop, (o) => setProp(o, prop, v, local));
  const kf = (prop: string, fallback: number) => {
    if (items.length !== 1) return undefined;
    const list = it.keyframes?.[prop] as { t: number; v: number }[] | undefined;
    const here = list?.find((k) => Math.abs(k.t - local) < 0.04);
    return {
      on: !!list?.length, here: !!here,
      toggle: () => change(items, `kf-${prop}-${Math.random()}`, (o) => {
        const k = (o.keyframes ??= {});
        const cur = (k[prop] ??= []);
        const i = cur.findIndex((q: any) => Math.abs(q.t - local) < 0.04);
        if (i >= 0) { const [gone] = cur.splice(i, 1); if (!cur.length) { delete k[prop]; o[prop] = gone.v; } }
        else { cur.push({ t: local, v: value(prop, fallback) }); cur.sort((a: any, b: any) => a.t - b.t); }
        if (!Object.keys(k).length) delete o.keyframes;
      }),
    };
  };
  return { value, set, kf };
}

function MediaPanel({ items, time }: { items: Sel; time: number }) {
  const s = useStore();
  const it = items[0].item;
  const ref = items[0].ref;
  const m = s.media.get(it.mediaId);
  const visual = items.filter((x) => x.ref.kind !== 'audio');
  const isVisual = visual.length === items.length;
  const hasSound = items.some((x) => s.media.get(x.item.mediaId)?.hasAudio && x.item.freezeAt == null);
  const still = m?.type === 'image' || it.freezeAt != null;
  const a = useAnimated(items, time);
  const color = it.color ?? {};
  const setColor = (k: string, v: number) => change(visual, `color-${k}`, (o) => { o.color = { ...o.color, [k]: v || undefined }; });
  const main = ref.kind === 'clip';
  const [silence, setSilence] = useState({ threshold: 0.05, minSilence: 0.45, padding: 0.08 });
  const crop = it.crop ?? { l: 0, t: 0, r: 0, b: 0 };

  return (
    <>
      <Section title="Basics">
        {!still && (
          <>
            <Slider label="Speed" value={Math.log2(itemSpeed(it))} min={-2} max={3} step={0.05} unit="×" display={{ value: Math.round(itemSpeed(it) * 100) / 100, parse: (v) => Math.log2(Math.max(0.1, v)) }} onChange={(v) => { const sp = Math.round(2 ** v * 100) / 100; ops.setSpeed(items.map((i) => i.ref), Math.abs(sp - 1) < 0.04 ? 1 : sp); }} />
            <div class="chips">
              {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => <button class={Math.abs(itemSpeed(it) - v) < 0.005 ? 'on' : ''} onClick={() => ops.setSpeed(items.map((i) => i.ref), v)}>{v}×</button>)}
            </div>
          </>
        )}
        {items.length === 1 && still && (
          <label class="field"><span class="name">Duration</span><NumberBox value={Math.round(itemDuration(it) * 100) / 100} unit="s" onChange={(v) => edit((d) => {
            const o = findItem(d, ref), before = itemDuration(o), end = itemEnd(o);
            o.out = o.in + Math.max(0.1, v);
            if (ref.kind === 'clip' && state.magnetic) ops.ripple(d, end, itemDuration(o) - before, new Set([o]));
          })} /></label>
        )}
        <Slider label="Fade in" value={it.fadeIn} min={0} max={Math.min(5, itemDuration(it))} step={0.05} unit="s" reset={0} onChange={(v) => change(items, 'fadeIn', (o) => (o.fadeIn = v))} />
        <Slider label="Fade out" value={it.fadeOut} min={0} max={Math.min(5, itemDuration(it))} step={0.05} unit="s" reset={0} onChange={(v) => change(items, 'fadeOut', (o) => (o.fadeOut = v))} />
      </Section>

      {hasSound && (
        <Section title="Sound">
          <Slider label="Volume" value={a.value('volume', 1)} min={0} max={2} scale={100} unit="%" reset={1} keyframe={a.kf('volume', 1)} onChange={(v) => a.set('volume', Math.max(0, Math.min(2, v)))} />
          <Check label="Mute" value={!!it.muted} onChange={(v) => change(items, 'muted', (o) => (v ? (o.muted = true) : delete o.muted))} />
          <Check label="Reduce background noise" value={!!it.denoise} onChange={(v) => change(items, 'denoise', (o) => (v ? (o.denoise = true) : delete o.denoise))} />
          <Check label="Enhance voice" value={!!it.enhance} hint="Clearer, more even speech" onChange={(v) => change(items, 'enhance', (o) => (v ? (o.enhance = true) : delete o.enhance))} />
          {ref.kind === 'audio' && <Check label="Lower while others speak" value={!!it.duck} hint="Ducking: this sound gets quieter whenever another one is talking" onChange={(v) => change(items, 'duck', (o) => (v ? (o.duck = true) : delete o.duck))} />}
          {items.length === 1 && ref.kind !== 'audio' && !it.muted && <button onClick={() => ops.detachAudio(ref)}>Detach sound to its own track</button>}
        </Section>
      )}

      {hasSound && items.length === 1 && main && !still && (
        <Section title="Remove silences" open={false}>
          <p class="note">Cuts out the pauses, for a tight jump-cut edit. Undo brings them back.</p>
          <Slider label="Quieter than" value={silence.threshold} min={0.01} max={0.3} step={0.005} scale={100} unit="%" onChange={(v) => setSilence({ ...silence, threshold: v })} />
          <Slider label="Longer than" value={silence.minSilence} min={0.15} max={2} step={0.05} unit="s" onChange={(v) => setSilence({ ...silence, minSilence: v })} />
          <Slider label="Keep around" value={silence.padding} min={0} max={0.4} step={0.01} unit="s" onChange={(v) => setSilence({ ...silence, padding: v })} />
          <button class="primary" onClick={() => void ops.removeSilences(ref, silence)}>Remove silences</button>
        </Section>
      )}

      {isVisual && (
        <>
          <Section title="Position and size" onReset={() => change(items, 'reset-t', (o) => { for (const k of ['x', 'y', 'scale', 'rotation', 'opacity', 'flipH', 'flipV', 'fit', 'bgBlur', 'keyframes', 'blend']) delete o[k]; })}>
            <Select label="Framing" value={it.fit ?? 'contain'} options={[['contain', 'Whole picture'], ['cover', 'Fill the screen']]} onChange={(v) => change(items, 'fit', (o) => (v === 'cover' ? (o.fit = v) : delete o.fit))} />
            {main && <Check label="Blurred background behind" value={!!it.bgBlur} hint="Fills the empty sides of vertical video with a soft copy" onChange={(v) => change(items, 'bgBlur', (o) => (v ? (o.bgBlur = true) : delete o.bgBlur))} />}
            <Slider label="Scale" value={a.value('scale', 1)} min={0.05} max={4} scale={100} unit="%" reset={1} keyframe={a.kf('scale', 1)} onChange={(v) => a.set('scale', Math.max(0.02, Math.min(20, v)))} />
            <Slider label="Left / right" value={a.value('x', 0)} min={-1} max={1} step={0.005} scale={100} unit="%" reset={0} keyframe={a.kf('x', 0)} onChange={(v) => a.set('x', v)} />
            <Slider label="Up / down" value={a.value('y', 0)} min={-1} max={1} step={0.005} scale={100} unit="%" reset={0} keyframe={a.kf('y', 0)} onChange={(v) => a.set('y', v)} />
            <Slider label="Rotation" value={a.value('rotation', 0)} min={-180} max={180} step={0.5} unit="°" reset={0} keyframe={a.kf('rotation', 0)} onChange={(v) => a.set('rotation', v)} />
            <Slider label="Opacity" value={a.value('opacity', 1)} min={0} max={1} scale={100} unit="%" reset={1} keyframe={a.kf('opacity', 1)} onChange={(v) => a.set('opacity', Math.max(0, Math.min(1, v)))} />
            <div class="chips">
              <button class={it.flipH ? 'on' : ''} onClick={() => change(items, 'flipH', (o) => (o.flipH = !it.flipH))}>Mirror</button>
              <button class={it.flipV ? 'on' : ''} onClick={() => change(items, 'flipV', (o) => (o.flipV = !it.flipV))}>Flip</button>
              <button onClick={() => change(items, 'rot90', (o) => (o.rotation = (((it.rotation ?? 0) + 90 + 180) % 360) - 180))}>Rotate 90°</button>
            </div>
          </Section>

          {ref.kind === 'overlay' && (
            <Section title="Picture in picture">
              <div class="chips">
                {([['↖', -0.3, -0.29], ['↗', 0.3, -0.29], ['↙', -0.3, 0.29], ['↘', 0.3, 0.29]] as const).map(([l, x, y]) => <button onClick={() => change(items, `corner${l}`, (o) => { o.x = x; o.y = y; o.scale = 0.34; })}>{l}</button>)}
                <button onClick={() => change(items, 'split-l', (o) => { o.x = -0.25; o.y = 0; o.scale = 0.5; delete o.crop; })}>Left half</button>
                <button onClick={() => change(items, 'split-r', (o) => { o.x = 0.25; o.y = 0; o.scale = 0.5; delete o.crop; })}>Right half</button>
                <button onClick={() => change(items, 'full', (o) => { delete o.x; delete o.y; delete o.scale; })}>Full</button>
              </div>
              <Slider label="Round corners" value={it.radius ?? 0} min={0} max={0.5} scale={200} unit="%" reset={0} onChange={(v) => change(items, 'radius', (o) => (o.radius = Math.max(0, Math.min(0.5, v))))} />
              <Slider label="Border" value={it.border?.width ?? 0} min={0} max={0.03} step={0.001} scale={1000} reset={0} onChange={(v) => change(items, 'border', (o) => (v > 0 ? (o.border = { color: o.border?.color ?? '#ffffff', width: Math.min(0.5, v) }) : delete o.border))} />
              {it.border && <Color label="Border color" value={it.border.color} onChange={(c) => change(items, 'bcolor', (o) => (o.border = { ...o.border, color: c }))} />}
              <Check label="Drop shadow" value={!!it.shadow} onChange={(v) => change(items, 'shadow', (o) => (o.shadow = v))} />
              <Select label="Blend" value={it.blend ?? 'normal'} options={[['normal', 'Normal'], ['screen', 'Screen'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['lighten', 'Lighten']]} onChange={(v) => change(items, 'blend', (o) => (o.blend = v))} />
            </Section>
          )}

          <Section title="Movement and animation" open={false}>
            <Select label="Slow movement" value={(it.motion ?? 'none') as MotionType} options={[['none', 'None'], ['zoom-in', 'Zoom in'], ['zoom-out', 'Zoom out'], ['pan-left', 'Pan left'], ['pan-right', 'Pan right'], ['pan-up', 'Pan up'], ['pan-down', 'Pan down']]} onChange={(v) => change(items, 'motion', (o) => (o.motion = v))} />
            {it.motion && it.motion !== 'none' && <Slider label="Amount" value={it.motionAmount ?? 0.15} min={0.03} max={0.6} scale={100} unit="%" onChange={(v) => change(items, 'mamt', (o) => (o.motionAmount = v))} />}
            <Select label="Entrance" value={(it.animIn ?? 'none') as AnimType} options={ANIMS} onChange={(v) => change(items, 'animIn', (o) => (o.animIn = v))} />
            <Select label="Exit" value={(it.animOut ?? 'none') as AnimType} options={ANIMS} onChange={(v) => change(items, 'animOut', (o) => (o.animOut = v))} />
          </Section>

          <Section title="Crop" open={false} onReset={() => change(items, 'crop-r', (o) => delete o.crop)}>
            {(['l', 'r', 't', 'b'] as const).map((k) => <Slider label={{ l: 'Left', r: 'Right', t: 'Top', b: 'Bottom' }[k]} value={crop[k]} min={0} max={0.9} scale={100} unit="%" reset={0}
              onChange={(v) => change(items, `crop${k}`, (o) => {
                const c = { ...(o.crop ?? { l: 0, t: 0, r: 0, b: 0 }) };
                const other = { l: 'r', r: 'l', t: 'b', b: 't' }[k] as 'l';
                c[k] = Math.max(0, Math.min(0.95 - c[other], v));
                o.crop = c;
              })} />)}
          </Section>

          <Section title="Color" onReset={() => change(items, 'color-r', (o) => delete o.color)}>
            <label class="field"><span class="name">Look</span>
              <select value="" onChange={(e) => { const l = LOOKS.find((x) => x.name === e.currentTarget.value); if (l) change(items, `look-${l.name}`, (o) => (o.color = { ...l.color })); e.currentTarget.blur(); }}>
                <option value="">Choose…</option>{LOOKS.map((l) => <option>{l.name}</option>)}
              </select>
            </label>
            {([['brightness', 'Brightness', -0.6, 0.6], ['contrast', 'Contrast', -0.6, 0.8], ['saturation', 'Saturation', -1, 1], ['temperature', 'Warmth', -1, 1], ['tint', 'Tint', -1, 1], ['hue', 'Hue', -180, 180], ['fade', 'Faded', 0, 1], ['vignette', 'Vignette', 0, 1], ['blur', 'Blur', 0, 1]] as const).map(([k, l, lo, hi]) => (
              <Slider label={l} value={color[k] ?? 0} min={lo} max={hi} step={k === 'hue' ? 1 : 0.01} scale={k === 'hue' ? 1 : 100} reset={0} onChange={(v) => setColor(k, v)} />
            ))}
          </Section>

          <Section title="Green screen" open={false}>
            <Check label="Remove a background color" value={!!it.chroma} onChange={(v) => change(items, 'chroma', (o) => (v ? (o.chroma = { color: '#00d000', similarity: 0.35, smoothness: 0.25 }) : delete o.chroma))} />
            {it.chroma && (
              <>
                <Color label="Color" value={it.chroma.color} onChange={(c) => change(items, 'ck', (o) => (o.chroma = { ...o.chroma, color: c }))} />
                <Slider label="Strength" value={it.chroma.similarity} min={0} max={1} scale={100} onChange={(v) => change(items, 'cs', (o) => (o.chroma = { ...o.chroma, similarity: v }))} />
                <Slider label="Softness" value={it.chroma.smoothness} min={0} max={1} scale={100} onChange={(v) => change(items, 'cm', (o) => (o.chroma = { ...o.chroma, smoothness: v }))} />
              </>
            )}
          </Section>

          {main && items.length === 1 && (
            <Section title="Transition into this clip" open={!!it.transition}>
              <Select label="Type" value={it.transition?.type ?? ''} options={[['', 'None'], ...TRANSITIONS] as [string, string][]} onChange={(v) => {
                if (!v) return void edit((d) => { delete (findItem(d, ref) as any).transition; });
                const prev = state.project!.clips.find((c) => Math.abs(itemEnd(c) - it.start) < 0.002);
                if (!prev) return toast('A transition needs a clip that touches this one on the left.');
                ops.setTransition(ref.id, v as any);
              }} />
              {it.transition && <Slider label="Duration" value={it.transition.duration} min={0.1} max={3} step={0.05} unit="s" onChange={(v) => change(items, 'trd', (o) => (o.transition = { ...o.transition, duration: Math.max(0.05, Math.min(10, v)) }))} />}
            </Section>
          )}
        </>
      )}
    </>
  );
}

function TextStyleFields({ t, set }: { t: TextStyle & { size: number; color: string }; set: (key: string, fn: (o: any) => void) => void }) {
  const font = FONTS.find((f) => f.family === t.font) ?? FONTS[0];
  return (
    <>
      <Section title="Text style">
        <Select label="Font" value={t.font ?? 'Inter'} options={FONTS.map((f) => [f.family, f.family])} onChange={(v) => set('font', (o) => (o.font = v))} />
        {font.weights.length > 1 && <Select label="Weight" value={String(t.weight ?? 800)} options={font.weights.map((w) => [String(w), ({ 400: 'Regular', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' } as any)[w]])} onChange={(v) => set('weight', (o) => (o.weight = Number(v)))} />}
        <Slider label="Size" value={t.size} min={0.02} max={0.4} step={0.002} scale={100} unit="%" onChange={(v) => set('size', (o) => (o.size = Math.max(0.005, Math.min(1.5, v))))} />
        <Color label="Color" value={t.color} onChange={(v) => set('color', (o) => (o.color = v))} />
        <div class="chips">
          {(['left', 'center', 'right'] as const).map((al) => <button class={(t.align ?? 'center') === al ? 'on' : ''} onClick={() => set('align', (o) => (o.align = al))}>{al === 'left' ? 'Left' : al === 'right' ? 'Right' : 'Center'}</button>)}
          {font.italic && <button class={t.italic ? 'on' : ''} onClick={() => set('italic', (o) => (o.italic = !t.italic))}><i>Italic</i></button>}
          <button class={t.uppercase ? 'on' : ''} onClick={() => set('upper', (o) => (o.uppercase = !t.uppercase))}>ABC</button>
        </div>
        <Slider label="Letter spacing" value={t.letterSpacing ?? 0} min={-0.08} max={0.4} scale={100} reset={0} onChange={(v) => set('ls', (o) => (o.letterSpacing = v))} />
        <Slider label="Line height" value={t.lineHeight ?? 1.18} min={0.8} max={2} reset={1.18} onChange={(v) => set('lh', (o) => (o.lineHeight = v))} />
        <Slider label="Wrap width" value={t.maxWidth ?? 0.92} min={0.1} max={1} scale={100} unit="%" reset={0.92} onChange={(v) => set('mw', (o) => (o.maxWidth = Math.max(0.05, v)))} />
      </Section>
      <Section title="Outline, shadow and box" open={false}>
        <Slider label="Outline" value={t.strokeWidth ?? 0} min={0} max={0.4} scale={100} reset={0} onChange={(v) => set('sw', (o) => (o.strokeWidth = Math.max(0, v)))} />
        {!!t.strokeWidth && <Color label="Outline color" value={t.strokeColor ?? '#000000'} onChange={(v) => set('sc', (o) => (o.strokeColor = v))} />}
        <Check label="Shadow" value={!!t.shadow} onChange={(v) => set('sh', (o) => (o.shadow = v ? { color: 'rgba(0,0,0,0.65)', blur: 0.2, x: 0, y: 0.05 } : null))} />
        {t.shadow && (
          <>
            <Slider label="Softness" value={t.shadow.blur} min={0} max={1} scale={100} onChange={(v) => set('shb', (o) => (o.shadow = { ...o.shadow, blur: v }))} />
            <Slider label="Distance" value={t.shadow.y} min={-0.3} max={0.3} scale={100} onChange={(v) => set('shd', (o) => (o.shadow = { ...o.shadow, y: v, x: o.shadow.x ? v : 0 }))} />
          </>
        )}
        <Check label="Background box" value={!!t.bg} onChange={(v) => set('bg', (o) => (o.bg = v ? { color: '#000000', opacity: 0.7, pad: 0.3, radius: 0.2 } : null))} />
        {t.bg && (
          <>
            <Color label="Box color" value={t.bg.color} onChange={(v) => set('bgc', (o) => (o.bg = { ...o.bg, color: v }))} />
            <Slider label="Box opacity" value={t.bg.opacity} min={0} max={1} scale={100} unit="%" onChange={(v) => set('bgo', (o) => (o.bg = { ...o.bg, opacity: v }))} />
            <Slider label="Padding" value={t.bg.pad} min={0} max={1.2} scale={100} onChange={(v) => set('bgp', (o) => (o.bg = { ...o.bg, pad: v }))} />
            <Slider label="Corners" value={t.bg.radius} min={0} max={1} scale={100} onChange={(v) => set('bgr', (o) => (o.bg = { ...o.bg, radius: v }))} />
          </>
        )}
      </Section>
      <Section title="Animation">
        <Select label="Entrance" value={(t.animIn ?? 'none') as AnimType} options={TEXT_ANIMS} onChange={(v) => set('ai', (o) => (o.animIn = v))} />
        <Select label="Exit" value={(t.animOut ?? 'none') as AnimType} options={TEXT_ANIMS} onChange={(v) => set('ao', (o) => (o.animOut = v))} />
        <Slider label="Animation time" value={t.animDur ?? 0.4} min={0.1} max={2} step={0.05} unit="s" reset={0.4} onChange={(v) => set('ad', (o) => (o.animDur = v))} />
        <Check label="Highlight word by word" value={!!t.highlightColor} onChange={(v) => set('hl', (o) => (o.highlightColor = v ? '#ffd02e' : null))} />
        {t.highlightColor && <Color label="Highlight" value={t.highlightColor} onChange={(v) => set('hlc', (o) => (o.highlightColor = v))} />}
      </Section>
    </>
  );
}

function TitlePanel({ items, time }: { items: Sel; time: number }) {
  const it = items[0].item;
  const a = useAnimated(items, time);
  return (
    <>
      {items.length === 1 && (
        <Section title="Text">
          <TextArea label="Title text" rows={3} value={it.text} onInput={(v) => change(items, 'text', (o) => (o.text = v))} />
          <label class="field"><span class="name">Style</span>
            <select value="" onChange={(e) => {
              const preset = TITLE_PRESETS.find((x) => x.name === e.currentTarget.value);
              if (preset) change(items, `preset-${preset.name}`, (o) => {
                const keep = { id: o.id, text: o.text, start: o.start, end: o.end };
                for (const k of Object.keys(o)) delete o[k];
                Object.assign(o, structuredClone(preset.preset), keep);
              });
              e.currentTarget.blur();
            }}>
              <option value="">Choose a preset…</option>{TITLE_PRESETS.map((x) => <option>{x.name}</option>)}
            </select>
          </label>
          <label class="field"><span class="name">Duration</span><NumberBox value={Math.round((it.end - it.start) * 100) / 100} unit="s" onChange={(v) => change(items, 'tdur', (o) => (o.end = o.start + Math.max(0.1, v)))} /></label>
        </Section>
      )}
      <Section title="Position">
        <Slider label="Left / right" value={a.value('x', 0.5)} min={0} max={1} step={0.005} scale={100} unit="%" reset={0.5} keyframe={a.kf('x', 0.5)} onChange={(v) => a.set('x', v)} />
        <Slider label="Up / down" value={a.value('y', 0.5)} min={0} max={1} step={0.005} scale={100} unit="%" reset={0.5} keyframe={a.kf('y', 0.5)} onChange={(v) => a.set('y', v)} />
        <Slider label="Rotation" value={a.value('rotation', 0)} min={-180} max={180} step={0.5} unit="°" reset={0} keyframe={a.kf('rotation', 0)} onChange={(v) => a.set('rotation', v)} />
        <Slider label="Opacity" value={a.value('opacity', 1)} min={0} max={1} scale={100} unit="%" reset={1} keyframe={a.kf('opacity', 1)} onChange={(v) => a.set('opacity', Math.max(0, Math.min(1, v)))} />
      </Section>
      <TextStyleFields t={it} set={(k, fn) => change(items, k, fn)} />
    </>
  );
}

function CaptionPanel({ items }: { items: Sel }) {
  const s = useStore();
  const style = { ...DEFAULT_CAPTION, ...s.project!.captionStyle };
  return (
    <>
      {items.length === 1 && (
        <Section title="Text">
          <TextArea label="Caption text" value={items[0].item.text} onInput={(v) => change(items, 'ctext', (o) => (o.text = v))} />
        </Section>
      )}
      <p class="note pad">The style below applies to all captions.</p>
      <TextStyleFields t={style} set={(k, fn) => edit((d) => { d.captionStyle = { ...DEFAULT_CAPTION, ...d.captionStyle }; fn(d.captionStyle); }, `cap-${k}`)} />
      <Section title="Position">
        <Slider label="Height" value={style.y} min={0.05} max={0.95} scale={100} unit="%" onChange={(v) => edit((d) => { d.captionStyle = { ...DEFAULT_CAPTION, ...d.captionStyle, y: v }; }, 'capy')} />
      </Section>
    </>
  );
}

function EffectPanel({ items }: { items: Sel }) {
  const e = items[0].item;
  const amountName = ({ blur: 'Strength', pixelate: 'Block size', spotlight: 'Darkness', rect: 'Line width', ellipse: 'Line width', arrow: 'Thickness', highlight: 'Strength' } as any)[e.type];
  const colored = ['rect', 'ellipse', 'arrow', 'highlight', 'progress'].includes(e.type);
  return (
    <Section title="Effect">
      {amountName && <Slider label={amountName} value={e.amount ?? 0.6} min={0.05} max={1} scale={100} onChange={(v) => change(items, 'amt', (o) => (o.amount = v))} />}
      {colored && <Color label="Color" value={e.color ?? '#ffdd00'} onChange={(v) => change(items, 'ecol', (o) => (o.color = v))} />}
      {e.type !== 'zoom' && e.type !== 'progress' && <Slider label="Rotation" value={e.rotation ?? 0} min={-180} max={180} step={1} unit="°" reset={0} onChange={(v) => change(items, 'erot', (o) => (o.rotation = v))} />}
      {e.type === 'zoom' && <Slider label="Zoom" value={1 / e.w} min={1.05} max={4} unit="×" onChange={(v) => change(items, 'zoom', (o) => (o.w = o.h = 1 / Math.max(1, v)))} />}
      {(e.type === 'zoom' || e.type === 'spotlight') && <Slider label="Ease time" value={e.ease ?? 0.35} min={0} max={1.5} step={0.05} unit="s" onChange={(v) => change(items, 'ease', (o) => (o.ease = v))} />}
      <Slider label="Width" value={e.w} min={0.02} max={1} scale={100} unit="%" onChange={(v) => change(items, 'ew', (o) => { o.w = v; if (o.type === 'zoom') o.h = v; })} />
      {e.type !== 'zoom' && <Slider label="Height" value={e.h} min={0.01} max={1} scale={100} unit="%" onChange={(v) => change(items, 'eh', (o) => (o.h = v))} />}
      <Slider label="Left / right" value={e.x} min={0} max={1} scale={100} unit="%" onChange={(v) => change(items, 'ex', (o) => (o.x = v))} />
      <Slider label="Up / down" value={e.y} min={0} max={1} scale={100} unit="%" onChange={(v) => change(items, 'ey', (o) => (o.y = v))} />
      <p class="note">Drag the box on the picture to place it.</p>
    </Section>
  );
}

const SIZES: [string, string][] = [['1920x1080', 'Landscape 16:9 · 1080p'], ['1280x720', 'Landscape 16:9 · 720p'], ['3840x2160', 'Landscape 16:9 · 4K'], ['1080x1920', 'Vertical 9:16 (Shorts)'], ['1080x1080', 'Square 1:1'], ['1080x1350', 'Portrait 4:5'], ['2560x1080', 'Wide 21:9']];
export { SIZES };

function ProjectPanel() {
  const s = useStore();
  const p = s.project!;
  const size = `${p.width}x${p.height}`;
  return (
    <>
      <header class="insp-head"><h3>Video settings</h3><small>{p.clips.length} clips · {clock(player.duration())}</small></header>
      <Section title="Format">
        <Select label="Size" value={size} options={SIZES.some(([v]) => v === size) ? SIZES : [[size, `${p.width}×${p.height}`], ...SIZES]} onChange={(v) => edit((d) => { [d.width, d.height] = v.split('x').map(Number); d.sizeChosen = true; })} />
        <Select label="Frame rate" value={String(p.fps)} options={[...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b).map((f) => [String(f), `${f} fps`])} onChange={(v) => edit((d) => { d.fps = Number(v); })} />
        <Color label="Background" value={p.background ?? '#000000'} onChange={(v) => edit((d) => { d.background = v; }, 'bgcolor')} />
      </Section>
      <Section title="Sound">
        <Slider label="Overall volume" value={p.masterVolume ?? 1} min={0} max={2} scale={100} unit="%" reset={1} onChange={(v) => edit((d) => { d.masterVolume = Math.max(0, Math.min(2, v)); }, 'master')} />
      </Section>
      <p class="note pad">Select something on the timeline or on the picture to change it.</p>
    </>
  );
}

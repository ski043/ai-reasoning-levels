// Everything about videos and pictures, on the main track and on overlays.
import { FlipHorizontal2, FlipVertical2, Pipette, Snowflake, WandSparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import * as cmd from '../../timeline/commands.ts';
import { findItem, maxTransition, setTransition } from '../../state/ops.ts';
import type { Found } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { LOOKS } from '../../../../shared/color.ts';
import { clipDuration, speedOf } from '../../../../shared/timeline.ts';
import { BLEND_MODES, TRANSITION_TYPES } from '../../../../shared/types.ts';
import type { BlendMode, Clip, ColorAdjust, Effects, Transform, TransitionType } from '../../../../shared/types.ts';
import { ColorField } from '../common/ColorField.tsx';
import { Field, Section, Segmented, Select, Toggle } from '../common/fields.tsx';
import { Slider, degrees, percent, signed, times, secs } from '../common/Slider.tsx';
import { removeKeys } from '../props.ts';
import { MOTIONS, applyMotion } from '../common/clipActions.ts';
import { pipTransform } from '../pip.ts';
import type { Corner } from '../pip.ts';
import { TRANSITION_LABELS } from '../library/transitionPreview.ts';
import { openTab, useUi } from '../uiStore.ts';
import { AnimSection } from './Anim.tsx';
import { ItemSlider, PropSlider, editEach, editItems, endGesture, idsOf, shared } from './common.tsx';
import { PunchSection, UseOn } from './extras.tsx';

const clipOf = (f: Found) => f.item as Clip;
const transform = (c: Clip) => (c.transform ??= {});

// ---------------------------------------------------------------- picture

const CORNERS: { id: Corner; label: string }[] = [
  { id: 'top-left', label: 'Top left' },
  { id: 'top-right', label: 'Top right' },
  { id: 'center', label: 'Centre' },
  { id: 'bottom-left', label: 'Bottom left' },
  { id: 'bottom-right', label: 'Bottom right' },
];

function resetPicture(ids: string[]) {
  editEach('Reset position and size', ids, (f) => {
    const c = clipOf(f);
    for (const prop of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) removeKeys(f, prop);
    delete c.transform;
  });
}

export function VideoPanel({ items }: { items: Found[] }) {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  const ids = idsOf(items);
  const fit = shared(items, (f) => clipOf(f).transform?.fit ?? 'contain');
  const flipH = shared(items, (f) => !!clipOf(f).transform?.flipH);
  const flipV = shared(items, (f) => !!clipOf(f).transform?.flipV);
  const backdrop = shared(items, (f) => clipOf(f).backdrop ?? null);
  const mask = shared(items, (f) => clipOf(f).mask ?? null);
  const border = shared(items, (f) => clipOf(f).border ?? null);
  const shadow = shared(items, (f) => clipOf(f).shadow ?? null);
  const blend = shared(items, (f) => clipOf(f).blend ?? 'normal');
  const moving = items.some((f) => ['x', 'y', 'scale'].some((p) => clipOf(f).keyframes?.[p as 'x']?.length));
  const [pipScale, setPipScale] = useState(0.32);
  const setTransform = (label: string, patch: Partial<Transform>) => editItems<Clip>(label, ids, (c) => Object.assign(transform(c), patch));
  const crop = (side: 'left' | 'top' | 'right' | 'bottom', label: string) => (
    <ItemSlider<Clip>
      items={items}
      label={label}
      min={0}
      max={0.45}
      step={0.005}
      def={0}
      get={(c) => c.transform?.crop?.[side] ?? 0}
      set={(c, v) => {
        const t = transform(c);
        t.crop = { left: 0, top: 0, right: 0, bottom: 0, ...t.crop, [side]: v };
        if (!t.crop.left && !t.crop.top && !t.crop.right && !t.crop.bottom) delete t.crop;
      }}
      {...percent}
    />
  );
  // the size of a picture that is already small; otherwise the size the corner buttons will use
  const small = items.map((f) => clipOf(f).transform?.scale ?? 1).filter((v) => v < 0.999);
  const resizePip = (scale: number) => {
    setPipScale(scale);
    if (!small.length) return;
    editEach('Picture in picture size', ids, (f, d) => {
      const c = clipOf(f);
      const old = c.transform?.scale ?? 1;
      if (old >= 0.999) return;
      const m = media[c.mediaId];
      // one that sits in a corner stays in its corner
      const corner = CORNERS.find((k) => {
        const at = pipTransform(k.id, d, m, old, c.transform);
        return Math.abs((at.x ?? 0.5) - (c.transform?.x ?? 0.5)) < 1e-3 && Math.abs((at.y ?? 0.5) - (c.transform?.y ?? 0.5)) < 1e-3;
      });
      removeKeys(f, 'scale');
      if (corner) c.transform = pipTransform(corner.id, d, m, scale, c.transform);
      else transform(c).scale = scale;
    }, `pip-size:${ids.join()}`);
  };

  const pip = (corner: Corner) =>
    editEach('Picture in picture', ids, (f, d) => {
      const c = clipOf(f);
      for (const prop of ['x', 'y', 'scale'] as const) removeKeys(f, prop);
      c.transform = pipTransform(corner, d, media[c.mediaId], pipScale, c.transform);
    });

  return (
    <>
      <Section title="Layout" onReset={() => resetPicture(ids)} modified={items.some((f) => !!clipOf(f).transform || moving)}>
        <Segmented
          className="wide"
          label="Fit"
          value={fit.mixed ? null : fit.value}
          onChange={(v) => setTransform('Fit', { fit: v })}
          options={[
            { value: 'contain', label: 'Fit', tip: 'Show the whole picture' },
            { value: 'cover', label: 'Fill', tip: 'Fill the frame, cutting the edges' },
            { value: 'stretch', label: 'Stretch', tip: 'Fill the frame by distorting' },
          ]}
        />
        <PropSlider items={items} prop="x" label="Position X" min={-0.5} max={1.5} typedMin={-3} typedMax={4} step={0.002} def={0.5} origin={0.5} {...percent} />
        <PropSlider items={items} prop="y" label="Position Y" min={-0.5} max={1.5} typedMin={-3} typedMax={4} step={0.002} def={0.5} origin={0.5} {...percent} />
        <PropSlider items={items} prop="scale" label="Scale" min={0.05} max={4} typedMax={20} step={0.005} def={1} log {...percent} />
        <PropSlider items={items} prop="rotation" label="Rotation" min={-180} max={180} typedMin={-3600} typedMax={3600} step={0.5} def={0} origin={0} {...degrees} />
        <PropSlider items={items} prop="opacity" label="Opacity" min={0} max={1} step={0.01} def={1} {...percent} />
        <div className="btn-row">
          <button className={`btn${!flipH.mixed && flipH.value ? ' on' : ''}`} onClick={() => setTransform('Flip', { flipH: !flipH.value })} aria-pressed={flipH.value}>
            <FlipVertical2 size={13} /> Mirror
          </button>
          <button className={`btn${!flipV.mixed && flipV.value ? ' on' : ''}`} onClick={() => setTransform('Flip', { flipV: !flipV.value })} aria-pressed={flipV.value}>
            <FlipHorizontal2 size={13} /> Flip
          </button>
        </div>
      </Section>

      <PunchSection items={items} />

      <Section title="Motion" id="motion" closed modified={moving} onReset={() => applyMotion(ids, null)}>
        <p className="hint">One click animates the picture over the whole clip using keyframes, which you can then adjust.</p>
        <div className="chip-grid">
          {MOTIONS.map((m) => (
            <button key={m.label} className="chip" onClick={() => applyMotion(ids, m)}>
              {m.label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="Picture in picture" id="pip" closed>
        <Slider label="Size" value={small[0] ?? pipScale} min={0.15} max={0.7} step={0.01} def={0.32} onChange={resizePip} onEnd={endGesture} {...percent} />
        {!small.length && <p className="hint">Choose a size, then a corner.</p>}
        <div className="corner-grid">
          {CORNERS.map((c) => (
            <button key={c.id} className={`corner ${c.id}`} aria-label={c.label} data-tip={c.label} onClick={() => pip(c.id)}>
              <i />
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Crop"
        closed
        modified={items.some((f) => !!clipOf(f).transform?.crop)}
        onReset={() => editItems<Clip>('Reset crop', ids, (c) => void delete c.transform?.crop)}
      >
        {crop('left', 'Left')}
        {crop('right', 'Right')}
        {crop('top', 'Top')}
        {crop('bottom', 'Bottom')}
      </Section>

      {/* only the bottom picture has something to show behind it */}
      {items.some((f) => f.kind === 'clip') && (
        <Section title="Background behind" id="backdrop" closed modified={backdrop.value !== null} onReset={() => editItems<Clip>('Background', ids, (c) => void (c.backdrop = null))}>
          <Segmented
            className="wide"
            label="Background behind the clip"
            value={backdrop.mixed ? null : (backdrop.value?.type ?? 'none')}
            onChange={(v) =>
              editItems<Clip>('Background', ids, (c) => {
                c.backdrop = v === 'none' ? null : v === 'blur' ? { type: 'blur', amount: 0.6 } : { type: 'color', color: '#101014' };
              })
            }
            options={[
              { value: 'none', label: 'None' },
              { value: 'blur', label: 'Blurred' },
              { value: 'color', label: 'Colour' },
            ]}
          />
          {backdrop.value?.type === 'blur' && (
            <ItemSlider<Clip> items={items} label="Blur" min={0} max={1} def={0.6} get={(c) => c.backdrop?.amount ?? 0.6} set={(c, v) => void (c.backdrop = { type: 'blur', amount: v })} {...percent} />
          )}
          {backdrop.value?.type === 'color' && (
            <ColorField
              label="Colour"
              value={backdrop.value.color ?? '#000000'}
              mixed={backdrop.mixed}
              onChange={(v) => editItems<Clip>('Background', ids, (c) => void (c.backdrop = { type: 'color', color: v }), `backdrop:${ids.join()}`)}
              onEnd={endGesture}
            />
          )}
          <p className="hint">Fills the space around a picture that does not cover the whole frame.</p>
        </Section>
      )}

      <Section
        title="Shape and frame"
        id="frame"
        closed
        modified={mask.value !== null || border.value !== null || shadow.value !== null}
        onReset={() => editItems<Clip>('Remove frame', ids, (c) => ((c.mask = null), (c.border = null), (c.shadow = null)))}
      >
        <Segmented
          className="wide"
          label="Mask"
          value={mask.mixed ? null : (mask.value?.type ?? 'none')}
          onChange={(v) => editItems<Clip>('Mask', ids, (c) => void (c.mask = v === 'none' ? null : { type: v, radius: 0.12, feather: 0 }))}
          options={[
            { value: 'none', label: 'Square' },
            { value: 'rounded', label: 'Rounded' },
            { value: 'ellipse', label: 'Circle' },
          ]}
        />
        {mask.value?.type === 'rounded' && (
          <ItemSlider<Clip> items={items} label="Corners" min={0} max={0.5} def={0.12} get={(c) => c.mask?.radius ?? 0.12} set={(c, v) => void (c.mask && (c.mask = { ...c.mask, radius: v }))} {...percent} />
        )}
        {mask.value && (
          <ItemSlider<Clip> items={items} label="Soft edge" min={0} max={0.3} def={0} get={(c) => c.mask?.feather ?? 0} set={(c, v) => void (c.mask && (c.mask = { ...c.mask, feather: v }))} {...percent} />
        )}
        <Toggle label="Border" checked={!!border.value} onChange={(on) => editItems<Clip>('Border', ids, (c) => void (c.border = on ? { width: 0.006, color: '#ffffff' } : null))} />
        {border.value && (
          <>
            <ItemSlider<Clip>
              items={items}
              label="Width"
              min={0.001}
              max={0.03}
              step={0.001}
              def={0.006}
              get={(c) => c.border?.width ?? 0.006}
              set={(c, v) => void (c.border && (c.border = { ...c.border, width: v }))}
              format={(v) => `${(v * 100).toFixed(1)}%`}
              parse={(s) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) / 100 : null)}
            />
            <ColorField
              label="Colour"
              value={border.value.color}
              mixed={border.mixed}
              onChange={(v) => editItems<Clip>('Border', ids, (c) => void (c.border && (c.border = { ...c.border, color: v })), `border:${ids.join()}`)}
              onEnd={endGesture}
            />
          </>
        )}
        <Toggle
          label="Drop shadow"
          checked={!!shadow.value}
          onChange={(on) => editItems<Clip>('Shadow', ids, (c) => void (c.shadow = on ? { blur: 0.03, dx: 0, dy: 0.012, color: '#000000', opacity: 0.55 } : null))}
        />
        {shadow.value && (
          <>
            <ItemSlider<Clip> items={items} label="Softness" min={0} max={0.1} step={0.002} def={0.03} get={(c) => c.shadow?.blur ?? 0.03} set={(c, v) => void (c.shadow && (c.shadow = { ...c.shadow, blur: v }))} {...percent} />
            <ItemSlider<Clip> items={items} label="Offset X" min={-0.05} max={0.05} step={0.001} def={0} origin={0} get={(c) => c.shadow?.dx ?? 0} set={(c, v) => void (c.shadow && (c.shadow = { ...c.shadow, dx: v }))} {...percent} />
            <ItemSlider<Clip> items={items} label="Offset Y" min={-0.05} max={0.05} step={0.001} def={0.012} origin={0} get={(c) => c.shadow?.dy ?? 0} set={(c, v) => void (c.shadow && (c.shadow = { ...c.shadow, dy: v }))} {...percent} />
            <ItemSlider<Clip> items={items} label="Strength" min={0} max={1} def={0.55} get={(c) => c.shadow?.opacity ?? 0.55} set={(c, v) => void (c.shadow && (c.shadow = { ...c.shadow, opacity: v }))} {...percent} />
          </>
        )}
        <Field label="Blend">
          <Select<BlendMode>
            label="Blend mode"
            value={blend.mixed ? '' : blend.value}
            onChange={(v) => editItems<Clip>('Blend mode', ids, (c) => void (c.blend = v === 'normal' ? undefined : v))}
            options={BLEND_MODES.map((m) => ({ value: m, label: m === 'softlight' ? 'Soft light' : m[0].toUpperCase() + m.slice(1) }))}
          />
        </Field>
      </Section>
      <UseOn items={items} groups={['size', 'motion']} what="Size and position" />
    </>
  );
}

// ---------------------------------------------------------------- speed

const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

export function SpeedSection({ items }: { items: Found[] }) {
  const ids = idsOf(items);
  const speed = shared(items, (f) => speedOf(clipOf(f)));
  const [pending, setPending] = useState<number | null>(null);
  const wanted = useRef<number | null>(null);
  // the ripple happens once, when the slider is let go
  const commit = () => {
    if (wanted.current !== null && wanted.current !== speed.value) cmd.setClipSpeed(wanted.current, ids);
    wanted.current = null;
    setPending(null);
  };
  return (
    <Section title="Speed" modified={speed.mixed || speed.value !== 1} onReset={() => cmd.setClipSpeed(1, ids)}>
      <Segmented
        className="wide"
        label="Speed preset"
        value={speed.mixed ? null : speed.value}
        onChange={(v) => cmd.setClipSpeed(v, ids)}
        options={SPEEDS.map((v) => ({ value: v, label: `${v}×` }))}
      />
      <Slider
        label="Custom"
        value={pending ?? speed.value}
        mixed={speed.mixed && pending === null}
        min={0.1}
        max={8}
        step={0.05}
        def={1}
        log
        onChange={(v) => ((wanted.current = v), setPending(v))}
        onEnd={commit}
        {...times}
      />
      <p className="hint">Voices keep their pitch. The clip gets shorter or longer to match.</p>
    </Section>
  );
}

// ---------------------------------------------------------------- colour

const COLOR_SLIDERS: { key: keyof ColorAdjust; label: string; min: number; max: number }[] = [
  { key: 'exposure', label: 'Exposure', min: -1, max: 1 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1 },
  { key: 'highlights', label: 'Highlights', min: -1, max: 1 },
  { key: 'shadows', label: 'Shadows', min: -1, max: 1 },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1 },
  { key: 'vibrance', label: 'Vibrance', min: -1, max: 1 },
  { key: 'temperature', label: 'Warmth', min: -1, max: 1 },
  { key: 'tint', label: 'Tint', min: -1, max: 1 },
  { key: 'hue', label: 'Hue', min: -180, max: 180 },
  { key: 'fade', label: 'Fade', min: 0, max: 1 },
];

export function ColorPanel({ items }: { items: Found[] }) {
  const ids = idsOf(items);
  const look = shared(items, (f) => clipOf(f).look?.id ?? '');
  const adjusted = items.some((f) => Object.values(clipOf(f).color ?? {}).some((v) => v));
  return (
    <>
      <Section title="Look" modified={look.mixed || !!look.value} onReset={() => editItems<Clip>('Remove look', ids, (c) => void delete c.look)}>
        <Field label="Preset">
          <Select<string>
            label="Look"
            value={look.mixed ? '' : look.value || 'none'}
            onChange={(id) => editItems<Clip>('Apply look', ids, (c) => void (c.look = id === 'none' ? undefined : { id, strength: c.look?.strength ?? 1 }))}
            options={[{ value: 'none', label: 'None' }, ...LOOKS.map((l) => ({ value: l.id, label: l.label }))]}
          />
        </Field>
        {!!look.value && (
          <ItemSlider<Clip> items={items} label="Strength" min={0} max={1} def={1} get={(c) => c.look?.strength ?? 1} set={(c, v) => void (c.look && (c.look = { ...c.look, strength: v }))} {...percent} />
        )}
        <button className="btn wide-button" onClick={() => openTab('looks')}>
          <WandSparkles size={13} /> Browse looks with previews
        </button>
      </Section>
      <Section title="Adjust" modified={adjusted} onReset={() => editItems<Clip>('Reset colour', ids, (c) => void delete c.color)}>
        {COLOR_SLIDERS.map((s) => (
          <ItemSlider<Clip>
            key={s.key}
            items={items}
            label={s.label}
            min={s.min}
            max={s.max}
            step={s.key === 'hue' ? 1 : 0.01}
            def={0}
            origin={0}
            get={(c) => c.color?.[s.key] ?? 0}
            set={(c, v) => void (c.color = { ...c.color, [s.key]: v })}
            {...(s.key === 'hue' ? degrees : s.key === 'fade' ? percent : signed)}
          />
        ))}
      </Section>
      <UseOn items={items} groups={['color', 'look']} what="Colour and look" />
    </>
  );
}

// ---------------------------------------------------------------- effects and key

const EFFECTS: { key: Exclude<keyof Effects, 'mirror'>; label: string }[] = [
  { key: 'blur', label: 'Blur' },
  { key: 'sharpen', label: 'Sharpen' },
  { key: 'vignette', label: 'Vignette' },
  { key: 'grain', label: 'Film grain' },
  { key: 'pixelate', label: 'Pixelate' },
  { key: 'chromatic', label: 'Colour split' },
  { key: 'glitch', label: 'Glitch' },
];

export function EffectsPanel({ items }: { items: Found[] }) {
  const ids = idsOf(items);
  const mirror = shared(items, (f) => !!clipOf(f).effects?.mirror);
  const chroma = shared(items, (f) => clipOf(f).chroma ?? null);
  const picking = useUi((s) => s.pick);
  const eyedrop = () => {
    if (picking) return useUi.getState().set({ pick: null });
    const state = useEditor.getState();
    const item = items.find((f) => state.playhead >= f.item.start && state.playhead < f.item.start + clipDuration(clipOf(f))) ?? items[0];
    if (state.playhead < item.item.start || state.playhead >= item.item.start + clipDuration(clipOf(item))) state.seek(item.item.start);
    state.set({ playing: false });
    useUi.getState().set({
      pick: {
        itemId: item.item.id,
        done: (color) => editItems<Clip>('Pick key colour', ids, (c) => void (c.chroma && (c.chroma = { ...c.chroma, color }))),
      },
    });
  };
  const keyed = (label: string, key: 'similarity' | 'smoothness' | 'spill', def: number) => (
    <ItemSlider<Clip> items={items} label={label} min={0} max={1} def={def} get={(c) => c.chroma?.[key] ?? def} set={(c, v) => void (c.chroma && (c.chroma = { ...c.chroma, [key]: v }))} {...percent} />
  );
  return (
    <>
      <Section
        title="Effects"
        modified={items.some((f) => Object.values(clipOf(f).effects ?? {}).some(Boolean))}
        onReset={() => editItems<Clip>('Remove effects', ids, (c) => void delete c.effects)}
      >
        {EFFECTS.map((e) => (
          <ItemSlider<Clip> key={e.key} items={items} label={e.label} min={0} max={1} def={0} get={(c) => c.effects?.[e.key] ?? 0} set={(c, v) => void (c.effects = { ...c.effects, [e.key]: v })} {...percent} />
        ))}
        <Toggle label="Mirror left half" checked={mirror.value && !mirror.mixed} onChange={(on) => editItems<Clip>('Mirror effect', ids, (c) => void (c.effects = { ...c.effects, mirror: on }))} />
      </Section>
      <Section title="Green screen" id="chroma" closed={!chroma.value} modified={chroma.value !== null} onReset={() => editItems<Clip>('Remove key', ids, (c) => void (c.chroma = null))}>
        <Toggle
          label="Remove a colour"
          checked={!!chroma.value}
          onChange={(on) => editItems<Clip>('Green screen', ids, (c) => void (c.chroma = on ? { color: '#00ff00', similarity: 0.35, smoothness: 0.12, spill: 0.5 } : null))}
        />
        {chroma.value && (
          <>
            <ColorField
              label="Key colour"
              value={chroma.value.color}
              mixed={chroma.mixed}
              swatches={false}
              onChange={(color) => editItems<Clip>('Key colour', ids, (c) => void (c.chroma && (c.chroma = { ...c.chroma, color })), `key:${ids.join()}`)}
              onEnd={endGesture}
            />
            <button className={`btn wide-button${picking ? ' on' : ''}`} onClick={eyedrop}>
              <Pipette size={13} /> {picking ? 'Now click the picture (Esc cancels)' : 'Pick from the picture'}
            </button>
            {keyed('Range', 'similarity', 0.35)}
            {keyed('Softness', 'smoothness', 0.12)}
            {keyed('Spill', 'spill', 0.5)}
          </>
        )}
      </Section>
      <UseOn items={items} groups={['effects']} what="Effects" />
    </>
  );
}

// ---------------------------------------------------------------- animation and transition

export function TransitionSection({ clip }: { clip: Clip }) {
  const project = useEditor((s) => s.project)!;
  const max = maxTransition(project, clip.id);
  const t = clip.transition;
  const set = (type: TransitionType | null, duration: number, merge?: string) =>
    useEditor.getState().apply(type ? 'Transition' : 'Remove transition', (d) => setTransition(d, clip.id, type ? { type, duration } : null), merge);
  return (
    <Section title="Transition into this clip" id="transition" modified={!!t} onReset={() => set(null, 0)}>
      {max <= 0 ? (
        <p className="hint">A transition needs a clip directly before this one on the main track.</p>
      ) : (
        <>
          <Field label="Style">
            <Select<TransitionType | 'none'>
              label="Transition style"
              value={t?.type ?? 'none'}
              onChange={(v) => set(v === 'none' ? null : v, Math.min(t?.duration ?? 0.6, max))}
              options={[{ value: 'none', label: 'Cut' }, ...TRANSITION_TYPES.map((v) => ({ value: v, label: TRANSITION_LABELS[v] }))]}
            />
          </Field>
          {t && (
            <Slider
              label="Length"
              value={t.duration}
              min={0.1}
              max={Math.max(0.1, Math.round(max * 100) / 100)}
              step={0.05}
              def={Math.min(0.6, max)}
              onChange={(v) => set(t.type, Math.min(v, max), `transition:${clip.id}`)}
              onEnd={endGesture}
              {...secs}
            />
          )}
          <button className="btn wide-button" onClick={() => openTab('transitions')}>
            Browse transitions with previews
          </button>
        </>
      )}
    </Section>
  );
}

export function AnimatePanel({ items }: { items: Found[] }) {
  const only = items.length === 1 && items[0].kind === 'clip' ? (items[0].item as Clip) : null;
  return (
    <>
      <AnimSection items={items} />
      {only && <TransitionSection clip={only} />}
      <UseOn items={items} groups={['anim']} what="Animation" />
    </>
  );
}

export function FreezeButton({ id }: { id: string }) {
  const project = useEditor((s) => s.project)!;
  const kind = findItem(project, id)?.kind;
  if (kind !== 'clip' && kind !== 'overlay') return null;
  return (
    <button className="btn wide-button" onClick={() => void cmd.freezeFrame(id)} data-tip="Hold the picture under the playhead for two seconds" data-keys="⇧F">
      <Snowflake size={13} /> Freeze frame at the playhead
    </button>
  );
}

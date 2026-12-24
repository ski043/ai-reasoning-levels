/** Properties of whatever is selected. */
import { useEffect, useState, type ReactNode } from 'react';
import { Diamond, Trash2, Pipette } from 'lucide-react';
import { commit, deleteSelection, edit, freezeFrame, seek, select, splitAtPlayhead, store, transport, useEditor, notify } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import type { Ref } from '../store/ops.ts';
import { ColorField, Section, Segmented, Select, Slider, Toggle, IconButton, timecode } from './controls.tsx';
import { FORMATS, RATES, setFormat } from './TopBar.tsx';
import { peaksById } from '../engine/assets.ts';
import { useAssets } from './MediaPanel.tsx';
import { ANIMS, MOTIONS } from '../../../shared/anim.ts';
import { FONTS, fontDef } from '../../../shared/fonts.ts';
import { TRANSITIONS } from '../../../shared/transitions.ts';
import { LOOKS } from '../../../shared/color.ts';
import { VOICE_FX } from '../../../shared/audiomix.ts';
import { keyValue, lengthOf } from '../../../shared/timeline.ts';
import type { AnimProp, Anim } from '../../../shared/types.ts';

/** Apply a change to every selected item of the same family. */
function useChange(refs: Ref[]) {
  return (field: string, change: (item: any) => any) =>
    edit((p) => refs.reduce((d, ref) => ops.patch(d, ref, change), p), `inspect:${field}:${refs.map((r) => r.id).join()}`);
}

function useTime(): number {
  const [t, set] = useState(transport.time);
  useEffect(() => transport.subscribe(() => { if (!store.state.playing) set(transport.time); }), []);
  return t;
}

function KeyButton({ refs, item, prop, value }: { refs: Ref[]; item: any; prop: AnimProp; value: number }) {
  const t = useTime() - item.start;
  const frames = item.keyframes?.[prop] as Array<{ t: number }> | undefined;
  const here = !!frames?.some((k) => Math.abs(k.t - t) <= 0.02);
  const insideItem = t >= -0.001 && t <= lengthOf(item) + 0.001;
  return (
    <button type="button" className={`keyframe ${here ? 'on' : frames?.length ? 'some' : ''}`} disabled={!insideItem}
      title={here ? 'Remove keyframe here' : 'Add keyframe at the playhead (animate this value)'} aria-label={`Keyframe ${prop}`}
      onClick={() => {
        edit((p) => ops.patch(p, refs[0]!, (i: any) => (here ? ops.removeKeyframe(i, prop, t) : ops.setKeyframe(i, prop, Math.max(0, t), value))));
        commit();
      }}>
      <Diamond size={10} fill={here ? 'currentColor' : 'none'} />
    </button>
  );
}

function AnimPicker({ label, value, onChange, text }: { label: string; value: Anim | null | undefined; onChange: (a: Anim | null) => void; text?: boolean }) {
  return (
    <>
      <Select label={label} value={value?.type ?? ''} onChange={(type) => onChange(type ? { type, duration: value?.duration ?? 0.5 } : null)}
        options={[{ id: '', label: 'None' }, ...ANIMS.filter((a) => text || !a.textOnly)]} />
      {value && <Slider label={`${label} length`} value={value.duration} min={0.1} max={3} step={0.05} unit=" s" digits={2} onChange={(duration) => onChange({ ...value, duration })} />}
    </>
  );
}

// ------------------------------------------------------------ video, overlay and sound items

function MediaInspector({ refs }: { refs: Ref[] }) {
  const { project, media } = useEditor((s) => ({ project: s.project!, media: s.media }));
  const [tab, setTab] = useState<'video' | 'color' | 'audio' | 'speed' | 'animate'>('video');
  const time = useTime();
  useAssets();
  const change = useChange(refs);
  const ref = refs[0]!;
  const item = ops.find(project, ref) as any;
  if (!item) return null;
  const m = media[item.mediaId];
  const visual = ref.kind !== 'audio' && m?.type !== 'audio';
  const sound = !!m?.hasAudio;
  const tabs = [
    ...(visual ? [{ id: 'video' as const, label: 'Picture' }, { id: 'color' as const, label: 'Color' }] : []),
    ...(sound ? [{ id: 'audio' as const, label: 'Audio' }] : []),
    ...(m?.type !== 'image' ? [{ id: 'speed' as const, label: 'Speed' }] : []),
    ...(visual ? [{ id: 'animate' as const, label: 'Animate' }] : []),
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : tabs[0]?.id;
  const local = time - item.start;
  const tr = item.transform ?? {};
  const color = item.color ?? {};
  const len = lengthOf(item);

  const transform = (key: string, v: any) => change(key, (i) => ({ ...i, transform: { ...i.transform, [key]: v } }));
  const animated = (prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity', label: string, fallback: number, min: number, max: number, extra: Partial<Parameters<typeof Slider>[0]> = {}) => {
    const value = keyValue(item.keyframes?.[prop], local, tr[prop] ?? fallback);
    return (
      <Slider label={label} value={value} min={min} max={max} step={0.005} reset={fallback} {...extra}
        extra={refs.length === 1 ? <KeyButton refs={refs} item={item} prop={prop} value={value} /> : undefined}
        onChange={(v) => change(prop, (i) => (i.keyframes?.[prop]?.length
          ? ops.setKeyframe(i, prop, Math.max(0, transport.time - i.start), v)
          : { ...i, transform: { ...i.transform, [prop]: v } }))} />
    );
  };
  const adjust = (key: string, label: string, min = -1, max = 1) => (
    <Slider label={label} value={color[key] ?? 0} min={min} max={max} reset={0} scale={100} onChange={(v) => change(key, (i) => ({ ...i, color: { ...i.color, [key]: v } }))} />
  );
  const normalize = () => {
    const peaks = peaksById(item.mediaId);
    if (!peaks) return notify('The sound is still being analysed, try again in a moment');
    let max = 0;
    for (let i = Math.floor(item.in * 100); i < Math.min(peaks.length, item.out * 100); i++) max = Math.max(max, peaks[i]!);
    if (max < 3) return notify('This part is silent');
    change('normalize', (i) => ({ ...i, volume: Math.min(2, Math.round((0.89 * 255 / max) * 100) / 100) }));
    commit();
  };
  const crop = tr.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };

  return (
    <>
      <div className="inspector-title">
        <strong title={m?.name}>{refs.length > 1 ? `${refs.length} items` : m?.name ?? 'Missing file'}</strong>
        <small>{timecode(item.start, project.fps)} · {len.toFixed(2)} s</small>
      </div>
      <Segmented value={active ?? 'video'} options={tabs} onChange={(v) => setTab(v)} label="Inspector section" />

      {active === 'video' && (
        <>
          <Section title="Frame">
            <Segmented label="Fit" value={item.fit ?? 'contain'} onChange={(v) => change('fit', (i) => ({ ...i, fit: v === 'contain' ? undefined : v }))}
              options={[{ id: 'contain', label: 'Fit', title: 'Show the whole picture' }, { id: 'cover', label: 'Fill', title: 'Fill the frame, cropping the edges' }, { id: 'blur', label: 'Blur sides', title: 'Fill the empty space with a blurred copy' }]} />
            {animated('scale', 'Zoom', 1, 0.05, 4, { scale: 100, unit: '%' })}
            {animated('x', 'Position X', 0, -1, 1, { scale: 100, unit: '%' })}
            {animated('y', 'Position Y', 0, -1, 1, { scale: 100, unit: '%' })}
            {animated('rotation', 'Rotation', 0, -180, 180, { step: 0.5, unit: '°' })}
            {animated('opacity', 'Opacity', 1, 0, 1, { scale: 100, unit: '%' })}
            <div className="button-row">
              <button type="button" className={tr.flipH ? 'active' : ''} onClick={() => { transform('flipH', !tr.flipH); commit(); }}>Flip horizontal</button>
              <button type="button" className={tr.flipV ? 'active' : ''} onClick={() => { transform('flipV', !tr.flipV); commit(); }}>Flip vertical</button>
            </div>
          </Section>
          <Section title="Layout" open={ref.kind === 'overlay'}>
            <div className="layouts">
              {([['full', 'Full frame'], ['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right'], ['left', 'Left half'], ['right', 'Right half'], ['top', 'Top half'], ['bottom', 'Bottom half']] as const).map(([id, label]) => (
                <button key={id} type="button" className={`layout ${id}`} title={label} aria-label={label}
                  onClick={() => { edit((p) => refs.reduce((d, r) => ops.applyLayout(d, r, id, m ?? { width: null, height: null }), p)); commit(); }}><i /></button>
              ))}
            </div>
            <p className="note">For a split screen, put one clip on the video track and one above it, and give each a half.</p>
          </Section>
          <Section title="Crop" open={false}>
            {(['left', 'right', 'top', 'bottom'] as const).map((side) => (
              <Slider key={side} label={side[0]!.toUpperCase() + side.slice(1)} value={crop[side]} min={0} max={0.45} step={0.005} reset={0} scale={100} unit="%"
                onChange={(v) => transform('crop', { ...crop, [side]: v })} />
            ))}
          </Section>
          <Section title="Shape and edge" open={ref.kind === 'overlay'}>
            <Select label="Mask" value={item.mask?.shape ?? ''} onChange={(v) => change('mask', (i) => ({ ...i, mask: v ? { shape: v, radius: i.mask?.radius ?? 0.12 } : null }))}
              options={[{ id: '', label: 'None' }, { id: 'rounded', label: 'Rounded corners' }, { id: 'circle', label: 'Circle' }]} />
            {item.mask?.shape === 'rounded' && <Slider label="Corner radius" value={item.mask.radius ?? 0.12} min={0.01} max={0.5} scale={100} onChange={(v) => change('radius', (i) => ({ ...i, mask: { ...i.mask, radius: v } }))} />}
            <Slider label="Border" value={item.border?.width ?? 0} min={0} max={0.03} step={0.001} reset={0} scale={1000} onChange={(v) => change('border', (i) => ({ ...i, border: v ? { color: i.border?.color ?? '#ffffff', width: v } : null }))} />
            {item.border && <ColorField label="Border" value={item.border.color} onChange={(v) => change('bordercolor', (i) => ({ ...i, border: { ...i.border, color: v } }))} />}
            <Slider label="Drop shadow" value={item.shadow ?? 0} min={0} max={1} reset={0} scale={100} onChange={(v) => change('shadow', (i) => ({ ...i, shadow: v || undefined }))} />
            {ref.kind === 'overlay' && (
              <Select label="Blend" value={item.blend ?? 'source-over'} onChange={(v) => change('blend', (i) => ({ ...i, blend: v === 'source-over' ? undefined : v }))}
                options={[{ id: 'source-over', label: 'Normal' }, { id: 'screen', label: 'Screen' }, { id: 'multiply', label: 'Multiply' }, { id: 'overlay', label: 'Overlay' }, { id: 'lighten', label: 'Lighten' }, { id: 'darken', label: 'Darken' }, { id: 'soft-light', label: 'Soft light' }]} />
            )}
          </Section>
          <Section title="Green screen" open={!!item.chroma}>
            <Toggle label="Remove a colour" checked={!!item.chroma} onChange={(on) => change('chroma', (i) => ({ ...i, chroma: on ? { color: '#00ff00', similarity: 0.35, smoothness: 0.2, spill: 0.6 } : null }))} />
            {item.chroma && (
              <>
                <ColorField label="Key colour" value={item.chroma.color} onChange={(v) => change('keycolor', (i) => ({ ...i, chroma: { ...i.chroma, color: v } }))} />
                {'EyeDropper' in window && (
                  <button type="button" className="wide" onClick={async () => {
                    try {
                      const r = await new (window as any).EyeDropper().open();
                      change('keycolor', (i) => ({ ...i, chroma: { ...i.chroma, color: r.sRGBHex } }));
                      commit();
                    } catch { /* cancelled */ }
                  }}><Pipette size={13} /> Pick the colour from the picture</button>
                )}
                {(['similarity', 'smoothness', 'spill'] as const).map((k) => (
                  <Slider key={k} label={{ similarity: 'Range', smoothness: 'Soft edge', spill: 'Remove spill' }[k]} value={item.chroma[k]} min={0} max={1} scale={100}
                    onChange={(v) => change(k, (i) => ({ ...i, chroma: { ...i.chroma, [k]: v } }))} />
                ))}
              </>
            )}
          </Section>
        </>
      )}

      {active === 'color' && (
        <>
          <Section title="Look">
            <Select label="Filter" value={color.look ?? ''} onChange={(v) => change('look', (i) => ({ ...i, color: { ...i.color, look: v || undefined } }))}
              options={[{ id: '', label: 'Original' }, ...LOOKS]} />
            {color.look && <Slider label="Strength" value={color.lookAmount ?? 1} min={0} max={1} scale={100} unit="%" onChange={(v) => change('lookAmount', (i) => ({ ...i, color: { ...i.color, lookAmount: v } }))} />}
          </Section>
          <Section title="Adjust">
            {adjust('exposure', 'Exposure')}
            {adjust('contrast', 'Contrast')}
            {adjust('saturation', 'Saturation')}
            {adjust('temperature', 'Temperature')}
            {adjust('tint', 'Tint')}
            {adjust('highlights', 'Highlights')}
            {adjust('shadows', 'Shadows')}
            {adjust('fade', 'Faded blacks', 0, 1)}
            {adjust('vignette', 'Vignette', 0, 1)}
            {adjust('blur', 'Blur', 0, 1)}
            <button type="button" className="wide" onClick={() => { change('reset', (i) => ({ ...i, color: undefined })); commit(); }}>Reset colour</button>
          </Section>
        </>
      )}

      {active === 'audio' && (
        <Section title="Sound">
          {ref.kind !== 'audio' && <Toggle label="Mute" checked={!!item.muted} onChange={(v) => change('muted', (i) => ({ ...i, muted: v || undefined }))} />}
          {(() => {
            const value = keyValue(item.keyframes?.volume, local, item.volume);
            return (
              <Slider label="Volume" value={value} min={0} max={2} reset={1} scale={100} unit="%"
                extra={refs.length === 1 ? <KeyButton refs={refs} item={item} prop="volume" value={value} /> : undefined}
                onChange={(v) => change('volume', (i) => (i.keyframes?.volume?.length ? ops.setKeyframe(i, 'volume', Math.max(0, transport.time - i.start), v) : { ...i, volume: v }))} />
            );
          })()}
          <Slider label="Fade in" value={item.fadeIn} min={0} max={Math.min(10, len)} step={0.05} reset={0} unit=" s" digits={2} onChange={(v) => change('fadeIn', (i) => ({ ...i, fadeIn: v }))} />
          <Slider label="Fade out" value={item.fadeOut} min={0} max={Math.min(10, len)} step={0.05} reset={0} unit=" s" digits={2} onChange={(v) => change('fadeOut', (i) => ({ ...i, fadeOut: v }))} />
          <Slider label="Balance" value={item.pan ?? 0} min={-1} max={1} reset={0} scale={100} onChange={(v) => change('pan', (i) => ({ ...i, pan: v || undefined }))} />
          <button type="button" className="wide" onClick={normalize}>Normalize loudness</button>
          <Toggle label="Reduce background noise" checked={!!item.denoise} onChange={(v) => change('denoise', (i) => ({ ...i, denoise: v || undefined }))} />
          <Select label="Voice effect" value={item.voiceFx ?? ''} onChange={(v) => change('fx', (i) => ({ ...i, voiceFx: v || undefined }))} options={VOICE_FX} />
          {ref.kind === 'audio' && <Toggle label="Lower under speech (ducking)" checked={!!item.duck} onChange={(v) => change('duck', (i) => ({ ...i, duck: v || undefined }))} />}
          {ref.kind !== 'audio' && !item.muted && (
            <button type="button" className="wide" onClick={() => { edit((p) => ops.detachAudio(p, ref)); commit(); }}>Detach sound to its own track</button>
          )}
        </Section>
      )}

      {active === 'speed' && (
        <Section title="Speed">
          <Slider label="Speed" value={item.speed ?? 1} min={0.25} max={4} step={0.05} reset={1} unit="×" digits={2}
            onChange={(v) => edit((p) => refs.reduce((d, r) => ops.setSpeed(d, r, v, store.state.magnetic), p), `speed:${ref.id}`)} />
          <div className="button-row wrap">
            {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => (
              <button key={v} type="button" className={(item.speed ?? 1) === v ? 'active' : ''} onClick={() => { edit((p) => refs.reduce((d, r) => ops.setSpeed(d, r, v, store.state.magnetic), p)); commit(); }}>{v}×</button>
            ))}
          </div>
          {m?.type === 'video' && <Toggle label="Play backwards" checked={!!item.reverse} onChange={(v) => change('reverse', (i) => ({ ...i, reverse: v || undefined }))} />}
          {m?.type === 'video' && ref.kind !== 'audio' && <button type="button" className="wide" onClick={() => void freezeFrame(ref)}>Freeze the frame at the playhead</button>}
          <p className="note">The pitch of voices stays natural at any speed.</p>
        </Section>
      )}

      {active === 'animate' && (
        <>
          <Section title="Fades">
            <Slider label="Fade from black" value={item.fadeIn} min={0} max={Math.min(5, len)} step={0.05} reset={0} unit=" s" digits={2} onChange={(v) => change('fadeIn', (i) => ({ ...i, fadeIn: v }))} />
            <Slider label="Fade to black" value={item.fadeOut} min={0} max={Math.min(5, len)} step={0.05} reset={0} unit=" s" digits={2} onChange={(v) => change('fadeOut', (i) => ({ ...i, fadeOut: v }))} />
          </Section>
          <Section title="Entrance and exit">
            <AnimPicker label="In" value={item.animIn} onChange={(a) => change('animIn', (i) => ({ ...i, animIn: a }))} />
            <AnimPicker label="Out" value={item.animOut} onChange={(a) => change('animOut', (i) => ({ ...i, animOut: a }))} />
          </Section>
          <Section title="Camera move">
            <Select label="Motion" value={item.motion ?? ''} onChange={(v) => change('motion', (i) => ({ ...i, motion: v || undefined }))} options={[{ id: '', label: 'None' }, ...MOTIONS]} />
          </Section>
          <p className="note">For your own animation, use the ◆ buttons on the Picture tab at two moments with different values.</p>
        </>
      )}
      <Actions refs={refs} />
    </>
  );
}

function Actions({ refs, children }: { refs: Ref[]; children?: ReactNode }) {
  return (
    <div className="inspector-actions">
      {children}
      <button type="button" onClick={splitAtPlayhead}>Split at playhead</button>
      <button type="button" className="danger" onClick={() => { select(refs); deleteSelection(); }}><Trash2 size={13} /> Delete</button>
    </div>
  );
}

// ------------------------------------------------------------ titles, shapes, captions

function TitleInspector({ refs }: { refs: Ref[] }) {
  const project = useEditor((s) => s.project!);
  const change = useChange(refs);
  const t = ops.find(project, refs[0]!) as any;
  if (!t) return null;
  const set = (key: string, value: any) => change(key, (i) => ({ ...i, [key]: value }));
  const def = fontDef(t.font);
  return (
    <>
      <div className="inspector-title"><strong>{refs.length > 1 ? `${refs.length} titles` : 'Title'}</strong><small>{timecode(t.start, project.fps)} · {(t.end - t.start).toFixed(2)} s</small></div>
      {refs.length === 1 && <textarea className="title-text" aria-label="Text" value={t.text} rows={3} onChange={(e) => set('text', e.target.value)} onBlur={commit} data-testid="title-text" />}
      <Section title="Type">
        <Select label="Font" value={t.font ?? 'inter'} onChange={(v) => set('font', v)} options={FONTS} />
        <Slider label="Size" value={t.size} min={0.02} max={0.4} step={0.002} scale={100} digits={1} onChange={(v) => set('size', v)} />
        {def.weights.length > 1 && <Select label="Weight" value={String(t.weight ?? 700)} onChange={(v) => set('weight', Number(v))}
          options={def.weights.map((w) => ({ id: String(w), label: ({ 400: 'Regular', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' } as Record<number, string>)[w]! }))} />}
        <div className="button-row">
          {def.italic && <button type="button" className={t.italic ? 'active' : ''} onClick={() => { set('italic', !t.italic); commit(); }}><em>Italic</em></button>}
          <button type="button" className={t.uppercase ? 'active' : ''} onClick={() => { set('uppercase', !t.uppercase); commit(); }}>AA Capitals</button>
        </div>
        <Segmented label="Alignment" value={t.align ?? 'center'} onChange={(v) => set('align', v)} options={[{ id: 'left', label: 'Left' }, { id: 'center', label: 'Center' }, { id: 'right', label: 'Right' }]} />
        <ColorField label="Color" value={t.color} onChange={(v) => set('color', v)} />
        <Toggle label="Two-colour gradient" checked={!!t.gradient} onChange={(v) => set('gradient', v ? '#ff6a3d' : null)} />
        {t.gradient && <ColorField label="Second colour" value={t.gradient} onChange={(v) => set('gradient', v)} />}
        <Slider label="Letter spacing" value={t.letterSpacing ?? 0} min={-0.1} max={0.8} step={0.01} reset={0} scale={100} onChange={(v) => set('letterSpacing', v)} />
        <Slider label="Line height" value={t.lineHeight ?? 1.2} min={0.8} max={2} step={0.05} reset={1.2} digits={2} onChange={(v) => set('lineHeight', v)} />
      </Section>
      <Section title="Outline, shadow and background">
        <Toggle label="Outline" checked={!!t.stroke} onChange={(v) => set('stroke', v ? { color: '#000000', width: 0.06 } : null)} />
        {t.stroke && <>
          <Slider label="Outline width" value={t.stroke.width} min={0.01} max={0.2} step={0.005} scale={100} onChange={(v) => set('stroke', { ...t.stroke, width: v })} />
          <ColorField label="Outline" value={t.stroke.color} onChange={(v) => set('stroke', { ...t.stroke, color: v })} />
        </>}
        <Toggle label="Shadow" checked={!!t.shadow} onChange={(v) => set('shadow', v ? { color: 'rgba(0,0,0,0.6)', blur: 0.18, x: 0, y: 0.06 } : null)} />
        {t.shadow && <>
          <Slider label="Softness" value={t.shadow.blur} min={0} max={1} scale={100} onChange={(v) => set('shadow', { ...t.shadow, blur: v })} />
          <Slider label="Distance" value={t.shadow.y} min={-0.3} max={0.3} scale={100} onChange={(v) => set('shadow', { ...t.shadow, y: v })} />
        </>}
        <Toggle label="Background box" checked={!!t.box} onChange={(v) => set('box', v ? { color: '#000000', opacity: 0.6, padding: 0.35, radius: 0.18 } : null)} />
        {t.box && <>
          <ColorField label="Box" value={t.box.color} onChange={(v) => set('box', { ...t.box, color: v })} />
          <Slider label="Box opacity" value={t.box.opacity} min={0} max={1} scale={100} unit="%" onChange={(v) => set('box', { ...t.box, opacity: v })} />
          <Slider label="Padding" value={t.box.padding} min={0} max={1.2} scale={100} onChange={(v) => set('box', { ...t.box, padding: v })} />
          <Slider label="Roundness" value={t.box.radius} min={0} max={1} scale={100} onChange={(v) => set('box', { ...t.box, radius: v })} />
        </>}
      </Section>
      <Section title="Position" open={false}>
        <Slider label="X" value={t.x} min={0} max={1} step={0.005} reset={0.5} scale={100} unit="%" onChange={(v) => set('x', v)} />
        <Slider label="Y" value={t.y} min={0} max={1} step={0.005} reset={0.5} scale={100} unit="%" onChange={(v) => set('y', v)} />
        <Slider label="Rotation" value={t.rotation ?? 0} min={-180} max={180} step={0.5} reset={0} unit="°" onChange={(v) => set('rotation', v)} />
        <Slider label="Opacity" value={t.opacity ?? 1} min={0} max={1} reset={1} scale={100} unit="%" onChange={(v) => set('opacity', v)} />
        <Slider label="Start" value={t.start} min={0} max={Math.max(t.end, 60)} step={1 / project.fps} unit=" s" digits={2} onChange={(v) => change('start', (i) => ({ ...i, start: v, end: v + (i.end - i.start) }))} />
        <Slider label="Duration" value={t.end - t.start} min={0.2} max={30} step={0.05} unit=" s" digits={2} onChange={(v) => change('dur', (i) => ({ ...i, end: i.start + v }))} />
      </Section>
      <Section title="Animation">
        <AnimPicker text label="In" value={t.animIn} onChange={(a) => set('animIn', a)} />
        <AnimPicker text label="Out" value={t.animOut} onChange={(a) => set('animOut', a)} />
      </Section>
      <Actions refs={refs} />
    </>
  );
}

function ShapeInspector({ refs }: { refs: Ref[] }) {
  const project = useEditor((s) => s.project!);
  const change = useChange(refs);
  const s = ops.find(project, refs[0]!) as any;
  if (!s) return null;
  const set = (key: string, value: any) => change(key, (i) => ({ ...i, [key]: value }));
  return (
    <>
      <div className="inspector-title"><strong>Shape</strong><small>{timecode(s.start, project.fps)} · {(s.end - s.start).toFixed(2)} s</small></div>
      <Section title="Shape">
        <Select label="Type" value={s.type} onChange={(v) => set('type', v)} options={[{ id: 'rect', label: 'Rectangle' }, { id: 'ellipse', label: 'Ellipse' }, { id: 'arrow', label: 'Arrow' }, { id: 'line', label: 'Line' }]} />
        <ColorField label="Color" value={s.color} onChange={(v) => set('color', v)} />
        {(s.type === 'rect' || s.type === 'ellipse') && <Toggle label="Filled" checked={s.fill} onChange={(v) => change('fill', (i) => ({ ...i, fill: v, strokeWidth: !v && !i.strokeWidth ? 0.01 : i.strokeWidth }))} />}
        <Slider label="Line width" value={s.strokeWidth} min={0} max={0.08} step={0.001} scale={1000} onChange={(v) => set('strokeWidth', v)} />
        {s.type === 'rect' && <Slider label="Corner radius" value={s.radius ?? 0} min={0} max={0.2} step={0.002} scale={500} onChange={(v) => set('radius', v)} />}
        <Slider label="Width" value={s.w} min={0.02} max={1} scale={100} unit="%" onChange={(v) => set('w', v)} />
        <Slider label="Height" value={s.h} min={0.02} max={1} scale={100} unit="%" onChange={(v) => set('h', v)} />
        <Slider label="Rotation" value={s.rotation ?? 0} min={-180} max={180} step={1} reset={0} unit="°" onChange={(v) => set('rotation', v)} />
        <Slider label="Opacity" value={s.opacity ?? 1} min={0} max={1} reset={1} scale={100} unit="%" onChange={(v) => set('opacity', v)} />
      </Section>
      <Section title="Animation">
        <AnimPicker label="In" value={s.animIn} onChange={(a) => set('animIn', a)} />
        <AnimPicker label="Out" value={s.animOut} onChange={(a) => set('animOut', a)} />
      </Section>
      <Actions refs={refs} />
    </>
  );
}

function CaptionInspector({ refs }: { refs: Ref[] }) {
  const project = useEditor((s) => s.project!);
  const change = useChange(refs);
  const c = ops.find(project, refs[0]!) as any;
  if (!c) return null;
  return (
    <>
      <div className="inspector-title"><strong>Caption</strong><small>{timecode(c.start, project.fps)} · {(c.end - c.start).toFixed(2)} s</small></div>
      <textarea className="title-text" aria-label="Caption" rows={3} value={c.text} onChange={(e) => change('text', (i) => ({ ...i, text: e.target.value, words: undefined }))} onBlur={commit} />
      <p className="note">The style of all captions is set in the Captions tab on the left. Drag a caption on the picture to move them up or down.</p>
      <button type="button" className="wide" onClick={() => store.set({ tab: 'captions' })}>Open caption style</button>
      <Actions refs={refs} />
    </>
  );
}

function TransitionInspector({ clipId }: { clipId: string }) {
  const project = useEditor((s) => s.project!);
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip?.transition) return null;
  const set = (change: object, key?: string) => edit((p) => ops.patch(p, { kind: 'clip', id: clipId }, (i: any) => ({ ...i, transition: { ...i.transition, ...change } })), key);
  return (
    <>
      <div className="inspector-title"><strong>Transition</strong><small>at {timecode(clip.start, project.fps)}</small></div>
      <Select label="Style" value={clip.transition.type} onChange={(type) => set({ type })} options={TRANSITIONS} />
      <Slider label="Duration" value={clip.transition.duration} min={0.1} max={4} step={0.05} unit=" s" digits={2} onChange={(duration) => set({ duration }, `tr:${clipId}`)} />
      <button type="button" className="wide" onClick={() => { seek(Math.max(0, clip.start - clip.transition!.duration)); store.set({ playing: true }); }}>Preview</button>
      <button type="button" className="wide" onClick={() => {
        edit((p) => ({ ...p, clips: p.clips.map((c) => (c.start > 0.001 ? { ...c, transition: { ...clip.transition! } } : c)) }));
        commit();
      }}>Use on every cut</button>
      <button type="button" className="wide danger" onClick={() => deleteSelection()}><Trash2 size={13} /> Remove transition</button>
    </>
  );
}

function ProjectInspector() {
  const project = useEditor((s) => s.project!);
  const size = `${project.width}x${project.height}`;
  const counts = `${project.clips.length} clips · ${project.titles.length} titles · ${project.audio.length} sounds`;
  return (
    <>
      <div className="inspector-title"><strong>Project</strong><small>{counts}</small></div>
      <Section title="Video">
        <Select label="Format" value={size} onChange={setFormat} options={[...(FORMATS.some((f) => f.id === size) ? [] : [{ id: size, label: `${project.width} × ${project.height}` }]), ...FORMATS]} />
        <Select label="Frame rate" value={String(project.fps)} onChange={(v) => { edit((p) => ({ ...p, fps: Number(v) })); commit(); }}
          options={[...(RATES.includes(project.fps) ? [] : [project.fps]), ...RATES].map((r) => ({ id: String(r), label: `${r} fps` }))} />
        <ColorField label="Background" value={project.background ?? '#000000'} onChange={(v) => edit((p) => ({ ...p, background: v }), 'bg')} />
      </Section>
      <Section title="Sound">
        <Slider label="Master volume" value={project.masterVolume ?? 1} min={0} max={2} reset={1} scale={100} unit="%" onChange={(v) => edit((p) => ({ ...p, masterVolume: v }), 'master')} />
      </Section>
      <p className="note">Select something on the timeline or the picture to change it.</p>
    </>
  );
}

export function Inspector() {
  const { selection, transitionClip, project } = useEditor((s) => ({ selection: s.selection, transitionClip: s.transitionClip, project: s.project }));
  if (!project) return <aside className="inspector" />;
  let body: ReactNode;
  if (transitionClip) body = <TransitionInspector clipId={transitionClip} />;
  else if (!selection.length) body = <ProjectInspector />;
  else {
    const kind = selection[0]!.kind;
    const family = (k: string) => (k === 'clip' || k === 'overlay' || k === 'audio' ? 'media' : k);
    const same = selection.filter((r) => family(r.kind) === family(kind));
    const key = same.map((r) => r.id).join();
    if (family(kind) === 'media') body = <MediaInspector key={key} refs={same} />;
    else if (kind === 'title') body = <TitleInspector key={key} refs={same} />;
    else if (kind === 'shape') body = <ShapeInspector key={key} refs={same} />;
    else body = <CaptionInspector key={key} refs={same} />;
  }
  return <aside className="inspector" data-testid="inspector">{body}</aside>;
}

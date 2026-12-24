import * as actions from '../actions.ts';
import { edit, mediaById, state, toast, useStore } from '../store.ts';
import * as ops from '../ops.ts';
import { play, player, seek } from '../engine/player.ts';
import { peaks } from '../engine/assets.ts';
import { LOOKS } from '../../../shared/grade.ts';
import { FONTS } from '../../../shared/fonts.ts';
import { formatTime, itemDuration, placementAt, projectDuration, speedOf } from '../../../shared/timeline.ts';
import { PEAK_RATE } from '../../../shared/audio.ts';
import type { Color, Project, TextAnim, Title, Visual } from '../../../shared/types.ts';
import { ColorInput, NumberInput, Row, Section, Select, Slider, Toggle } from './widgets.tsx';
import { TRANSITIONS } from './Library.tsx';
import { setPlacement } from './placement.ts';

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** Changes every selected item of the given kinds as one undo step. */
function change(label: string, refs: ops.Ref[], fn: (item: any, p: Project, kind: ops.Kind) => void, key = label) {
  edit(label, (p) => {
    const apply = () => {
      for (const r of refs) {
        const it = ops.find(p, r);
        if (it) fn(it, p, ops.splitRef(r).kind);
      }
    };
    if (refs.some((r) => r.startsWith('clip:'))) ops.mainEdit(p, state.magnet, apply);
    else apply();
  }, key + refs.join());
}

function TimingSection({ refs, item, kind }: { refs: ops.Ref[]; item: any; kind: ops.Kind }) {
  const p = state.project!;
  const media = item.mediaId ? mediaById(item.mediaId) : undefined;
  const isStill = !media || media.type === 'image';
  return (
    <Section title="Timing">
      <Row label="Starts at"><NumberInput value={item.start} step={1 / p.fps} min={0} suffix="s" onChange={(v) => change('Move', refs, (it) => (it.start = v))} /></Row>
      <Row label="Length"><NumberInput value={itemDuration(item)} step={0.1} min={1 / p.fps} suffix="s" onChange={(v) => change('Change length', refs, (it) => {
        const m = it.mediaId ? mediaById(it.mediaId) : undefined;
        const out = it.in + v * speedOf(it);
        it.out = m && m.type !== 'image' ? Math.min(out, m.duration!) : out;
      })} /></Row>
      {!isStill && <Row label="Uses"><span class="muted">{formatTime(item.in, p.fps)} – {formatTime(item.out, p.fps)}</span></Row>}
      {kind === 'clip' && state.magnet && <p class="hint">The magnetic timeline keeps clips back to back.</p>}
    </Section>
  );
}

function AudioSection({ refs, item, kind }: { refs: ops.Ref[]; item: any; kind: ops.Kind }) {
  const media = mediaById(item.mediaId);
  const set = (label: string, fn: (it: any) => void, key?: string) => change(label, refs, fn, key);
  const normalize = () => {
    const pk = peaks(item.mediaId);
    if (!pk) return toast('The waveform is still being prepared');
    const part = [...pk.subarray(Math.floor(item.in * PEAK_RATE), Math.ceil(item.out * PEAK_RATE))].sort((a, b) => a - b);
    const loud = (part[Math.floor(part.length * 0.98)] ?? 0) / 255;
    if (loud < 0.005) return toast('This part is silent');
    set('Normalize volume', (it) => (it.volume = Math.round(Math.min(2, 0.7 / loud) * 100) / 100));
  };
  const d = itemDuration(item);
  return (
    <Section title={media?.hasAudio ? 'Sound and fades' : 'Fades'}>
      {media?.hasAudio && (
        <>
          <Slider label="Volume" value={item.volume} min={0} max={2} format={percent} reset={1} onChange={(v) => set('Volume', (it) => (it.volume = v), 'vol')} />
          <div class="buttons">
            <Toggle label="Mute" value={!!item.muted} onChange={(v) => set('Mute', (it) => (it.muted = v))} />
            <button type="button" class="btn small" onClick={normalize} title="Set the volume so the loudest parts are at a comfortable level">Normalize</button>
            {kind === 'clip' && <button type="button" class="btn small" onClick={actions.detachAudio}>Detach sound</button>}
          </div>
        </>
      )}
      <Slider label="Fade in" value={item.fadeIn} min={0} max={Math.min(10, d)} step={0.05} format={(v) => v.toFixed(1) + 's'} reset={0} onChange={(v) => set('Fade in', (it) => (it.fadeIn = v), 'fi')} />
      <Slider label="Fade out" value={item.fadeOut} min={0} max={Math.min(10, d)} step={0.05} format={(v) => v.toFixed(1) + 's'} reset={0} onChange={(v) => set('Fade out', (it) => (it.fadeOut = v), 'fo')} />
      {media?.hasAudio && <Slider label="Balance" value={item.pan ?? 0} min={-1} max={1} reset={0} format={(v) => (v === 0 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`)} onChange={(v) => set('Balance', (it) => (it.pan = v), 'pan')} />}
      {kind === 'audio' && <Slider label="Ducking" value={item.duck ?? 0} min={0} max={1} reset={0} format={(v) => (v ? percent(v) : 'Off')} onChange={(v) => set('Ducking', (it) => (it.duck = v), 'duck')} />}
      {kind === 'audio' && <p class="hint">Ducking turns this sound down while your clips have speech.</p>}
    </Section>
  );
}

function SpeedSection({ refs, item }: { refs: ops.Ref[]; item: any }) {
  const set = (v: number) => change('Speed', refs, (it) => {
    const m = it.mediaId ? mediaById(it.mediaId) : undefined;
    if (m?.type === 'image') return;
    it.speed = v;
  }, 'speed');
  const speed = speedOf(item);
  return (
    <Section title="Speed" closed={speed === 1}>
      <div class="chips">
        {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => <button type="button" class={`chip ${speed === v ? 'on' : ''}`} onClick={() => set(v)}>{v}×</button>)}
      </div>
      <Row label="Custom"><NumberInput value={speed} min={0.1} max={10} step={0.05} suffix="×" onChange={set} /></Row>
      <p class="hint">Voices keep their pitch.</p>
    </Section>
  );
}

function ZoomPresets({ refs }: { refs: ops.Ref[] }) {
  const apply = (name: string, make: (d: number, v: any) => Visual['keyframes']) =>
    change(name, refs, (it) => { it.keyframes = make(itemDuration(it), it); if (!it.keyframes.length) delete it.keyframes; });
  const x = (v: any) => v.x ?? 0.5;
  const s = (v: any) => v.scale ?? 1;
  return (
    <div class="chips">
      <button type="button" class="chip" onClick={() => apply('Slow zoom in', (d, v) => [{ t: 0, scale: s(v) }, { t: d, scale: s(v) * 1.25 }])}>Zoom in</button>
      <button type="button" class="chip" onClick={() => apply('Slow zoom out', (d, v) => [{ t: 0, scale: s(v) * 1.25 }, { t: d, scale: s(v) }])}>Zoom out</button>
      <button type="button" class="chip" onClick={() => apply('Punch in', (d, v) => [{ t: 0, scale: s(v) }, { t: Math.min(0.25, d), scale: s(v) * 1.3 }])}>Punch in</button>
      <button type="button" class="chip" onClick={() => apply('Pan right', (d, v) => [{ t: 0, scale: s(v) * 1.25, x: x(v) + 0.1 }, { t: d, scale: s(v) * 1.25, x: x(v) - 0.1 }])}>Pan right</button>
      <button type="button" class="chip" onClick={() => apply('Pan left', (d, v) => [{ t: 0, scale: s(v) * 1.25, x: x(v) - 0.1 }, { t: d, scale: s(v) * 1.25, x: x(v) + 0.1 }])}>Pan left</button>
      <button type="button" class="chip" onClick={() => apply('Remove motion', () => [])}>None</button>
    </div>
  );
}

function TransformSection({ refs, item, kind }: { refs: ops.Ref[]; item: any; kind: ops.Kind }) {
  const local = () => Math.min(Math.max(0, player.time - item.start), itemDuration(item));
  const place = placementAt(item, local());
  const set = (label: string, values: Record<string, number>, key: string) =>
    change(label, refs, (it) => setPlacement(it, Math.min(Math.max(0, player.time - it.start), itemDuration(it)), values, state.project!.fps), key);
  const shape = kind === 'overlay' && (item.kind ?? 'media') !== 'media';
  const censor = item.kind === 'blur' || item.kind === 'pixelate';
  const keys = item.keyframes ?? [];
  return (
    <Section title="Position and size">
      {kind === 'clip' && (
        <Row label="Fill"><Select value={item.fit ?? 'contain'} options={[['contain', 'Fit whole picture'], ['cover', 'Fill the frame']]} onChange={(v) => change('Fill mode', refs, (it) => (it.fit = v))} /></Row>
      )}
      {!censor && <Slider label="Scale" value={place.scale} min={0.05} max={4} reset={1} format={percent} onChange={(v) => set('Scale', { scale: v }, 'scale')} />}
      <Slider label="Left–right" value={place.x} min={-0.25} max={1.25} step={0.001} reset={0.5} onChange={(v) => set('Position', { x: v }, 'x')} />
      <Slider label="Up–down" value={place.y} min={-0.25} max={1.25} step={0.001} reset={0.5} onChange={(v) => set('Position', { y: v }, 'y')} />
      {!censor && <Slider label="Rotate" value={place.rotation} min={-180} max={180} step={1} reset={0} format={(v) => `${Math.round(v)}°`} onChange={(v) => set('Rotate', { rotation: v }, 'rot')} />}
      <Slider label="Opacity" value={place.opacity} min={0} max={1} reset={1} format={percent} onChange={(v) => set('Opacity', { opacity: v }, 'op')} />
      {!shape && (
        <div class="buttons">
          <Toggle label="Mirror" value={!!item.flipH} onChange={(v) => change('Mirror', refs, (it) => (it.flipH = v))} />
          <Toggle label="Upside down" value={!!item.flipV} onChange={(v) => change('Flip', refs, (it) => (it.flipV = v))} />
          <button type="button" class="btn small" onClick={() => change('Rotate 90°', refs, (it) => (it.rotation = (((it.rotation ?? 0) + 270) % 360) - 180))}>Rotate 90°</button>
        </div>
      )}
      {kind === 'clip' && (
        <Row label="Around it">
          <Select value={!item.background || item.background === 'black' ? 'black' : item.background === 'blur' ? 'blur' : 'colour'} options={[['black', 'Black'], ['blur', 'Blurred copy'], ['colour', 'Colour']]}
            onChange={(v) => change('Background', refs, (it) => (it.background = v === 'colour' ? '#1d3a8a' : v))} />
        </Row>
      )}
      {item.background && item.background.startsWith('#') && <Row label="Colour"><ColorInput label="Background colour" value={item.background} onChange={(v) => change('Background colour', refs, (it) => (it.background = v), 'bg')} /></Row>}
      <div class="sub">Motion</div>
      <ZoomPresets refs={refs} />
      <div class="buttons">
        <button type="button" class="btn small" data-testid="add-keyframe" title="Remember position and size at the playhead" onClick={() => {
          const t = local();
          change('Add keyframe', refs.slice(0, 1), (it) => {
            const now = placementAt(it, t);
            it.keyframes = (it.keyframes ?? []).filter((k: any) => Math.abs(k.t - t) > 0.5 / state.project!.fps);
            it.keyframes.push({ t, ...now });
            it.keyframes.sort((a: any, b: any) => a.t - b.t);
          });
        }}>◆ Keyframe here</button>
        {keys.length > 0 && <button type="button" class="btn small" onClick={() => change('Remove keyframes', refs, (it) => delete it.keyframes)}>Clear {keys.length}</button>}
      </div>
      {keys.length > 0 && <div class="chips">{keys.map((k: any) => <button type="button" class="chip" onClick={() => seek(item.start + k.t)}>◆ {k.t.toFixed(2)}s</button>)}</div>}
    </Section>
  );
}

const COLOR_SLIDERS: [keyof Color, string, number, number][] = [
  ['exposure', 'Exposure', -1.5, 1.5], ['contrast', 'Contrast', -0.8, 0.8], ['saturation', 'Saturation', -1, 1], ['temperature', 'Warmth', -1, 1],
  ['tint', 'Tint', -1, 1], ['highlights', 'Highlights', -0.6, 0.6], ['shadows', 'Shadows', -0.6, 0.6], ['fade', 'Fade', 0, 1], ['vignette', 'Vignette', 0, 1],
];

function ColorSections({ refs, item }: { refs: ops.Ref[]; item: any }) {
  const set = (label: string, fn: (it: any) => void, key?: string) => change(label, refs, fn, key);
  const chroma = item.chroma;
  return (
    <>
      <Section title="Colour" closed={!item.color && !item.look}>
        <Row label="Look"><Select value={item.look ?? 'none'} options={Object.entries(LOOKS).map(([id, l]) => [id, l.label] as [string, string])} onChange={(v) => set('Look', (it) => (v === 'none' ? delete it.look : (it.look = v)))} /></Row>
        {item.look && <Slider label="Strength" value={item.lookAmount ?? 1} min={0} max={1.5} reset={1} format={percent} onChange={(v) => set('Look strength', (it) => (it.lookAmount = v), 'la')} />}
        {COLOR_SLIDERS.map(([key, label, min, max]) => (
          <Slider label={label} value={item.color?.[key] ?? 0} min={min} max={max} reset={0} onChange={(v) => set(label, (it) => (it.color = { ...it.color, [key]: v }), key)} />
        ))}
        <Slider label="Blur" value={item.blur ?? 0} min={0} max={1} reset={0} onChange={(v) => set('Blur', (it) => (it.blur = v), 'blur')} />
        <button type="button" class="btn small" onClick={() => set('Reset colour', (it) => { delete it.color; delete it.look; delete it.lookAmount; delete it.blur; })}>Reset colour</button>
      </Section>
      <Section title="Green screen" closed={!chroma}>
        <Toggle label="Remove a colour" value={!!chroma} onChange={(v) => set('Green screen', (it) => (it.chroma = v ? { color: '#00ff00', tolerance: 0.3, softness: 0.15 } : null))} />
        {chroma && (
          <>
            <Row label="Colour"><ColorInput label="Key colour" value={chroma.color} onChange={(v) => set('Key colour', (it) => (it.chroma = { ...it.chroma, color: v }), 'kc')} /></Row>
            <Slider label="Range" value={chroma.tolerance} min={0} max={1} onChange={(v) => set('Key range', (it) => (it.chroma = { ...it.chroma, tolerance: v }), 'kt')} />
            <Slider label="Softness" value={chroma.softness} min={0} max={1} onChange={(v) => set('Key softness', (it) => (it.chroma = { ...it.chroma, softness: v }), 'ks')} />
          </>
        )}
      </Section>
      <Section title="Crop" closed={!item.crop}>
        {(['l', 'r', 't', 'b'] as const).map((side, i) => (
          <Slider label={['Left', 'Right', 'Top', 'Bottom'][i]} value={item.crop?.[side] ?? 0} min={0} max={0.45} reset={0} format={percent}
            onChange={(v) => set('Crop', (it) => (it.crop = { l: 0, r: 0, t: 0, b: 0, ...it.crop, [side]: v }), 'crop' + side)} />
        ))}
      </Section>
    </>
  );
}

function TransitionSection({ refs, item }: { refs: ops.Ref[]; item: any }) {
  const tr = item.transition;
  return (
    <Section title="Transition into this clip" closed={!tr}>
      <Row label="Type"><Select value={tr?.type ?? 'none'} options={[['none', 'None (hard cut)'], ...TRANSITIONS] as [string, string][]}
        onChange={(v) => change('Transition', refs, (it) => (v === 'none' ? delete it.transition : (it.transition = { type: v, duration: it.transition?.duration ?? 0.8 })))} /></Row>
      {tr && <Slider label="Length" value={tr.duration} min={0.1} max={3} step={0.05} format={(v) => v.toFixed(2) + 's'} onChange={(v) => change('Transition length', refs, (it) => (it.transition = { ...it.transition, duration: v }), 'trd')} />}
    </Section>
  );
}

const ANIMS: [TextAnim, string][] = [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['rise', 'Rise'], ['slide', 'Slide'], ['zoom', 'Zoom'], ['blur', 'Blur'], ['typewriter', 'Typewriter'], ['words', 'Word by word']];

function TitleInspector({ refs, item }: { refs: ops.Ref[]; item: Title }) {
  const set = (label: string, values: Partial<Title>, key?: string) => change(label, refs, (it) => Object.assign(it, values), key);
  return (
    <>
      <Section title="Text">
        <textarea aria-label="Title text" data-testid="title-text" rows={3} value={item.text} onInput={(e) => change('Edit text', refs.slice(0, 1), (it) => (it.text = e.currentTarget.value), 'text')} />
        <Row label="Font"><Select value={item.font ?? 'inter'} options={FONTS.map((f) => [f.id, f.label] as [string, string])} onChange={(font) => set('Font', { font })} /></Row>
        <Slider label="Size" value={item.size} min={0.02} max={0.4} step={0.002} format={(v) => String(Math.round(v * 1000))} onChange={(size) => set('Text size', { size }, 'size')} />
        <Row label="Colour"><ColorInput label="Text colour" value={item.color} onChange={(color) => set('Text colour', { color }, 'color')} /></Row>
        <Row label="Align"><Select value={item.align ?? 'center'} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(align) => set('Align', { align })} /></Row>
        <div class="buttons">
          <Toggle label="Italic" value={!!item.italic} onChange={(italic) => set('Italic', { italic })} />
          <Toggle label="CAPITALS" value={!!item.uppercase} onChange={(uppercase) => set('Capitals', { uppercase })} />
        </div>
      </Section>
      <Section title="Style">
        <Slider label="Outline" value={item.strokeWidth ?? 0} min={0} max={0.2} step={0.005} reset={0} onChange={(strokeWidth) => set('Outline', { strokeWidth }, 'sw')} />
        {!!item.strokeWidth && <Row label="Outline colour"><ColorInput label="Outline colour" value={item.strokeColor ?? '#000000'} onChange={(strokeColor) => set('Outline colour', { strokeColor }, 'sc')} /></Row>}
        <Slider label="Shadow" value={item.shadow ?? 0} min={0} max={1} reset={0} onChange={(shadow) => set('Shadow', { shadow }, 'sh')} />
        <Toggle label="Background box" value={!!item.bg} onChange={(v) => set('Background box', { bg: v ? '#000000' : null })} />
        {item.bg && (
          <>
            <Row label="Box colour"><ColorInput label="Box colour" value={item.bg} onChange={(bg) => set('Box colour', { bg }, 'bg')} /></Row>
            <Slider label="Box opacity" value={item.bgOpacity ?? 0.75} min={0.05} max={1} onChange={(bgOpacity) => set('Box opacity', { bgOpacity }, 'bgo')} />
          </>
        )}
        <Slider label="Wrap width" value={item.maxWidth ?? 0.92} min={0.15} max={1} format={percent} onChange={(maxWidth) => set('Wrap width', { maxWidth }, 'mw')} />
      </Section>
      <Section title="Position">
        <Slider label="Left–right" value={item.x} min={0} max={1} step={0.001} reset={0.5} onChange={(x) => set('Move text', { x }, 'x')} />
        <Slider label="Up–down" value={item.y} min={0} max={1} step={0.001} reset={0.5} onChange={(y) => set('Move text', { y }, 'y')} />
        <Slider label="Rotate" value={item.rotation ?? 0} min={-180} max={180} step={1} reset={0} format={(v) => `${Math.round(v)}°`} onChange={(rotation) => set('Rotate text', { rotation }, 'rot')} />
        <Slider label="Opacity" value={item.opacity ?? 1} min={0} max={1} reset={1} format={percent} onChange={(opacity) => set('Text opacity', { opacity }, 'op')} />
      </Section>
      <Section title="Animation">
        <Row label="Appear"><Select value={item.animIn ?? 'none'} options={ANIMS} onChange={(animIn) => { set('Entrance', { animIn }); seek(item.start); void play(item.start); }} /></Row>
        <Row label="Leave"><Select value={item.animOut ?? 'none'} options={ANIMS} onChange={(animOut) => set('Exit', { animOut })} /></Row>
        <Slider label="Speed" value={item.animDuration ?? 0.5} min={0.1} max={3} step={0.05} format={(v) => v.toFixed(2) + 's'} onChange={(animDuration) => set('Animation length', { animDuration }, 'ad')} />
      </Section>
      <Section title="Timing">
        <Row label="Starts at"><NumberInput value={item.start} min={0} suffix="s" onChange={(v) => change('Move title', refs.slice(0, 1), (it) => ops.setStart('title', it, v))} /></Row>
        <Row label="Ends at"><NumberInput value={item.end} min={0} suffix="s" onChange={(v) => change('Title length', refs.slice(0, 1), (it) => (it.end = Math.max(it.start + 0.1, v)))} /></Row>
      </Section>
    </>
  );
}

const FORMATS: [string, string, number, number][] = [
  ['1920x1080', 'Landscape 16:9 · 1080p', 1920, 1080], ['3840x2160', 'Landscape 16:9 · 4K', 3840, 2160], ['1280x720', 'Landscape 16:9 · 720p', 1280, 720],
  ['1080x1920', 'Vertical 9:16', 1080, 1920], ['1080x1080', 'Square 1:1', 1080, 1080], ['1080x1350', 'Portrait 4:5', 1080, 1350], ['2560x1080', 'Wide 21:9', 2560, 1080],
];

function ProjectInspector() {
  const p = state.project!;
  const key = `${p.width}x${p.height}`;
  const formats = FORMATS.map(([k, l]) => [k, l] as [string, string]);
  if (!FORMATS.some((f) => f[0] === key)) formats.push([key, `Custom ${p.width}×${p.height}`]);
  const rates = [...new Set([24, 25, 30, 50, 60, p.fps])].sort((a, b) => a - b);
  const markers = [...(p.markers ?? [])].sort((a, b) => a.t - b.t);
  const chapters = () => {
    const list = markers.map((m) => `${formatTime(m.t, p.fps, false)} ${m.label}`);
    if (!markers.length || markers[0].t > 0.5) list.unshift('00:00 Intro');
    void navigator.clipboard.writeText(list.join('\n')).then(() => toast('YouTube chapters copied'), () => toast(list.join('  ·  ')));
  };
  return (
    <>
      <Section title="Project">
        <Row label="Format"><Select value={key} options={formats} onChange={(v) => edit('Change format', (p) => { const f = FORMATS.find((x) => x[0] === v); if (f) { p.width = f[2]; p.height = f[3]; } })} /></Row>
        <Row label="Frame rate"><Select value={p.fps} options={rates.map((r) => [r, `${r} fps`] as [number, string])} onChange={(fps) => edit('Frame rate', (p) => (p.fps = fps))} /></Row>
        <Row label="Empty areas"><ColorInput label="Project background" value={p.background ?? '#000000'} onChange={(v) => edit('Background', (p) => (p.background = v), 'pbg')} /></Row>
        <Slider label="Master volume" value={p.masterVolume ?? 1} min={0} max={2} reset={1} format={percent} onChange={(v) => edit('Master volume', (p) => (p.masterVolume = v), 'mv')} />
        <Row label="Length"><span class="muted">{formatTime(projectDuration(p), p.fps)}</span></Row>
      </Section>
      <Section title={`Markers (${markers.length})`} closed={!markers.length}>
        <p class="hint">Press M to mark a moment. Markers become YouTube chapters.</p>
        {markers.map((m) => (
          <div class="caption-row" key={m.id}>
            <button type="button" class="time" onClick={() => seek(m.t)}>{formatTime(m.t, p.fps, false)}</button>
            <input aria-label="Marker name" value={m.label} onInput={(e) => { const label = e.currentTarget.value; edit('Rename marker', (p) => { const x = p.markers!.find((y) => y.id === m.id); if (x) x.label = label; }, 'mk' + m.id); }} />
            <button type="button" class="x" aria-label="Delete marker" onClick={() => edit('Delete marker', (p) => (p.markers = p.markers!.filter((y) => y.id !== m.id)))}>×</button>
          </div>
        ))}
        {markers.length > 0 && <button type="button" class="btn small" onClick={chapters}>Copy YouTube chapters</button>}
      </Section>
      <p class="hint pad">Select anything on the timeline or the picture to edit it here.</p>
    </>
  );
}

export function Inspector() {
  const s = useStore();
  const p = s.project;
  if (!p) return <aside class="inspector" />;
  const refs = [...s.selection].filter((r) => ops.find(p, r));
  const first = refs[0];
  const kind = first ? ops.splitRef(first).kind : null;
  const item = first ? ops.find(p, first) : null;
  const same = refs.filter((r) => ops.splitRef(r).kind === kind);
  const media = item?.mediaId ? mediaById(item.mediaId) : undefined;
  const names: Record<string, string> = { clip: 'Clip', audio: 'Sound', title: 'Title', overlay: 'Overlay', caption: 'Caption', marker: 'Marker' };
  const title = !item ? 'Project' : same.length > 1 ? `${same.length} × ${names[kind!]}` : media?.name ?? (item.kind ? `${item.kind[0].toUpperCase()}${item.kind.slice(1)}` : names[kind!]);
  const visual = kind === 'clip' || (kind === 'overlay' && (item.kind ?? 'media') === 'media');
  return (
    <aside class="inspector" aria-label="Inspector">
      <div class="inspector-title">
        <span title={title}>{title}</span>
        {item && <button type="button" class="btn small" onClick={() => actions.deleteSelection()}>Delete</button>}
      </div>
      <div class="inspector-body" key={first ?? 'project'}>
        {!item && <ProjectInspector />}
        {item && kind === 'title' && <TitleInspector refs={same} item={item} />}
        {item && (kind === 'clip' || kind === 'audio' || kind === 'overlay') && (
          <>
            {kind === 'overlay' && item.kind && item.kind !== 'media' && (
              <Section title={item.kind === 'blur' || item.kind === 'pixelate' ? 'Censor area' : 'Shape'}>
                <Slider label="Width" value={item.w ?? 0.3} min={0.02} max={1} step={0.002} format={percent} onChange={(v) => change('Width', same, (it) => (it.w = v), 'w')} />
                <Slider label="Height" value={item.h ?? 0.3} min={0.02} max={1} step={0.002} format={percent} onChange={(v) => change('Height', same, (it) => (it.h = v), 'h')} />
                {(item.kind === 'blur' || item.kind === 'pixelate') ? (
                  <>
                    <Slider label="Strength" value={item.amount ?? 0.5} min={0.05} max={1} onChange={(v) => change('Strength', same, (it) => (it.amount = v), 'am')} />
                    <Toggle label="Round" value={(item.radius ?? 0) >= 0.99} onChange={(v) => change('Round', same, (it) => (it.radius = v ? 1 : 0))} />
                  </>
                ) : (
                  <>
                    <Row label="Fill"><ColorInput label="Fill colour" value={item.fill ?? '#ff4d4d'} onChange={(v) => change('Fill colour', same, (it) => (it.fill = v), 'fill')} /></Row>
                    <Toggle label="Filled" value={item.fill !== 'none'} onChange={(v) => change('Filled', same, (it) => { it.fill = v ? '#ff4d4d' : 'none'; if (!v && !it.borderWidth) { it.borderWidth = 0.008; it.borderColor = '#ff3b57'; } })} />
                    <Slider label="Border" value={item.borderWidth ?? 0} min={0} max={0.05} step={0.001} reset={0} format={(v) => String(Math.round(v * 1000))} onChange={(v) => change('Border', same, (it) => (it.borderWidth = v), 'bw')} />
                    {!!item.borderWidth && <Row label="Border colour"><ColorInput label="Border colour" value={item.borderColor ?? '#ffffff'} onChange={(v) => change('Border colour', same, (it) => (it.borderColor = v), 'bc')} /></Row>}
                    {item.kind === 'rect' && <Slider label="Corners" value={item.radius ?? 0} min={0} max={1} reset={0} onChange={(v) => change('Corners', same, (it) => (it.radius = v), 'rad')} />}
                    <Slider label="Shadow" value={item.shadow ?? 0} min={0} max={1} reset={0} onChange={(v) => change('Shadow', same, (it) => (it.shadow = v), 'sd')} />
                  </>
                )}
              </Section>
            )}
            {kind !== 'audio' && <TransformSection refs={same} item={item} kind={kind} />}
            {kind === 'overlay' && visual && (
              <Section title="Frame">
                <Slider label="Corners" value={item.radius ?? 0} min={0} max={1} reset={0} onChange={(v) => change('Corners', same, (it) => (it.radius = v), 'rad')} />
                <Slider label="Border" value={item.borderWidth ?? 0} min={0} max={0.03} step={0.001} reset={0} format={(v) => String(Math.round(v * 1000))} onChange={(v) => change('Border', same, (it) => (it.borderWidth = v), 'bw')} />
                {!!item.borderWidth && <Row label="Border colour"><ColorInput label="Border colour" value={item.borderColor ?? '#ffffff'} onChange={(v) => change('Border colour', same, (it) => (it.borderColor = v), 'bc')} /></Row>}
                <Slider label="Shadow" value={item.shadow ?? 0} min={0} max={1} reset={0} onChange={(v) => change('Shadow', same, (it) => (it.shadow = v), 'sd')} />
                <Row label="Blend"><Select value={item.blend ?? 'normal'} options={[['normal', 'Normal'], ['screen', 'Screen'], ['multiply', 'Multiply'], ['overlay', 'Overlay'], ['lighten', 'Lighten'], ['add', 'Add']]} onChange={(v) => change('Blend', same, (it) => (it.blend = v))} /></Row>
              </Section>
            )}
            {kind !== 'audio' && !visual && <Section title="Fades"><Slider label="Fade in" value={item.fadeIn} min={0} max={Math.min(5, itemDuration(item))} step={0.05} format={(v) => v.toFixed(1) + 's'} onChange={(v) => change('Fade in', same, (it) => (it.fadeIn = v), 'fi')} /><Slider label="Fade out" value={item.fadeOut} min={0} max={Math.min(5, itemDuration(item))} step={0.05} format={(v) => v.toFixed(1) + 's'} onChange={(v) => change('Fade out', same, (it) => (it.fadeOut = v), 'fo')} /></Section>}
            {item.mediaId && <AudioSection refs={same} item={item} kind={kind} />}
            {media && media.type !== 'image' && <SpeedSection refs={same} item={item} />}
            {kind === 'clip' && <TransitionSection refs={same} item={item} />}
            {visual && <ColorSections refs={same} item={item} />}
            <TimingSection refs={same.slice(0, 1)} item={item} kind={kind} />
          </>
        )}
        {item && kind === 'caption' && (
          <Section title="Caption">
            <textarea aria-label="Caption text" rows={3} value={item.text} onInput={(e) => change('Edit caption', same.slice(0, 1), (it) => (it.text = e.currentTarget.value), 'cap')} />
            <p class="hint">Change the look of all captions in the Captions tab.</p>
          </Section>
        )}
        {item && kind === 'marker' && (
          <Section title="Marker">
            <Row label="Name"><input value={item.label} onInput={(e) => change('Rename marker', same.slice(0, 1), (it) => (it.label = e.currentTarget.value), 'mk')} /></Row>
          </Section>
        )}
      </div>
    </aside>
  );
}



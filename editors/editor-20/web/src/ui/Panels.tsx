/** Titles, captions, transitions, looks, shapes and helpers. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, Loader2, Scissors, Trash2, Upload, Wand2, ImageDown, ArrowRightToLine } from 'lucide-react';
import { api } from '../api.ts';
import { commit, edit, notify, saver, seek, select, store, transport, useEditor } from '../store/editor.ts';
import * as ops from '../store/ops.ts';
import { TITLE_PRESETS, SHAPE_PRESETS, addTitlePreset, addShapePreset, type TitlePreset } from './presets.ts';
import { generateCaptions, parseSrt, toSrt } from './transcribe.ts';
import { ColorField, Select, Slider, Toggle, IconButton, timecode } from './controls.tsx';
import { loadFonts, peaksById, thumbsOf } from '../engine/assets.ts';
import { useAssets } from './MediaPanel.tsx';
import { drawTitle, CAPTION_PRESETS, drawCaption, defaultCaptionStyle } from '../../../shared/text.ts';
import { FONTS } from '../../../shared/fonts.ts';
import { TRANSITIONS, drawTransition } from '../../../shared/transitions.ts';
import { applyKernel, kernelParams, LOOKS } from '../../../shared/color.ts';
import { drawShape, type Surface } from '../../../shared/render.ts';
import { endOf, sortedClips, speedOf } from '../../../shared/timeline.ts';
import type { Title } from '../../../shared/types.ts';

export const TITLE_DRAG = 'application/x-kerf-title';
export const TRANSITION_DRAG = 'application/x-kerf-transition';

function TitleTile({ preset }: { preset: TitlePreset }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadFonts().then(() => setReady(true)); }, []);
  const draw = (local: number) => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#23232a';
    ctx.fillRect(0, 0, c.width, c.height);
    const s = preset.style;
    const lines = s.text.split('\n').length;
    const t = { id: 'p', start: 0, end: preset.seconds, color: '#ffffff', ...s, x: 0.5, y: 0.5, size: Math.min(0.26 / Math.sqrt(lines), (s.size ?? 0.1) * 1.9), maxWidth: 0.94 } as Title;
    drawTitle(ctx, t, c.width, c.height, local, preset.seconds, (d) => d(ctx));
  };
  useEffect(() => draw(preset.seconds / 2), [ready]);
  const anim = useRef(0);
  return (
    <button type="button" className="preset" draggable data-testid={`title-${preset.id}`} title={`Add "${preset.label}" title at the playhead`}
      onClick={() => addTitlePreset(preset)}
      onDragStart={(e) => e.dataTransfer.setData(TITLE_DRAG, preset.id)}
      onPointerEnter={() => {
        const t0 = performance.now();
        const step = () => {
          const t = ((performance.now() - t0) / 1000) % (preset.seconds + 0.3);
          draw(Math.min(t, preset.seconds - 0.001));
          anim.current = requestAnimationFrame(step);
        };
        step();
      }}
      onPointerLeave={() => { cancelAnimationFrame(anim.current); draw(preset.seconds / 2); }}>
      <canvas ref={ref} width={240} height={135} />
      <span>{preset.label}</span>
    </button>
  );
}

export function TextPanel() {
  return (
    <div className="panel-body">
      <p className="note">Click to add at the playhead, then drag it on the picture to place it.</p>
      <div className="presets">{TITLE_PRESETS.map((p) => <TitleTile key={p.id} preset={p} />)}</div>
    </div>
  );
}

// ------------------------------------------------------------ captions

function CaptionPreview({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { void loadFonts().then(() => setReady(true)); }, []);
  useEffect(() => {
    const c = ref.current!;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#23232a';
    ctx.fillRect(0, 0, c.width, c.height);
    const preset = CAPTION_PRESETS.find((p) => p.id === id)!;
    drawCaption(ctx, { id: 'c', start: 0, end: 3, text: 'so good to see' }, { ...preset.style, size: preset.style.size * 2.1, y: 0.5 }, c.width, c.height, 1.4);
  }, [id, ready]);
  return <canvas ref={ref} width={240} height={100} />;
}

export function CaptionsPanel() {
  const { captions, style, project } = useEditor((s) => ({ captions: s.project?.captions, style: s.project?.captionStyle, project: !!s.project }));
  const [available, setAvailable] = useState(true);
  const [language, setLanguage] = useState('');
  const [words, setWords] = useState(5);
  const [progress, setProgress] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { api.speech().then((s) => setAvailable(s.available)).catch(() => {}); }, []);
  if (!project) return null;
  const current = style ?? defaultCaptionStyle();
  const setStyle = (change: Partial<typeof current>, key?: string) => edit((p) => ({ ...p, captionStyle: { ...(p.captionStyle ?? defaultCaptionStyle()), ...change } }), key);
  const run = async () => {
    setProgress(0);
    try { await saver.flush(); await generateCaptions(language, words, setProgress); }
    catch (err) { notify((err as Error).message, 'error'); }
    setProgress(null);
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toSrt(captions!)], { type: 'text/plain' }));
    a.download = `${store.state.project!.name}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className="panel-body">
      <h3>Automatic captions</h3>
      {available ? (
        <>
          <Select label="Spoken language" value={language} onChange={setLanguage} options={[
            { id: '', label: 'Detect' }, { id: 'en', label: 'English' }, { id: 'de', label: 'German' }, { id: 'es', label: 'Spanish' }, { id: 'fr', label: 'French' },
            { id: 'it', label: 'Italian' }, { id: 'pt', label: 'Portuguese' }, { id: 'nl', label: 'Dutch' }, { id: 'pl', label: 'Polish' }, { id: 'tr', label: 'Turkish' },
            { id: 'ru', label: 'Russian' }, { id: 'ja', label: 'Japanese' }, { id: 'zh', label: 'Chinese' }, { id: 'hi', label: 'Hindi' }, { id: 'ar', label: 'Arabic' },
          ]} />
          <Slider label="Words per caption" value={words} min={1} max={10} step={1} onChange={setWords} />
          <button type="button" className="primary wide" disabled={progress !== null} onClick={() => void run()} data-testid="generate-captions">
            {progress === null ? <><Wand2 size={15} /> {captions?.length ? 'Generate again' : 'Generate from speech'}</> : <><Loader2 size={15} className="spin" /> Listening… {Math.round(progress * 100)}%</>}
          </button>
          <p className="note">Runs on your computer. Nothing is uploaded elsewhere.</p>
        </>
      ) : <p className="note">The speech model is not installed. Run <code>./setup.sh</code> with an internet connection to enable this. You can still import subtitle files.</p>}
      <div className="button-row">
        <button type="button" onClick={() => file.current?.click()}><Upload size={14} /> Import SRT</button>
        <button type="button" onClick={download} disabled={!captions?.length}><Download size={14} /> Save SRT</button>
      </div>
      <input ref={file} type="file" hidden accept=".srt,.vtt" onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        const list = parseSrt(await f.text());
        if (!list.length) return notify('No captions found in that file', 'error');
        edit((p) => ({ ...p, captions: list, captionStyle: p.captionStyle ?? defaultCaptionStyle() }));
        commit();
      }} />
      <h3>Style</h3>
      <div className="presets two">
        {CAPTION_PRESETS.map((p) => (
          <button key={p.id} type="button" className={`preset ${current.preset === p.id ? 'active' : ''}`} onClick={() => { setStyle(p.style); commit(); }}>
            <CaptionPreview id={p.id} /><span>{p.label}</span>
          </button>
        ))}
      </div>
      <Slider label="Size" value={current.size} min={0.02} max={0.15} step={0.001} scale={100} digits={1} onChange={(v) => setStyle({ size: v }, 'capsize')} />
      <Slider label="Height on screen" value={current.y} min={0.08} max={0.94} step={0.005} scale={100} unit="%" onChange={(v) => setStyle({ y: v }, 'capy')} />
      <Select label="Font" value={current.font} onChange={(v) => setStyle({ font: v })} options={FONTS.map((f) => ({ id: f.id, label: f.label }))} />
      <ColorField label="Text" value={current.color} onChange={(v) => setStyle({ color: v }, 'capcolor')} />
      <ColorField label="Highlight" value={current.highlight} onChange={(v) => setStyle({ highlight: v }, 'caphl')} />
      <Toggle label="Capital letters" checked={current.uppercase} onChange={(v) => setStyle({ uppercase: v })} />
      {!!captions?.length && (
        <>
          <h3>{captions.length} captions <IconButton title="Remove all captions" onClick={() => { edit((p) => ({ ...p, captions: [] })); commit(); }}><Trash2 size={13} /></IconButton></h3>
          <div className="caption-list">
            {captions.slice(0, 600).map((c) => (
              <div key={c.id} className="caption-row">
                <button type="button" className="time" onClick={() => { seek(c.start); select([{ kind: 'caption', id: c.id }]); }}>{timecode(c.start, 30).slice(3, 8)}</button>
                <textarea rows={1} defaultValue={c.text} key={c.text} aria-label="Caption text"
                  onBlur={(e) => { if (e.target.value !== c.text) { edit((p) => ops.patch(p, { kind: 'caption', id: c.id }, { text: e.target.value, words: undefined })); commit(); } }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ transitions

function demoPicture(a: string, b: string, letter: string): Surface {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 90;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 160, 90);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 160, 90);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = "700 40px 'Kerf UI', sans-serif";
  ctx.textAlign = 'center';
  ctx.fillText(letter, 80, 60);
  return { canvas, ctx };
}

/** Put a transition on the cut at or before a clip. */
export function applyTransition(type: string, clipId?: string): void {
  const p = store.state.project!;
  const clips = sortedClips(p);
  let id = clipId ?? store.state.selection.find((r) => r.kind === 'clip')?.id ?? store.state.transitionClip ?? undefined;
  if (!id) {
    // The cut nearest the playhead.
    const later = clips.slice(1);
    later.sort((a, b) => Math.abs(a.start - transport.time) - Math.abs(b.start - transport.time));
    id = later[0]?.id ?? clips[0]?.id;
  }
  if (!id) return notify('Add clips to the timeline first');
  const clip = p.clips.find((c) => c.id === id)!;
  edit((d) => ops.patch(d, { kind: 'clip', id: id! }, { transition: { type, duration: clip.transition?.duration ?? 0.8 } }));
  commit();
  store.set({ transitionClip: id, selection: [] });
  seek(Math.max(0, clip.start - 0.4));
}

function TransitionTile({ type, label }: { type: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const anim = useRef(0);
  const scene = useMemo(() => {
    const surfaces = new Map<string, Surface>();
    const env = {
      surface: (name: string, w: number, h: number) => {
        let s = surfaces.get(name);
        if (!s) {
          const canvas = document.createElement('canvas');
          s = { canvas, ctx: canvas.getContext('2d')! };
          surfaces.set(name, s);
        }
        s.canvas.width = w;
        s.canvas.height = h;
        return s;
      },
    } as any;
    return { a: demoPicture('#ff6a3d', '#7a1f6c', 'A'), b: demoPicture('#1f7a8c', '#0b1d3a', 'B'), env };
  }, []);
  const draw = (p: number) => drawTransition(ref.current!.getContext('2d')!, type, p, scene.a, scene.b, 160, 90, scene.env);
  useEffect(() => draw(0.5), []);
  return (
    <button type="button" className="preset" draggable data-testid={`transition-${type}`} title={`Use ${label}`}
      onClick={() => applyTransition(type)}
      onDragStart={(e) => e.dataTransfer.setData(TRANSITION_DRAG, type)}
      onPointerEnter={() => {
        const t0 = performance.now();
        const step = () => {
          const t = ((performance.now() - t0) / 1000) % 1.6;
          draw(Math.max(0, Math.min(1, (t - 0.3) / 1)));
          anim.current = requestAnimationFrame(step);
        };
        step();
      }}
      onPointerLeave={() => { cancelAnimationFrame(anim.current); draw(0.5); }}>
      <canvas ref={ref} width={160} height={90} />
      <span>{label}</span>
    </button>
  );
}

export function TransitionsPanel() {
  return (
    <div className="panel-body">
      <p className="note">Click to use it on the cut nearest the playhead, or drag it onto a cut in the timeline.</p>
      <div className="presets two">{TRANSITIONS.map((t) => <TransitionTile key={t.id} type={t.id} label={t.label} />)}</div>
    </div>
  );
}

// ------------------------------------------------------------ looks

function LookTile({ id, label, base, active, onPick }: { id: string; label: string; base: ImageData | null; active: boolean; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!base) return;
    const ctx = ref.current!.getContext('2d')!;
    const out = new ImageData(base.width, base.height);
    applyKernel(base.data, out.data, base.width, base.height, kernelParams(id ? { look: id } : {}));
    ctx.putImageData(out, 0, 0);
  }, [base, id]);
  return (
    <button type="button" className={`preset ${active ? 'active' : ''}`} onClick={onPick} data-testid={`look-${id || 'none'}`}>
      <canvas ref={ref} width={160} height={90} />
      <span>{label}</span>
    </button>
  );
}

export function LooksPanel() {
  const { selection, project, media } = useEditor((s) => ({ selection: s.selection, project: s.project, media: s.media }));
  useAssets();
  const targets = selection.filter((r) => r.kind === 'clip' || r.kind === 'overlay');
  const first = targets[0] && project ? (ops.find(project, targets[0]) as any) : project?.clips[0];
  const thumbs = first && media[first.mediaId] ? thumbsOf(media[first.mediaId]!) : undefined;
  const base = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    if (thumbs) ctx.drawImage(thumbs.image, 0, 0, thumbs.width, thumbs.height, 0, 0, 160, 90);
    else {
      const g = ctx.createLinearGradient(0, 0, 0, 90);
      g.addColorStop(0, '#6fb5ee'); g.addColorStop(0.55, '#f2c49a'); g.addColorStop(0.56, '#4f7a45'); g.addColorStop(1, '#22331f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 160, 90);
      ctx.fillStyle = '#e8b48f';
      ctx.beginPath(); ctx.arc(80, 48, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b8323a';
      ctx.fillRect(58, 66, 44, 24);
    }
    return ctx.getImageData(0, 0, 160, 90);
  }, [thumbs]);
  const current = first?.color?.look ?? '';
  const pick = (look: string, all = false) => {
    if (!project) return;
    const list = all || !targets.length ? [...project.clips.map((c) => ({ kind: 'clip' as const, id: c.id })), ...(all ? (project.overlays ?? []).map((o) => ({ kind: 'overlay' as const, id: o.id })) : [])] : targets;
    if (!list.length) return notify('Add a clip first');
    edit((p) => list.reduce((d, ref) => ops.patch(d, ref, (i: any) => ({ ...i, color: { ...i.color, look: look || undefined, lookAmount: i.color?.lookAmount ?? 1 } })), p));
    commit();
  };
  return (
    <div className="panel-body">
      <p className="note">{targets.length ? 'Applies to the selected clips.' : 'Nothing is selected, so a look applies to every clip on the main track.'}</p>
      <div className="presets two">
        <LookTile id="" label="Original" base={base} active={!current} onPick={() => pick('')} />
        {LOOKS.map((l) => <LookTile key={l.id} id={l.id} label={l.label} base={base} active={current === l.id} onPick={() => pick(l.id)} />)}
      </div>
      {current && (
        <>
          <Slider label="Strength" value={first?.color?.lookAmount ?? 1} min={0} max={1} scale={100} unit="%"
            onChange={(v) => edit((p) => (targets.length ? targets : p.clips.map((c) => ({ kind: 'clip' as const, id: c.id }))).reduce((d, ref) => ops.patch(d, ref, (i: any) => ({ ...i, color: { ...i.color, lookAmount: v } })), p), 'lookamount')} />
          <button type="button" className="wide" onClick={() => pick(current, true)}>Apply to all clips</button>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ elements

function ShapeTile({ preset }: { preset: (typeof SHAPE_PRESETS)[number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.fillStyle = '#23232a';
    ctx.fillRect(0, 0, 160, 90);
    const s = preset.shape;
    const full = s.w === 1;
    drawShape(ctx, { ...s, id: 'p', start: 0, end: 1, x: 0.5, y: 0.5, w: full ? 0.8 : Math.min(0.8, s.w * 1.6), h: full ? 0.8 : Math.min(0.8, s.h * 1.6), strokeWidth: s.strokeWidth * 2.4, animIn: null, color: s.color === '#141418' ? '#5a5a66' : s.color }, 160, 90, 0.5, 1);
  }, []);
  return (
    <button type="button" className="preset" data-testid={`shape-${preset.id}`} onClick={() => addShapePreset(preset)}>
      <canvas ref={ref} width={160} height={90} />
      <span>{preset.label}</span>
    </button>
  );
}

export function ElementsPanel() {
  const background = useEditor((s) => s.project?.background ?? '#000000');
  return (
    <div className="panel-body">
      <h3>Callouts and shapes</h3>
      <div className="presets two">{SHAPE_PRESETS.map((p) => <ShapeTile key={p.id} preset={p} />)}</div>
      <h3>Background</h3>
      <p className="note">Shown in gaps and around clips that do not fill the picture.</p>
      <ColorField label="Colour" value={background} onChange={(v) => edit((p) => ({ ...p, background: v }), 'bg')} />
    </div>
  );
}

// ------------------------------------------------------------ assist

interface Range { from: number; to: number }

/** Quiet stretches in the main track, in timeline seconds. */
export function findSilences(threshold: number, minPause: number, padding: number): Range[] {
  const p = store.state.project!;
  const out: Range[] = [];
  const limit = 255 * 10 ** (threshold / 20);
  for (const clip of p.clips) {
    const m = store.state.media[clip.mediaId];
    if (!m?.hasAudio || clip.muted || clip.reverse) continue;
    const peaks = peaksById(clip.mediaId);
    if (!peaks) continue;
    const speed = speedOf(clip);
    const a = Math.floor(clip.in * 100);
    const b = Math.min(peaks.length, Math.ceil(clip.out * 100));
    let quietFrom: number | null = null;
    for (let i = a; i <= b; i++) {
      const quiet = i < b && peaks[i]! <= limit;
      if (quiet && quietFrom === null) quietFrom = i;
      if (!quiet && quietFrom !== null) {
        const s = quietFrom / 100;
        const e = i / 100;
        quietFrom = null;
        if ((e - s) / speed < minPause) continue;
        // Keep a little air around speech, except where the clip itself begins or ends.
        const from = clip.start + Math.max(0, (s - clip.in) / speed + (s <= clip.in + 0.02 ? 0 : padding));
        const to = Math.min(endOf(clip), clip.start + (e - clip.in) / speed - (e >= clip.out - 0.02 ? 0 : padding));
        const f = (t: number) => Math.round(t * p.fps) / p.fps;
        if (f(to) - f(from) > 2 / p.fps) out.push({ from: f(from), to: f(to) });
      }
    }
  }
  return out.sort((x, y) => x.from - y.from);
}

export function AssistPanel() {
  const { project } = useEditor((s) => ({ project: s.project }));
  const [threshold, setThreshold] = useState(-36);
  const [minPause, setMinPause] = useState(0.6);
  const [padding, setPadding] = useState(0.15);
  useAssets();
  if (!project) return null;
  const silences = findSilences(threshold, minPause, padding);
  const total = silences.reduce((n, r) => n + r.to - r.from, 0);
  const cut = () => {
    edit((p) => [...silences].reverse().reduce((d, r) => ops.cutRange(d, r.from, r.to), p));
    commit();
    notify(`Removed ${silences.length} pauses (${total.toFixed(1)} s)`);
  };
  const chapters = [...(project.markers ?? [])].sort((a, b) => a.t - b.t);
  const chapterText = [...(chapters[0] && chapters[0].t > 0.5 ? [{ t: 0, label: 'Intro' }] : []), ...chapters]
    .map((m) => `${Math.floor(m.t / 60)}:${String(Math.floor(m.t % 60)).padStart(2, '0')} ${m.label}`).join('\n');
  return (
    <div className="panel-body">
      <h3><Scissors size={13} /> Remove silences</h3>
      <p className="note">Jump-cut the pauses out of your talking clips.</p>
      <Slider label="Silence below" value={threshold} min={-60} max={-20} step={1} unit=" dB" onChange={setThreshold} />
      <Slider label="Shortest pause" value={minPause} min={0.2} max={3} step={0.05} unit=" s" digits={2} onChange={setMinPause} />
      <Slider label="Keep around speech" value={padding} min={0} max={0.5} step={0.01} unit=" s" digits={2} onChange={setPadding} />
      <button type="button" className="primary wide" disabled={!silences.length} onClick={cut} data-testid="remove-silences">
        {silences.length ? `Remove ${silences.length} pauses (${total.toFixed(1)} s)` : 'No pauses found'}
      </button>
      <h3><ArrowRightToLine size={13} /> Gaps</h3>
      <button type="button" className="wide" onClick={() => { edit((p) => ops.closeGaps(p)); commit(); }}>Close all gaps on the main track</button>
      <h3><Copy size={13} /> YouTube chapters</h3>
      {chapters.length ? (
        <>
          {chapters.map((m) => (
            <div className="caption-row" key={m.id}>
              <button type="button" className="time" onClick={() => seek(m.t)}>{Math.floor(m.t / 60)}:{String(Math.floor(m.t % 60)).padStart(2, '0')}</button>
              <input aria-label="Chapter name" defaultValue={m.label} onBlur={(e) => { if (e.target.value !== m.label) { edit((p) => ({ ...p, markers: p.markers!.map((x) => (x.id === m.id ? { ...x, label: e.target.value } : x)) })); commit(); } }} />
              <IconButton title="Remove marker" onClick={() => { edit((p) => ({ ...p, markers: p.markers!.filter((x) => x.id !== m.id) })); commit(); }}><Trash2 size={12} /></IconButton>
            </div>
          ))}
          <button type="button" className="wide" onClick={() => { void navigator.clipboard.writeText(chapterText).then(() => notify('Chapters copied')); }}>Copy chapter list</button>
          <pre className="chapters">{chapterText}</pre>
        </>
      ) : <p className="note">Press <kbd>M</kbd> to mark a chapter at the playhead.</p>}
      <h3><ImageDown size={13} /> Thumbnail</h3>
      <button type="button" className="wide" onClick={async () => {
        await saver.flush();
        const a = document.createElement('a');
        a.href = `/api/projects/${project.id}/still?t=${transport.time}`;
        a.download = `${project.name} thumbnail.png`;
        a.click();
      }}>Save this frame as PNG</button>
    </div>
  );
}

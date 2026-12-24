import { useEffect, useRef, useState } from 'preact/hooks';
import { drawText, DEFAULT_CAPTION } from '../../../shared/render.ts';
import { itemEnd } from '../../../shared/timeline.ts';
import { applyPixelOps } from '../../../shared/pixels.ts';
import type { EffectType, Media, Title } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { edit, findItem, importFiles, refreshMedia, set, state, toast, uid, useStore } from '../store.ts';
import * as ops from '../ops.ts';
import { player } from '../engine/player.ts';
import { LOOKS, STICKERS, TITLE_PRESETS, TRANSITIONS } from '../presets.ts';
import { EFFECTS, MUSIC } from '../synth.ts';
import { Icon, IconButton, Modal, clock } from './common.tsx';
import { thumbsOf } from './timelineArt.ts';
import { effectName } from './Timeline.tsx';

const TABS = [['media', 'media', 'Media'], ['titles', 'text', 'Titles'], ['transitions', 'transition', 'Transitions'], ['looks', 'looks', 'Looks'], ['effects', 'effects', 'Effects'], ['captions', 'captions', 'Captions'], ['audio', 'music', 'Sounds']] as const;

export function Library() {
  const s = useStore();
  return (
    <section class="library" aria-label="Library">
      <nav>
        {TABS.map(([id, icon, label]) => <button class={s.panel === id ? 'on' : ''} onClick={(e) => { set({ panel: id }); e.currentTarget.blur(); }}><Icon n={icon} size={18} /><span>{label}</span></button>)}
      </nav>
      <div class="panel">
        {s.panel === 'media' && <MediaPanel />}
        {s.panel === 'titles' && <TitlesPanel />}
        {s.panel === 'transitions' && <TransitionsPanel />}
        {s.panel === 'looks' && <LooksPanel />}
        {s.panel === 'effects' && <EffectsPanel />}
        {s.panel === 'captions' && <CaptionsPanel />}
        {s.panel === 'audio' && <SoundsPanel />}
      </div>
    </section>
  );
}

export const pickFiles = () => dispatchEvent(new Event('cr:import'));

function MediaPanel() {
  const s = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const list = [...s.media.values()].filter((m) => (filter === 'all' || m.type === filter) && m.name.toLowerCase().includes(query.toLowerCase())).sort((a, b) => b.createdAt - a.createdAt);
  const used = new Set([...s.project!.clips, ...s.project!.audio, ...(s.project!.overlays ?? [])].map((c) => c.mediaId));
  return (
    <>
      <div class="panel-bar">
        <button class="primary" onClick={pickFiles}><Icon n="upload" /> Import</button>
        <Recorder />
      </div>
      <div class="panel-bar">
        <input type="search" placeholder="Search media" aria-label="Search media" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
        <select aria-label="Show" value={filter} onChange={(e) => { setFilter(e.currentTarget.value as any); e.currentTarget.blur(); }}>
          <option value="all">All</option><option value="video">Videos</option><option value="audio">Sounds</option><option value="image">Pictures</option>
        </select>
      </div>
      {s.uploads.map((u) => <div class="upload" key={u.key}><span>{u.name}</span><progress value={u.progress} max={1} /></div>)}
      {!list.length && !s.uploads.length && (
        <button class="dropzone" onClick={pickFiles}><Icon n="upload" size={26} /><b>Drop files here</b><span>Videos, music and pictures, up to 2 GB each</span></button>
      )}
      <div class="grid">{list.map((m) => <MediaCard key={m.id} m={m} used={used.has(m.id)} />)}</div>
    </>
  );
}

function MediaCard({ m, used }: { m: Media; used: boolean }) {
  const [hover, setHover] = useState(0);
  const s = useStore();
  const t = m.type !== 'audio' && m.status !== 'processing' ? thumbsOf(m.id) : null;
  let thumb = null;
  if (t) {
    const i = m.type === 'image' ? 0 : Math.min(t.count - 1, Math.floor((hover || 0.08) * t.count));
    const scale = Math.max(112 / t.tw, 63 / t.th);
    const w = t.tw * scale, h = t.th * scale;
    thumb = <div class="sprite" style={{ width: w, height: h, backgroundImage: `url(${t.img.src})`, backgroundSize: `${t.img.width * scale}px ${t.img.height * scale}px`, backgroundPosition: `${-(i % t.cols) * w}px ${-Math.floor(i / t.cols) * h}px` }} />;
  }
  const remove = async (e: Event) => {
    e.stopPropagation();
    try { await api.deleteMedia(m.id); await refreshMedia(); toast(`${m.name} deleted`); }
    catch (err) { toast(used ? 'This file is used in this video. Remove it from the timeline first.' : (err as Error).message, true); }
  };
  return (
    <div class={`card ${m.type}`} draggable tabIndex={0} title={`${m.name}\nDouble-click to add, or drag to the timeline`}
      onDragStart={(e) => { e.dataTransfer!.setData('application/x-media', m.id); e.dataTransfer!.effectAllowed = 'copy'; }}
      onDblClick={() => ops.addMedia(m.id)} onKeyDown={(e) => { if (e.key === 'Enter') ops.addMedia(m.id); }}>
      <div class="thumb" onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover((e.clientX - r.left) / r.width); }} onMouseLeave={() => setHover(0)}>
        {thumb ?? <Icon n={m.type === 'audio' ? 'music' : 'media'} size={26} />}
        {m.duration != null && <time>{clock(m.duration)}</time>}
        {m.status === 'processing' && <div class="prep"><progress value={m.progress} max={1} />Preparing</div>}
        {m.status === 'error' && <div class="prep bad" title={m.error ?? ''}>Damaged file</div>}
        {used && <span class="used">In video</span>}
        <div class="acts">
          <button title="Add to the timeline" aria-label={`Add ${m.name}`} onClick={(e) => { e.stopPropagation(); ops.addMedia(m.id); }}><Icon n="plus" size={13} /></button>
          {m.type !== 'audio' && <button title="Add on top (picture in picture)" aria-label={`Add ${m.name} as overlay`} onClick={(e) => { e.stopPropagation(); ops.addMedia(m.id, { kind: 'overlay' }); }}><Icon n="copy" size={13} /></button>}
          <button title="Delete from the library" aria-label={`Delete ${m.name}`} onClick={remove}><Icon n="trash" size={13} /></button>
        </div>
      </div>
      <span class="name">{m.name}</span>
      {s.uploads.length < 0}
    </div>
  );
}

function Recorder() {
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number; at: number } | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (!rec) return; const i = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(i); }, [rec]);
  const start = async () => {
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { return toast('The microphone is not available. Allow access in the browser and try again.', true); }
    const r = new MediaRecorder(stream);
    const parts: Blob[] = [];
    const at = player.time;
    r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      player.pause();
      const name = `Voiceover ${new Date().toLocaleTimeString().replace(/:/g, '.')}.webm`;
      const [m] = await importFiles([{ blob: new Blob(parts, { type: r.mimeType }), name }]);
      if (m) ops.addMedia(m.id, { kind: 'audio', at });
    };
    r.start(500);
    setRec({ r, started: performance.now(), at });
    player.play();
  };
  if (!rec) return <button title="Record your voice while the video plays" onClick={start}><Icon n="mic" /> Record voice</button>;
  return <button class="recording" onClick={() => { rec.r.stop(); setRec(null); }}>● Stop {clock((performance.now() - rec.started) / 1000)}</button>;
}

function TitleSwatch({ preset }: { preset: Partial<Title> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    const draw = () => {
      if (!alive || !ref.current) return;
      const c = ref.current, ctx = c.getContext('2d')!;
      ctx.clearRect(0, 0, c.width, c.height);
      const t = { ...preset, id: 'x', start: 0, end: 10, x: 0.5, y: 0.5, size: Math.min(0.34, (preset.size ?? 0.1) * 2.6), maxWidth: 0.95, animIn: 'none', animOut: 'none' } as Title;
      if ((preset.size ?? 0) > 0.15) t.size = 0.34;
      drawText(ctx, c.width, c.height, t, 5);
    };
    draw();
    void document.fonts.ready.then(() => setTimeout(draw, 100));
    return () => { alive = false; };
  }, []);
  return <canvas ref={ref} width={224} height={126} />;
}

function TitlesPanel() {
  return (
    <>
      <div class="panel-bar"><button class="primary" onClick={() => ops.addTitle(TITLE_PRESETS[0].preset)}><Icon n="plus" /> Add title</button><small class="note">T</small></div>
      <div class="grid">
        {TITLE_PRESETS.filter((t) => t.name !== 'Sticker').map((t) => (
          <button class="tile" onClick={() => ops.addTitle(t.preset)}><TitleSwatch preset={t.preset} /><span>{t.name}</span></button>
        ))}
      </div>
      <h4>Stickers</h4>
      <div class="stickers">{STICKERS.map((e) => <button onClick={() => ops.addTitle({ ...TITLE_PRESETS.find((t) => t.name === 'Sticker')!.preset, text: e })}>{e}</button>)}</div>
    </>
  );
}

function TransitionsPanel() {
  return (
    <>
      <p class="note">Applies to the cut next to the selected clip, or the cut nearest the playhead.</p>
      <div class="grid">
        {TRANSITIONS.map(([type, name]) => (
          <button class="tile" onClick={() => ops.setTransition(null, type)}><div class={`trdemo ${type}`}><i>A</i><b>B</b></div><span>{name}</span></button>
        ))}
      </div>
      <div class="panel-bar">
        <button onClick={() => ops.setTransition(null, null)}>Remove</button>
        <button onClick={() => {
          const sorted = [...state.project!.clips].sort((a, b) => a.start - b.start);
          const ids = sorted.filter((c, i) => i > 0 && Math.abs(itemEnd(sorted[i - 1]) - c.start) < 0.002).map((c) => c.id);
          if (!ids.length) return toast('There are no touching clips yet.');
          edit((d) => { for (const c of d.clips) if (ids.includes(c.id)) c.transition ??= { type: 'dissolve', duration: 0.6 }; });
          toast(`Added transitions to ${ids.length} cuts.`);
        }}>Dissolve on all cuts</button>
      </div>
    </>
  );
}

function LookSwatch({ color }: { color: any }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!, x = c.getContext('2d', { willReadFrequently: true })!;
    const g = x.createLinearGradient(0, 0, 0, 63);
    g.addColorStop(0, '#5b93d6'); g.addColorStop(0.62, '#f1c9a2');
    x.fillStyle = g; x.fillRect(0, 0, 112, 63);
    x.fillStyle = '#ffd98a'; x.beginPath(); x.arc(82, 26, 9, 0, 7); x.fill();
    x.fillStyle = '#3f7a54'; x.beginPath(); x.moveTo(0, 63); x.lineTo(34, 24); x.lineTo(70, 63); x.fill();
    x.fillStyle = '#2b5a46'; x.beginPath(); x.moveTo(30, 63); x.lineTo(74, 35); x.lineTo(112, 63); x.fill();
    x.fillStyle = '#d9574a'; x.fillRect(16, 48, 9, 9);
    const d = x.getImageData(0, 0, 112, 63);
    applyPixelOps(d.data, 112, 63, { color });
    x.putImageData(d, 0, 0);
  }, []);
  return <canvas ref={ref} width={112} height={63} />;
}

function LooksPanel() {
  const apply = (color: any, name: string) => {
    let refs = state.selection.filter((r) => r.kind === 'clip' || r.kind === 'overlay');
    if (!refs.length) refs = state.project!.clips.filter((c) => player.time >= c.start && player.time < itemEnd(c)).map((c) => ({ kind: 'clip' as const, id: c.id }));
    if (!refs.length) return toast('Select a clip first.');
    edit((d) => { for (const r of refs) { const c = findItem(d, r); c.color = { ...color }; if (!Object.keys(color).length) delete c.color; } });
    ops.select(refs);
    toast(`${name} applied`);
  };
  return (
    <>
      <p class="note">Applies to the selected clips. Fine-tune in the panel on the right.</p>
      <div class="grid">{LOOKS.map((l) => <button class="tile" onClick={() => apply(l.color, l.name)}><LookSwatch color={l.color} /><span>{l.name}</span></button>)}</div>
      <div class="panel-bar"><button onClick={() => {
        const src = state.selection.length ? findItem(state.project!, state.selection[0]) : null;
        if (!src?.mediaId) return toast('Select the clip whose color you want to copy.');
        edit((d) => { for (const c of [...d.clips, ...(d.overlays ?? [])]) { if (src.color) c.color = { ...src.color }; else delete c.color; } });
        toast('Color applied to all clips.');
      }}>Apply selected clip's color to all</button></div>
    </>
  );
}

const FX: [EffectType, string][] = [['zoom', 'Punch in on a detail'], ['blur', 'Hide a face or a number'], ['pixelate', 'Censor with blocks'], ['spotlight', 'Darken everything else'], ['arrow', 'Point at something'], ['rect', 'Frame something'], ['ellipse', 'Circle something'], ['highlight', 'Mark a line of text'], ['progress', 'Shows how far the video is']];

function EffectsPanel() {
  return (
    <>
      <p class="note">Added at the playhead. Drag them into place on the picture.</p>
      <div class="list">{FX.map(([type, hint]) => <button class="row-btn" onClick={() => ops.addEffect(type)}><b>{effectName(type)}</b><span>{hint}</span></button>)}</div>
    </>
  );
}

function CaptionsPanel() {
  const s = useStore();
  const p = s.project!;
  const captions = p.captions ?? [];
  const [script, setScript] = useState(false);
  const [text, setText] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const style = { ...DEFAULT_CAPTION, ...p.captionStyle };
  const PRESETS: [string, any][] = [
    ['Classic', { ...DEFAULT_CAPTION, highlightColor: null, bg: null }],
    ['Word pop', { ...DEFAULT_CAPTION, font: 'Montserrat', weight: 900, size: 0.07, y: 0.74, uppercase: true, strokeWidth: 0.22, highlightColor: '#ffd02e', bg: null }],
    ['Box', { ...DEFAULT_CAPTION, font: 'Inter', weight: 600, size: 0.047, strokeWidth: 0, highlightColor: null, bg: { color: '#000000', opacity: 0.72, pad: 0.3, radius: 0.2 } }],
  ];
  return (
    <>
      <div class="panel-bar">
        <button class="primary" onClick={() => ops.addCaption()}><Icon n="plus" /> Caption</button>
        <button onClick={() => setScript(true)}>From script</button>
      </div>
      <div class="panel-bar">
        <button onClick={() => file.current!.click()}>Import .srt</button>
        <button disabled={!captions.length} onClick={() => {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([ops.toSrt(captions)], { type: 'text/plain' }));
          a.download = `${p.name}.srt`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }}>Export .srt</button>
        <input ref={file} type="file" accept=".srt,.vtt" hidden onChange={async (e) => {
          const f = e.currentTarget.files?.[0];
          if (!f) return;
          const list = ops.parseSrt(await f.text());
          e.currentTarget.value = '';
          if (!list.length) return toast('No captions were found in that file.', true);
          edit((d) => { d.captions = list; });
          toast(`Imported ${list.length} captions.`);
        }} />
      </div>
      <div class="chips">{PRESETS.map(([n, st]) => <button onClick={() => edit((d) => { d.captionStyle = { ...st, y: st.y }; })}>{n}</button>)}</div>
      <p class="note">{captions.length ? `${captions.length} captions · ${style.font}. Select one to edit the style.` : 'Type captions, paste a script, or import a subtitle file.'}</p>
      <div class="captions">
        {captions.map((c) => (
          <div key={c.id} class={s.selection.some((r) => r.id === c.id) ? 'cap on' : 'cap'}>
            <button class="time" onClick={() => { player.pause(); player.seek(c.start + 0.001); player.ensureVisible(); ops.select([{ kind: 'caption', id: c.id }]); }}>{clock(c.start)}</button>
            <input value={c.text} aria-label="Caption text" onFocus={() => { ops.select([{ kind: 'caption', id: c.id }]); if (player.time < c.start || player.time >= c.end) player.seek(c.start + 0.001); }}
              onInput={(e) => { const v = e.currentTarget.value; edit((d) => { d.captions!.find((q) => q.id === c.id)!.text = v; }, `cap${c.id}`); }} />
            <IconButton size={12} n="trash" title="Delete caption" onClick={() => edit((d) => { d.captions = d.captions!.filter((q) => q.id !== c.id); })} />
          </div>
        ))}
      </div>
      {script && (
        <Modal title="Captions from a script" onClose={() => setScript(false)}>
          <p class="note">Paste what is said. It is split into short captions and spread over {state.selection[0]?.kind === 'clip' ? 'the selected clip' : 'the whole video'}; then adjust the timing on the timeline.</p>
          <textarea rows={10} autofocus value={text} onInput={(e) => setText(e.currentTarget.value)} />
          <footer><button class="primary" disabled={!text.trim()} onClick={() => {
            const sel = state.selection[0]?.kind === 'clip' ? findItem(p, state.selection[0]) : null;
            ops.captionsFromScript(text, sel ? sel.start : 0, sel ? itemEnd(sel) : Math.max(player.duration(), 5));
            setScript(false);
          }}>Make captions</button></footer>
        </Modal>
      )}
    </>
  );
}

function SoundsPanel() {
  const [busy, setBusy] = useState('');
  const add = async (name: string, make: () => Blob, music: boolean) => {
    setBusy(name);
    await new Promise((r) => setTimeout(r, 30));
    const file = `${name}.wav`;
    let m = [...state.media.values()].find((x) => x.name === file && x.type === 'audio');
    if (!m) [m] = await importFiles([{ blob: make(), name: file }]);
    setBusy('');
    if (!m) return;
    ops.addMedia(m.id, { kind: 'audio', at: music ? 0 : player.time });
    if (music) {
      const id = state.selection[0].id;
      edit((d) => {
        const a = d.audio.find((x) => x.id === id)!;
        const end = d.clips.reduce((n, c) => Math.max(n, itemEnd(c)), 0);
        if (end > 1) a.out = Math.min(a.out, end);
        Object.assign(a, { volume: 0.35, fadeIn: 0.5, fadeOut: 2, duck: true });
      });
    }
  };
  return (
    <>
      <h4>Sound effects <small>added at the playhead</small></h4>
      <div class="chips wrap">{EFFECTS.map((e) => <button disabled={!!busy} onClick={() => add(e.name, e.make, false)}>{busy === e.name ? '…' : e.name}</button>)}</div>
      <h4>Background music</h4>
      <div class="list">{MUSIC.map((e) => <button class="row-btn" disabled={!!busy} onClick={() => add(e.name, e.make, true)}><b>{busy === e.name ? 'Making…' : e.name}</b><span>{e.hint}</span></button>)}</div>
      <p class="note">Made on this computer, free to use. Music lowers itself automatically while someone speaks. For your own songs, import them in Media.</p>
    </>
  );
}
export { uid };

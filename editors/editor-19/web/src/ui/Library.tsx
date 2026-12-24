import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type MediaItem } from '../api.ts';
import * as actions from '../actions.ts';
import { edit, emit, importFiles, refreshMedia, saveNow, state, toast, useStore } from '../store.ts';
import { gradeParams, gradePixels, LOOKS } from '../../../shared/grade.ts';
import { formatTime, itemEnd } from '../../../shared/timeline.ts';
import type { TransitionType } from '../../../shared/types.ts';
import { player, seek } from '../engine/player.ts';
import { Captions } from './Captions.tsx';
import { Button, ContextMenu } from './widgets.tsx';
import { Icon } from './icons.tsx';
import { drag } from './drag.ts';

import { ref } from '../ops.ts';

export const TRANSITIONS: [TransitionType, string][] = [
  ['crossfade', 'Cross dissolve'], ['dipblack', 'Dip to black'], ['dipwhite', 'Flash white'], ['slideleft', 'Push left'],
  ['slideright', 'Push right'], ['slideup', 'Push up'], ['slidedown', 'Push down'], ['wipeleft', 'Wipe left'],
  ['wiperight', 'Wipe right'], ['circle', 'Iris'], ['zoom', 'Zoom through'], ['blur', 'Blur'], ['spin', 'Spin'],
];

const TABS: [string, string, string][] = [
  ['media', 'Media', 'media'], ['text', 'Titles', 'text'], ['captions', 'Captions', 'captions'],
  ['transitions', 'Transitions', 'transition'], ['looks', 'Looks', 'looks'], ['elements', 'Elements', 'shapes'],
];

export function openPicker(then: (files: FileList) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = 'video/*,audio/*,image/*,.mkv,.heic,.avif';
  input.onchange = () => input.files?.length && then(input.files);
  input.click();
}

function MediaCard({ m, onMenu }: { m: MediaItem; onMenu: (e: MouseEvent, m: MediaItem) => void }) {
  const video = m.type !== 'audio';
  const used = !!state.project && [...state.project.clips, ...state.project.audio, ...(state.project.overlays ?? [])].some((c: any) => c.mediaId === m.id);
  const t = m.thumbs;
  // Show a frame a third of the way in, which says more than the first one.
  const index = t ? Math.floor(t.count / 3) : 0;
  return (
    <div class="card" draggable data-testid="media-card" data-name={m.name} title={`${m.name}\n${video ? `${m.width}×${m.height}` : 'Sound'}${m.duration ? ` · ${formatTime(m.duration, 30, false)}` : ''}\nDrag to the timeline, or double-click to add`}
      onDragStart={(e) => { drag.payload = { type: 'media', id: m.id }; e.dataTransfer!.setData('text/plain', m.name); e.dataTransfer!.effectAllowed = 'copy'; }}
      onDragEnd={() => (drag.payload = null)}
      onDblClick={() => actions.addMedia([m])}
      onContextMenu={(e) => onMenu(e, m)}>
      <div class={`thumb ${m.type}`}>
        {video && t ? (
          <div class="sprite" style={{ aspectRatio: `${t.width} / ${t.height}`, backgroundImage: `url(/api/media/${m.id}/thumbs)`, backgroundSize: `${t.cols * 100}% ${Math.ceil(t.count / t.cols) * 100}%`, backgroundPosition: `${t.cols > 1 ? ((index % t.cols) / (t.cols - 1)) * 100 : 0}% ${Math.ceil(t.count / t.cols) > 1 ? (Math.floor(index / t.cols) / (Math.ceil(t.count / t.cols) - 1)) * 100 : 0}%` }} />
        ) : <Icon name={m.type === 'audio' ? 'record' : 'media'} size={28} />}
        {m.duration != null && <span class="badge">{formatTime(m.duration, 30, false)}</span>}
        {used && <span class="used" title="In this project"><Icon name="check" size={11} /></span>}
        {m.status === 'processing' && <span class="processing"><i style={{ width: `${(m.progress ?? 0) * 100}%` }} />Preparing…</span>}
        {m.status === 'failed' && <span class="processing failed">{m.error}</span>}
        <button type="button" class="add" title={`Add ${m.name} to the timeline`} aria-label={`Add ${m.name} to the timeline`} onClick={() => actions.addMedia([m])}><Icon name="plus" size={14} /></button>
      </div>
      <div class="card-name">{m.name}</div>
    </div>
  );
}

function MediaTab() {
  const s = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [menu, setMenu] = useState<{ x: number; y: number; m: MediaItem } | null>(null);
  const list = s.media.filter((m) => (filter === 'all' || m.type === filter) && m.name.toLowerCase().includes(query.toLowerCase())).reverse();
  const remove = async (m: MediaItem) => {
    try {
      // Make sure the server knows what the project no longer uses.
      await saveNow();
      await api.deleteMedia(m.id);
      await refreshMedia();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };
  return (
    <>
      <div class="panel-tools">
        <button type="button" class="btn primary wide" data-testid="import" onClick={() => openPicker((f) => void importFiles(f))}><Icon name="upload" /><span>Import media</span></button>
        <Button icon="record" title="Record voice, screen or camera" onClick={() => { state.dialog = 'record'; emit(); }} />
      </div>
      {s.media.length > 0 && (
        <div class="panel-tools">
          <input class="search" type="search" placeholder="Search" aria-label="Search media" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
          <select aria-label="Filter by type" value={filter} onChange={(e) => setFilter(e.currentTarget.value)}>
            <option value="all">All</option><option value="video">Video</option><option value="audio">Sound</option><option value="image">Images</option>
          </select>
        </div>
      )}
      {s.uploads.map((u) => (
        <div class="upload" key={u.id}><span>{u.name}</span><progress value={u.progress} max={1} /></div>
      ))}
      <div class="grid">
        {list.map((m) => <MediaCard key={m.id} m={m} onMenu={(e, m) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, m }); }} />)}
      </div>
      {!s.media.length && !s.uploads.length && (
        <button type="button" class="empty-drop" onClick={() => openPicker((f) => void actions.importAndAdd(f))}>
          <Icon name="upload" size={30} />
          <strong>Drop videos, music and images here</strong>
          <span>or click to choose files</span>
        </button>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)} items={[
        { label: 'Add to timeline', run: () => actions.addMedia([menu.m]) },
        { label: 'Add as overlay (picture in picture)', disabled: menu.m.type === 'audio', run: () => actions.addMedia([menu.m], { lane: 'overlay', time: player.time }) },
        { label: 'Add sound only', disabled: !menu.m.hasAudio, run: () => actions.addMedia([menu.m], { lane: 'audio', time: player.time }) },
        null,
        { label: 'Download original', run: () => { const a = document.createElement('a'); a.href = `/api/media/${menu.m.id}/file`; a.download = menu.m.name; a.click(); } },
        { label: 'Delete file', danger: true, run: () => void remove(menu.m) },
      ]} />}
    </>
  );
}

function TextTab() {
  return (
    <>
      <p class="hint">Click to add at the playhead, then type and drag it on the picture. Or drag it onto the timeline.</p>
      <div class="grid">
        {actions.TITLE_PRESETS.map((p) => (
          <button type="button" class="preset" key={p.id} draggable data-testid={`title-${p.id}`}
            onDragStart={(e) => { drag.payload = { type: 'title', id: p.id }; e.dataTransfer!.setData('text/plain', p.label); }}
            onClick={() => actions.addTitle(p)}>
            <span class={`preset-sample ${p.id}`} style={{ fontFamily: `cl-${p.make.font}`, color: p.make.color ?? '#fff', background: p.make.bg ?? 'transparent' }}>{p.id === 'lower' ? 'Name Surname' : p.make.uppercase ? 'ABC' : 'Abc'}</span>
            <span class="card-name">{p.label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function TransitionsTab() {
  const [preview, setPreview] = useState<string | null>(null);
  return (
    <>
      <p class="hint">Select a clip and click a transition, or drag one onto a cut.</p>
      <div class="grid">
        {TRANSITIONS.map(([type, label]) => (
          <button type="button" class="preset" key={type} draggable onMouseEnter={() => setPreview(type)} onMouseLeave={() => setPreview(null)}
            onDragStart={(e) => { drag.payload = { type: 'transition', id: type }; e.dataTransfer!.setData('text/plain', label); }}
            onClick={() => actions.addTransition(type)}>
            <span class={`demo ${type} ${preview === type ? 'run' : ''}`}><i /><b /></span>
            <span class="card-name">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** Thumbnails of each look applied to the frame under the playhead. */
function LooksTab() {
  const s = useStore();
  const host = useRef<HTMLDivElement>(null);
  const p = s.project;
  const chosen = p?.clips.filter((c) => s.selection.has(ref('clip', c.id))) ?? [];
  const atHead = p?.clips.find((c) => player.time >= c.start && player.time < itemEnd(c));
  const targets = chosen.length ? chosen : atHead ? [atHead] : [];
  const src = targets[0] && s.media.find((m) => m.id === targets[0].mediaId);

  useEffect(() => {
    if (!src?.thumbs || !host.current) return;
    let alive = true;
    const img = new Image();
    img.src = `/api/media/${src.id}/thumbs`;
    img.onload = () => {
      
      if (!alive) return;
      const t = src.thumbs!;
      const i = Math.min(t.count - 1, Math.floor((targets[0].in + targets[0].out) / 2 / t.interval));
      for (const canvas of host.current!.querySelectorAll('canvas')) {
        const look = canvas.dataset.look!;
        canvas.width = t.width;
        canvas.height = t.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, (i % t.cols) * t.width, Math.floor(i / t.cols) * t.height, t.width, t.height, 0, 0, t.width, t.height);
        const params = gradeParams({ look });
        if (params) {
          const data = ctx.getImageData(0, 0, t.width, t.height);
          gradePixels(data.data, t.width, t.height, params);
          ctx.putImageData(data, 0, 0);
        }
      }
    };
    return () => { alive = false; };
  }, [src?.id, src?.thumbs, targets[0]?.id]);

  const apply = (look: string, all = false) => {
    const ids = new Set((all ? p!.clips : targets).map((c) => c.id));
    if (!ids.size) return toast('Select a clip first');
    edit(`Look: ${LOOKS[look].label}`, (p) => {
      for (const c of p.clips) if (ids.has(c.id)) { if (look === 'none') delete c.look; else c.look = look; }
    });
    if (player.time < targets[0].start || player.time >= itemEnd(targets[0])) seek(targets[0].start);
  };
  const current = targets[0]?.look ?? 'none';
  return (
    <>
      <p class="hint">{targets.length ? `Applies to ${chosen.length > 1 ? `${chosen.length} clips` : 'the selected clip'}. Fine-tune it in the panel on the right.` : 'Add a clip to try looks on it.'}</p>
      <div class="grid" ref={host}>
        {Object.entries(LOOKS).map(([id, look]) => (
          <button type="button" class={`preset ${current === id ? 'on' : ''}`} key={id} onClick={() => apply(id)}>
            <span class="look-thumb"><canvas data-look={id} /></span>
            <span class="card-name">{look.label}</span>
          </button>
        ))}
      </div>
      {p && p.clips.length > 1 && current !== undefined && <button type="button" class="btn wide" onClick={() => apply(current, true)}>Use this look on all clips</button>}
    </>
  );
}

function ElementsTab() {
  const items: [string, string, () => void][] = [
    ['rect', 'Rectangle', () => actions.addElement('rect')],
    ['ellipse', 'Circle', () => actions.addElement('ellipse')],
    ['arrow', 'Arrow', () => actions.addElement('arrow')],
    ['blur', 'Blur area', () => actions.addElement('blur')],
    ['pixelate', 'Pixelate area', () => actions.addElement('pixelate')],
  ];
  return (
    <>
      <p class="hint">Point things out, or hide faces, names and number plates. To add a picture or video on top, right-click it in Media.</p>
      <div class="grid">
        {items.map(([id, label, run]) => (
          <button type="button" class="preset" key={id} onClick={run} data-testid={`element-${id}`}>
            <span class={`shape-sample ${id}`}><i /></span>
            <span class="card-name">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}

export function Library() {
  const s = useStore();
  return (
    <aside class="library">
      <nav class="tabs" role="tablist">
        {TABS.map(([id, label, icon]) => (
          <button type="button" role="tab" aria-selected={s.tab === id} class={s.tab === id ? 'on' : ''} onClick={() => { state.tab = id; emit(); }}>
            <Icon name={icon} size={18} /><span>{label}</span>
          </button>
        ))}
      </nav>
      <div class="panel" role="tabpanel">
        {s.tab === 'media' && <MediaTab />}
        {s.tab === 'text' && <TextTab />}
        {s.tab === 'captions' && <Captions />}
        {s.tab === 'transitions' && <TransitionsTab />}
        {s.tab === 'looks' && <LooksTab />}
        {s.tab === 'elements' && <ElementsTab />}
      </div>
    </aside>
  );
}



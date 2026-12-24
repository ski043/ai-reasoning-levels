import { Music, Plus, Search, TriangleAlert, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { MediaItem } from '../../../../shared/model.ts';
import { addMedia, importFiles, pickFiles } from '../../actions.ts';
import { bytes, clock } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { removeMedia, useUploads } from '../../state/media.ts';
import { useTransport } from '../../state/transport.ts';
import { useUi } from '../../state/ui.ts';
import { onAssets, sheet, thumbsOf } from '../timeline/assets.ts';
import { draggable } from './Library.tsx';

/** A video's card: moving the pointer across it skims through the footage. */
function Poster({ item }: { item: MediaItem }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const [assets, setAssets] = useState(0);
  useEffect(() => {
    const off = onAssets(() => setAssets((n) => n + 1));
    return () => void off();
  }, []);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const info = thumbsOf(item.id);
    if (!info) return;
    const index = at === null ? Math.min(info.count - 1, Math.floor(info.count * 0.1)) : Math.min(info.count - 1, Math.floor(at * info.count));
    const img = sheet(item.id, Math.floor(index / (info.columns * info.rows)));
    if (!img) return;
    const cell = index % (info.columns * info.rows);
    canvas.width = info.width;
    canvas.height = info.height;
    canvas.getContext('2d')!.drawImage(img, (cell % info.columns) * info.width, Math.floor(cell / info.columns) * info.height, info.width, info.height, 0, 0, info.width, info.height);
  }, [item.id, item.status, at, assets]);
  return (
    <canvas
      ref={ref}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setAt(Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)));
      }}
      onPointerLeave={() => setAt(null)}
    />
  );
}

function menu(item: MediaItem, x: number, y: number): void {
  const time = useTransport.getState().time;
  useUi.getState().showMenu(x, y, [
    { label: 'Add at playhead', run: () => addMedia(item.id) },
    { label: 'Add to the end', run: () => addMedia(item.id, { time: Number.MAX_SAFE_INTEGER }), disabled: item.type === 'audio' },
    { label: 'Add as overlay (picture in picture)', run: () => addMedia(item.id, { where: { kind: 'overlay', track: 1 } }), disabled: item.type === 'audio' },
    { label: 'Add only the sound', run: () => addMedia(item.id, { where: { kind: 'audio', track: 1 }, time }), disabled: !item.hasAudio },
    { label: 'Choose a part first…', run: () => useUi.getState().open('trim', item.id), disabled: item.type === 'image' || item.status !== 'ready' },
    { label: '', separator: true },
    { label: 'Download original', run: () => window.open(`/api/media/${item.id}/file`, '_blank') },
    { label: 'Delete from library', danger: true, run: () => void removeMedia(item) },
  ]);
}

function Card({ item, used }: { item: MediaItem; used: boolean }) {
  return (
    <div
      className="card"
      {...(item.status !== 'failed' ? draggable('media', item.id) : {})}
      onDoubleClick={() => (item.type === 'image' || item.status !== 'ready' ? addMedia(item.id) : useUi.getState().open('trim', item.id))}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(item, e.clientX, e.clientY);
      }}
      data-media={item.id}
      title={`${item.name}${item.width ? `\n${item.width}×${item.height}` : ''}${item.size ? `\n${bytes(item.size)}` : ''}`}
    >
      <div className={`poster ${item.type}`}>
        {item.type === 'video' && <Poster item={item} />}
        {item.type === 'image' && item.status === 'ready' && <img src={`/api/media/${item.id}/thumbs/0`} alt="" draggable={false} />}
        {item.type === 'audio' && <Music size={22} />}
        {item.duration !== null && <span className="length">{clock(item.duration)}</span>}
        {used && <span className="used">in use</span>}
        {item.status === 'processing' && (
          <span className="preparing">
            <i style={{ width: `${Math.round((item.progress ?? 0) * 100)}%` }} />
          </span>
        )}
        {item.status === 'failed' && (
          <span className="broken" title={item.error ?? ''}>
            <TriangleAlert size={16} />
          </span>
        )}
        <button
          className="add"
          onClick={(e) => {
            e.stopPropagation();
            addMedia(item.id);
          }}
          title="Add at the playhead"
          aria-label={`Add ${item.name}`}
          disabled={item.status === 'failed'}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="card-name">{item.name}</div>
    </div>
  );
}

export function MediaTab() {
  const media = useEditor((s) => s.media);
  const project = useEditor((s) => s.project!);
  const uploads = useUploads((s) => s.list);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | MediaItem['type']>('all');
  const used = new Set([...project.clips, ...(project.overlays ?? []), ...project.audio].map((c) => c.mediaId));
  const shown = media.filter((m) => (kind === 'all' || m.type === kind) && m.name.toLowerCase().includes(query.toLowerCase())).reverse();

  return (
    <div className="panel">
      <button className="wide import" onClick={() => pickFiles((f) => importFiles(f))}>
        <Upload size={16} />
        Import video, audio or pictures
      </button>
      {uploads.map((u) => (
        <div className="upload" key={u.key}>
          <div>
            <span>{u.name}</span>
            <em>{u.progress >= 1 ? 'Checking…' : `${Math.round(u.progress * 100)}%`}</em>
            <button className="icon" onClick={u.abort} aria-label="Cancel upload">
              <X size={13} />
            </button>
          </div>
          <progress value={u.progress} max={1} />
        </div>
      ))}
      {media.length > 0 && (
        <div className="filters">
          <label className="search">
            <Search size={13} />
            <input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <select value={kind} onChange={(e) => setKind(e.target.value as 'all')} aria-label="Type of media">
            <option value="all">All</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="image">Pictures</option>
          </select>
        </div>
      )}
      <div className="cards">
        {shown.map((item) => (
          <Card key={item.id} item={item} used={used.has(item.id)} />
        ))}
      </div>
      {!media.length && !uploads.length && <p className="hint">Drop files anywhere in the window. Everything you import stays on your server and can be used in any project.</p>}
      {media.length > 0 && <p className="hint">Double-click a video or sound to pick the part you want. Drag to the timeline, or press +.</p>}
    </div>
  );
}

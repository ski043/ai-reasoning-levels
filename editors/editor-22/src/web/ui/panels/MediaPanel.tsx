// The media bin: import, upload progress, thumbnails with hover scrubbing,
// adding to the timeline and deleting.
import { useEffect, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Music, Plus, Upload, X, AudioLines, Download, Trash2, Layers, ListPlus } from 'lucide-react';
import type { MediaItem } from '../../../shared/model.ts';
import { formatClock } from '../../../shared/time.ts';
import { expand } from '../../../shared/peaks.ts';
import { get, set, useStore } from '../../store.ts';
import { addMediaToTimeline, importFiles, pickFiles, playhead, removeMedia } from '../../actions.ts';
import { urls } from '../../api.ts';
import { onAssets, poster, sprite, waveform } from '../../timeline/assets.ts';
import { startDrag } from '../../timeline/dnd.ts';
import { Button, IconButton, Segmented, showMenu, type MenuItem } from '../controls.tsx';

/** Re-renders when a thumbnail or waveform arrives. */
export function useAssets(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => onAssets(() => setVersion((v) => v + 1)), []);
  return version;
}

function contain(ctx: CanvasRenderingContext2D, image: CanvasImageSource, sx: number, sy: number, sw: number, sh: number): void {
  const k = Math.min(ctx.canvas.width / sw, ctx.canvas.height / sh);
  const w = sw * k;
  const h = sh * k;
  ctx.drawImage(image, sx, sy, sw, sh, (ctx.canvas.width - w) / 2, (ctx.canvas.height - h) / 2, w, h);
}

function Thumb({ media, scrub }: { media: MediaItem; scrub: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const version = useAssets();
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (media.type === 'audio') {
      const peaks = media.ready?.peaks ? waveform(media.id) : null;
      if (!peaks) return;
      ctx.fillStyle = '#55d6ae';
      for (let x = 2; x < canvas.width - 2; x += 3) {
        const i0 = Math.floor((x / canvas.width) * peaks.count);
        const i1 = Math.max(i0 + 1, Math.floor(((x + 3) / canvas.width) * peaks.count));
        let peak = 0;
        for (let i = i0; i < Math.min(i1, peaks.count); i++) peak = Math.max(peak, peaks.data[i * 3], peaks.data[i * 3 + 1]);
        const h = Math.max(1, Math.sqrt(expand(peak)) * canvas.height * 0.82);
        ctx.fillRect(x, (canvas.height - h) / 2, 2, h);
      }
      return;
    }
    if (scrub !== null && media.type === 'video' && media.ready?.thumbs) {
      const s = sprite(media.id);
      if (s) {
        const i = Math.min(s.count - 1, Math.floor(scrub * s.count));
        contain(ctx, s.image, (i % s.columns) * s.width, Math.floor(i / s.columns) * s.height, s.width, s.height);
        ctx.fillStyle = '#ff7a45';
        ctx.fillRect(scrub * canvas.width - 1, 0, 2, canvas.height);
        return;
      }
    }
    if (media.ready?.poster) {
      const p = poster(media.id);
      if (p) contain(ctx, p, 0, 0, p.width, p.height);
    }
  }, [media, scrub, version]);
  return <canvas ref={ref} width={224} height={126} />;
}

export function mediaMenu(media: MediaItem): MenuItem[] {
  const items: MenuItem[] = [{ label: 'Add to the end', icon: ListPlus, onClick: () => addMediaToTimeline(media.id) }];
  if (media.type !== 'audio') {
    items.push(
      { label: 'Insert at playhead', icon: Plus, onClick: () => addMediaToTimeline(media.id, { time: playhead() }) },
      { label: 'Add as overlay', icon: Layers, onClick: () => addMediaToTimeline(media.id, { time: playhead(), target: 'overlay' }) },
    );
  }
  if (media.type === 'video' && media.hasAudio) {
    items.push({ label: 'Add only its sound', icon: AudioLines, onClick: () => addMediaToTimeline(media.id, { time: playhead(), target: 'audio' }) });
  }
  items.push(
    { label: '', separator: true },
    {
      label: 'Download original',
      icon: Download,
      onClick: () => {
        const a = document.createElement('a');
        a.href = urls.file(media.id);
        a.download = media.name;
        a.click();
      },
    },
    { label: 'Delete', icon: Trash2, danger: true, onClick: () => void removeMedia(media.id) },
  );
  return items;
}

function Card({ media, used }: { media: MediaItem; used: boolean }) {
  const [scrub, setScrub] = useState<number | null>(null);
  const Icon = media.type === 'audio' ? Music : media.type === 'image' ? ImageIcon : Film;
  return (
    <div
      className="media-card"
      draggable
      data-testid="media-card"
      title={`${media.name}\nDrag onto the timeline, or double click to add it.`}
      onDragStart={(e) => startDrag(e, { kind: 'media', id: media.id })}
      onDoubleClick={() => addMediaToTimeline(media.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        showMenu(e.clientX, e.clientY, mediaMenu(media));
      }}
    >
      <div
        className="media-thumb"
        onPointerMove={(e) => {
          if (media.type !== 'video') return;
          const r = e.currentTarget.getBoundingClientRect();
          setScrub(Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)));
        }}
        onPointerLeave={() => setScrub(null)}
      >
        <Thumb media={media} scrub={scrub} />
        {media.status === 'error' && <span className="media-badge" style={{ color: '#ff5d6c' }}>Preview failed</span>}
        {media.duration != null && <span className="media-badge">{formatClock(Math.max(1, media.duration))}</span>}
        {media.duration == null && (
          <span className="media-badge">
            <Icon size={10} />
          </span>
        )}
        {used && <span className="media-used">Used</span>}
        <button
          type="button"
          className="media-add"
          aria-label={`Add ${media.name} to the timeline`}
          onClick={(e) => {
            e.stopPropagation();
            addMediaToTimeline(media.id);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Plus size={14} />
        </button>
        {media.status === 'processing' && (
          <div className="media-busy">
            <i style={{ width: `${Math.round((media.progress ?? 0) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="media-name">{media.name}</div>
    </div>
  );
}

export function Uploads() {
  const uploads = useStore((s) => s.uploads);
  if (!uploads.length) return null;
  return (
    <div className="upload-list" data-testid="uploads">
      {uploads.map((u) => (
        <div key={u.key} className="upload">
          <span className="name">{u.name}</span>
          <IconButton
            icon={X}
            size={14}
            label={u.error ? 'Dismiss' : 'Cancel upload'}
            onClick={() => {
              u.abort?.();
              set((s) => ({ uploads: s.uploads.filter((x) => x.key !== u.key) }));
            }}
          />
          {u.error ? (
            <span className="error">{u.error}</span>
          ) : (
            <div className="progress">
              <i style={{ width: `${Math.round(u.progress * 100)}%` }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function MediaPanel() {
  const media = useStore((s) => s.media);
  const loaded = useStore((s) => s.mediaLoaded);
  const data = useStore((s) => s.data)!;
  const [filter, setFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [query, setQuery] = useState('');
  const used = new Set([...data.clips, ...(data.overlays ?? []), ...data.audio].map((c) => c.mediaId));
  const list = Object.values(media)
    .filter((m) => (filter === 'all' || m.type === filter) && m.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const total = Object.keys(media).length;

  return (
    <>
      <div className="panel-header">
        <h3>Media</h3>
        <Button variant="primary" icon={Upload} onClick={() => void pickFiles().then((files) => void (files.length && importFiles(files)))}>
          Import
        </Button>
      </div>
      <div className="panel-body">
        {total > 6 && <input type="search" placeholder="Search media" aria-label="Search media" value={query} onChange={(e) => setQuery(e.target.value)} />}
        {total > 0 && (
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'video', label: 'Video' },
              { value: 'audio', label: 'Audio' },
              { value: 'image', label: 'Images' },
            ]}
          />
        )}
        <Uploads />
        {loaded && total === 0 && get().uploads.length === 0 && (
          <div className="empty-state">
            <Upload size={28} />
            <strong>Bring in your footage</strong>
            <span>Drop videos, music and pictures anywhere in the window.</span>
            <Button onClick={() => void pickFiles().then((files) => void (files.length && importFiles(files)))}>Choose files</Button>
          </div>
        )}
        <div className="media-grid">
          {list.map((m) => (
            <Card key={m.id} media={m} used={used.has(m.id)} />
          ))}
        </div>
      </div>
    </>
  );
}

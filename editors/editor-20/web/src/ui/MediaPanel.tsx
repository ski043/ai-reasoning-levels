/** The media bin and the built-in sound library. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Layers, Mic, Music, Pause, Play, Plus, Trash2, Upload as UploadIcon, Video, X, AlertTriangle, Monitor } from 'lucide-react';
import { api, type LibraryTrack } from '../api.ts';
import { addToTimeline, importFiles, lookup, notify, registerMedia, removeMedia, store, toggleDialog, useEditor } from '../store/editor.ts';
import { onAssets, peaksOf, stillThumbOf, thumbsOf } from '../engine/assets.ts';
import { player } from '../engine/player.ts';
import { IconButton, shortTime } from './controls.tsx';
import { mediaItems } from '../../../shared/timeline.ts';
import type { Media } from '../../../shared/types.ts';

export const MEDIA_DRAG = 'application/x-kerf-media';

/** Re-render when a thumbnail, waveform or font arrives. Returns a number that changes then. */
export function useAssets(): number {
  const [n, set] = useState(0);
  useEffect(() => onAssets(() => set((v) => v + 1)), []);
  return n;
}

function Thumb({ media }: { media: Media }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  useAssets();
  const thumbs = thumbsOf(media);
  const still = stillThumbOf(media);
  const peaks = media.type === 'audio' ? peaksOf(media) : undefined;
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#0c0c0f';
    ctx.fillRect(0, 0, W, H);
    const contain = (img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number) => {
      const k = Math.min(W / sw, H / sh);
      ctx.drawImage(img, sx, sy, sw, sh, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
    };
    if (thumbs) {
      const i = Math.min(thumbs.count - 1, Math.floor((hover ?? 0.1) * thumbs.count));
      contain(thumbs.image, (i % thumbs.cols) * thumbs.width, Math.floor(i / thumbs.cols) * thumbs.height, thumbs.width, thumbs.height);
      if (hover !== null) { ctx.fillStyle = '#ff6a3d'; ctx.fillRect(hover * W - 1, 0, 2, H); }
    } else if (still) contain(still, 0, 0, still.width, still.height);
    else if (peaks) {
      ctx.fillStyle = '#3ecf9a';
      for (let x = 0; x < W; x += 3) {
        const a = Math.floor((x / W) * peaks.length);
        const b = Math.floor(((x + 3) / W) * peaks.length) + 1;
        let max = 0;
        for (let i = a; i < b && i < peaks.length; i++) max = Math.max(max, peaks[i]!);
        const h = Math.max(1, (max / 255) * H * 0.8);
        ctx.fillRect(x, (H - h) / 2, 2, h);
      }
    }
  }, [thumbs, still, peaks, hover]);
  return (
    <canvas ref={ref} width={256} height={144}
      onPointerMove={(e) => { if (media.type === 'video') { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width))); } }}
      onPointerLeave={() => setHover(null)} />
  );
}

function Tile({ media, used }: { media: Media; used: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const icon = media.type === 'video' ? <Video size={11} /> : media.type === 'audio' ? <Music size={11} /> : <ImageIcon size={11} />;
  const ready = media.status !== 'failed';
  return (
    <div className={`tile ${used ? 'used' : ''}`} draggable={ready} data-testid="media-tile" data-name={media.name}
      onDragStart={(e) => { e.dataTransfer.setData(MEDIA_DRAG, media.id); e.dataTransfer.effectAllowed = 'copy'; }}
      onDoubleClick={() => { if (ready) { player.pause(); store.set({ sourceMedia: media.id }); } }}>
      <div className="tile-picture">
        <Thumb media={media} />
        {media.duration !== null && <span className="badge">{shortTime(media.duration)}</span>}
        {media.status === 'processing' && (
          <div className="processing" title="Preparing for editing">
            <span>Preparing…</span>
            <progress max={1} value={media.progress} />
          </div>
        )}
        {media.status === 'failed' && <div className="processing failed"><AlertTriangle size={14} /> {media.error}</div>}
        {ready && (
          <div className="tile-actions">
            <IconButton title={media.type === 'audio' ? 'Add to the audio track at the playhead' : 'Add to the end of the timeline'} testId="add-media"
              onClick={() => addToTimeline(media.id)}><Plus size={14} /></IconButton>
            {media.type !== 'audio' && (
              <IconButton title="Add on top, at the playhead (picture in picture)" onClick={() => addToTimeline(media.id, { target: 'overlay' })}><Layers size={13} /></IconButton>
            )}
            <IconButton title={used ? 'Used in this project' : 'Delete from library'} className="danger" onClick={() => setConfirm(true)} disabled={used}><Trash2 size={13} /></IconButton>
          </div>
        )}
        {confirm && (
          <div className="confirm">
            <span>Delete this file?</span>
            <button type="button" className="danger" onClick={() => { setConfirm(false); void removeMedia(media.id); }}>Delete</button>
            <button type="button" onClick={() => setConfirm(false)}>Keep</button>
          </div>
        )}
      </div>
      <div className="tile-name" title={media.name}>{icon} {media.name}</div>
    </div>
  );
}

export function MediaPanel() {
  const { media, uploads, project, loaded } = useEditor((s) => ({ media: s.media, uploads: s.uploads, project: s.project, loaded: s.mediaLoaded }));
  const [filter, setFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const used = useMemo(() => new Set(project ? mediaItems(project).map((c) => c.mediaId) : []), [project]);
  const all = Object.values(media);
  const list = all.filter((m) => (filter === 'all' || m.type === filter) && m.name.toLowerCase().includes(query.toLowerCase())).reverse();
  return (
    <div className="panel-body">
      <button type="button" className="primary wide" onClick={() => input.current?.click()} data-testid="import-button"><UploadIcon size={15} /> Import files</button>
      <input ref={input} type="file" multiple hidden accept="video/*,audio/*,image/*,.mkv,.mov,.heic,.heif,.flac,.opus,.mts,.m2ts" data-testid="file-input"
        onChange={(e) => { if (e.target.files) void importFiles(e.target.files); e.target.value = ''; }} />
      <div className="record-row">
        <button type="button" onClick={() => toggleDialog('record-voice')}><Mic size={14} /> Voiceover</button>
        <button type="button" onClick={() => toggleDialog('record-screen')}><Monitor size={14} /> Record</button>
      </div>
      {all.length > 0 && (
        <div className="filter-row">
          <div className="segmented">
            {(['all', 'video', 'audio', 'image'] as const).map((f) => (
              <button key={f} type="button" className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'video' ? 'Video' : f === 'audio' ? 'Audio' : 'Images'}</button>
            ))}
          </div>
          {all.length > 8 && <input className="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
        </div>
      )}
      {uploads.map((u) => (
        <div key={u.id} className="upload-row">
          <div><span title={u.name}>{u.name}</span><progress max={1} value={u.progress} /></div>
          <IconButton title="Cancel upload" onClick={() => u.abort()}><X size={13} /></IconButton>
        </div>
      ))}
      <div className="tiles">
        {list.map((m) => <Tile key={m.id} media={m} used={used.has(m.id)} />)}
      </div>
      {loaded && !all.length && !uploads.length && (
        <div className="empty-hint">
          <Film size={28} />
          <p>Drop video, sound or pictures anywhere in the window.</p>
        </div>
      )}
    </div>
  );
}

export async function addLibraryTrack(id: string, at?: number): Promise<void> {
  try {
    const m = await api.addFromLibrary(id);
    if (!store.state.media[m.id]) registerMedia(m);
    addToTimeline(m.id, at === undefined ? {} : { at });
    if (!lookup(m.id)?.hasAudio) notify('The sound is still being prepared');
  } catch (err) {
    notify((err as Error).message, 'error');
  }
}

export function AudioPanel() {
  const [tracks, setTracks] = useState<LibraryTrack[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const element = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    api.library().then(setTracks).catch(() => {});
    return () => element.current?.pause();
  }, []);
  const listen = (id: string) => {
    element.current?.pause();
    if (playing === id) { setPlaying(null); return; }
    player.pause();
    const a = new Audio(`/api/library/${id}/audio`);
    a.onended = () => setPlaying(null);
    element.current = a;
    void a.play();
    setPlaying(id);
  };
  const group = (kind: 'music' | 'sfx', title: string) => (
    <>
      <h3>{title}</h3>
      {tracks.filter((t) => t.kind === kind).map((t) => (
        <div key={t.id} className="track-row" data-testid={`library-${t.id}`}>
          <IconButton title={`Listen to ${t.name}`} onClick={() => listen(t.id)}>{playing === t.id ? <Pause size={13} /> : <Play size={13} />}</IconButton>
          <span>{t.name}</span>
          <small>{t.duration >= 5 ? shortTime(t.duration) : `${t.duration}s`}</small>
          <IconButton title={`Add ${t.name} at the playhead`} onClick={() => void addLibraryTrack(t.id)}><Plus size={14} /></IconButton>
        </div>
      ))}
    </>
  );
  return (
    <div className="panel-body">
      <button type="button" className="wide" onClick={() => toggleDialog('record-voice')}><Mic size={15} /> Record a voiceover</button>
      <p className="note">Music and effects made for Kerf. Free to use in your videos. Music added from here ducks under speech on its own.</p>
      {group('music', 'Music')}
      {group('sfx', 'Sound effects')}
    </div>
  );
}

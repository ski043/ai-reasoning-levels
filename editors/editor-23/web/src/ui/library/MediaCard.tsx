import { Check, CircleAlert, Ellipsis, Film, Image as ImageIcon, LoaderCircle, Pause, Play, Plus, RotateCw } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { openMenu } from '../common/Menu.tsx';
import { CommitInput } from '../common/fields.tsx';
import { shortDuration } from '../format.ts';
import { placeable } from './addFiles.ts';
import { audition, useAudition } from './audition.ts';
import { renameMediaItem, retryMedia } from './mediaActions.ts';
import { loadPeaks } from './peaks.ts';
import { soundTrackMenu, trackCount } from './soundTracks.ts';

function Waveform({ id, ready }: { id: string; ready: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadPeaks(id)
      .then((peaks) => {
        const c = ref.current;
        if (!alive || !c || !peaks.length) return;
        c.width = 200;
        c.height = 80;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#3ecf8e';
        const bars = 50;
        for (let i = 0; i < bars; i++) {
          const from = Math.floor((i / bars) * peaks.length), to = Math.max(from + 1, Math.floor(((i + 1) / bars) * peaks.length));
          let max = 0;
          for (let j = from; j < to; j++) max = Math.max(max, peaks[j]);
          const h = Math.max(2, (max / 255) * 66);
          ctx.fillRect(i * 4 + 1, 40 - h / 2, 2, h);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, ready]);
  return <canvas ref={ref} className="waveform" />;
}

/** poster picture; moving the mouse across a video scrubs through its filmstrip */
function Poster({ item }: { item: MediaItem }) {
  const [hover, setHover] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const strip = item.filmstrip;
  useEffect(() => setBroken(false), [item.status, item.proxy]);
  if (item.type === 'audio') return <Waveform id={item.id} ready={item.status === 'ready'} />;
  // nothing to fetch before the file has been looked at
  if (item.status !== 'ready') return <div className="poster">{item.type === 'video' ? <Film size={22} /> : <ImageIcon size={22} />}</div>;
  let tile: React.ReactNode = null;
  if (hover !== null && strip && strip.count > 0) {
    const i = Math.min(strip.count - 1, Math.floor(hover * strip.count));
    const per = strip.cols * strip.rows;
    const sheet = Math.floor(i / per);
    // every sheet is a full grid, the last one padded with black
    const col = (i % per) % strip.cols, row = Math.floor((i % per) / strip.cols);
    tile = (
      <div
        className="scrub-tile"
        style={{
          aspectRatio: `${strip.tileW} / ${strip.tileH}`,
          [strip.tileW / strip.tileH >= 16 / 9 ? 'width' : 'height']: '100%',
          backgroundImage: `url(${api.stripUrl(item.id, sheet)})`,
          backgroundSize: `${strip.cols * 100}% ${strip.rows * 100}%`,
          backgroundPosition: `${strip.cols > 1 ? (col / (strip.cols - 1)) * 100 : 0}% ${strip.rows > 1 ? (row / (strip.rows - 1)) * 100 : 0}%`,
        }}
      />
    );
  }
  return (
    <div
      className="poster"
      onPointerMove={(e) => {
        if (item.type !== 'video') return;
        const r = e.currentTarget.getBoundingClientRect();
        setHover(Math.max(0, Math.min(0.999, (e.clientX - r.left) / r.width)));
      }}
      onPointerLeave={() => setHover(null)}
    >
      {broken ? (
        item.type === 'video' ? <Film size={22} /> : <ImageIcon size={22} />
      ) : (
        <img src={`${api.mediaUrl(item.id, 'thumbnail')}?v=${item.status}`} alt="" draggable={false} loading="lazy" onError={() => setBroken(true)} />
      )}
      {tile}
      {tile && <i className="scrub-line" style={{ left: `${hover! * 100}%` }} />}
    </div>
  );
}

/** play button and progress of a sound */
function Listen({ item }: { item: MediaItem }) {
  const playing = useAudition((s) => s.id === item.id);
  const at = useAudition((s) => (s.id === item.id ? s.at : 0));
  return (
    <>
      {playing && <i className="listen-line" style={{ left: `${at * 100}%` }} />}
      <button
        className={`round listen${playing ? ' playing' : ''}`}
        aria-label={playing ? `Stop ${item.name}` : `Listen to ${item.name}`}
        data-tip={playing ? 'Stop' : 'Listen'}
        onClick={(e) => {
          e.stopPropagation();
          audition(item.id);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>
    </>
  );
}

export interface CardActions {
  click(item: MediaItem, e: React.MouseEvent): void;
  add(item: MediaItem): void;
  menu(item: MediaItem, at: HTMLElement | React.MouseEvent): void;
  key(item: MediaItem, e: React.KeyboardEvent): void;
  dragStart(item: MediaItem, e: React.DragEvent): void;
  dragEnd(e: React.DragEvent): void;
  rename(id: string | null): void;
}

interface Props {
  item: MediaItem;
  used: boolean;
  watermark: boolean;
  selected: boolean;
  /** several files are selected: show which */
  marking: boolean;
  renaming: boolean;
  actions: CardActions;
}

export const MediaCard = memo(function MediaCard({ item, used, watermark, selected, marking, renaming, actions }: Props) {
  const failed = item.status === 'failed';
  const addable = !failed || placeable(item);
  const [retrying, setRetrying] = useState(false);
  return (
    <div
      className={`media-card${selected ? ' selected' : ''}${failed ? ' failed' : ''}`}
      data-media-id={item.id}
      tabIndex={0}
      role="button"
      aria-label={item.name}
      aria-pressed={selected}
      draggable={addable && !renaming}
      onDragStart={(e) => actions.dragStart(item, e)}
      onDragEnd={actions.dragEnd}
      onClick={(e) => actions.click(item, e)}
      onDoubleClick={() => addable && actions.add(item)}
      onContextMenu={(e) => actions.menu(item, e)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget) actions.key(item, e);
      }}
    >
      <div className="media-thumb">
        <Poster item={item} />
        {item.type !== 'image' && item.duration != null && <span className="badge time">{shortDuration(item.duration)}</span>}
        {item.type === 'image' && <span className="badge time">Image</span>}
        {watermark ? <span className="badge used">Watermark</span> : used && <span className="badge used">In use</span>}
        {item.status === 'processing' && (
          <div className="thumb-state">
            <LoaderCircle size={18} className="spin" />
            <span>Processing {Math.round(item.progress * 100)}%</span>
          </div>
        )}
        {failed && (
          <div className="thumb-state error" data-tip={item.error ?? undefined}>
            <span>
              <CircleAlert size={13} /> Not prepared
            </span>
            <button
              className="btn retry"
              disabled={retrying}
              onClick={async (e) => {
                e.stopPropagation();
                setRetrying(true);
                await retryMedia(item.id);
                setRetrying(false);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <RotateCw size={12} /> Try again
            </button>
          </div>
        )}
        {item.type === 'audio' && item.status !== 'processing' && !failed && <Listen item={item} />}
        {marking && selected && (
          <span className="card-check" aria-hidden="true">
            <Check size={12} strokeWidth={3} />
          </span>
        )}
        <div className="card-actions" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <button className="round" aria-label="More actions" onClick={(e) => actions.menu(item, e.currentTarget)}>
            <Ellipsis size={14} />
          </button>
          {addable && (
            <button className="round accent" aria-label="Add to timeline" data-tip={item.type === 'audio' ? 'Add at playhead' : 'Add to timeline'} onClick={() => actions.add(item)}>
              <Plus size={14} />
            </button>
          )}
        </div>
      </div>
      {renaming ? (
        <span onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <CommitInput label="File name" autoFocus value={item.name} onCommit={(v) => void renameMediaItem(item.id, v)} onDone={() => actions.rename(null)} />
        </span>
      ) : (
        <span
          className="media-name"
          title={item.name}
          onDoubleClick={(e) => {
            e.stopPropagation();
            actions.rename(item.id);
          }}
        >
          {item.name}
        </span>
      )}
      {trackCount(item) > 1 && (
        <button
          className="media-tracks"
          aria-label={`${item.name} has ${trackCount(item)} sound tracks`}
          data-tip="The video plays the first sound track. Click to add another one."
          onClick={(e) => {
            e.stopPropagation();
            openMenu(e.currentTarget, soundTrackMenu(item));
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {trackCount(item)} sound tracks
        </button>
      )}
    </div>
  );
});

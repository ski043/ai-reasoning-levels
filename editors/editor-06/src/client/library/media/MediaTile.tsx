import { Check, CircleExclamationPoint, Eye, Pause, Play } from 'lucide-react';
import { memo, useRef } from 'react';
import type { MediaItem } from '@shared/types';
import { renameMedia } from '../../state/media';
import { cx, focusFromKeys, formatDuration, openMenu, ProgressRing, TextField, Tile } from '../../ui';
import { fpsText } from '../../app/words';
import { toggleFile, useListening } from '../common/listen';
import { startLibraryDrag } from '../drag';
import { MediaThumb, type ThumbHandle } from './MediaThumb';
import { sizeWord, type Layout } from './list';
import { fileMenu } from './menu';
import { openPreview, partsOf, startRename, useMediaState } from './state';
import css from './MediaTile.module.css';

export interface MediaTileProps {
  media: MediaItem;
  layout: Layout;
  used: boolean;
  /** Its preview cannot be made at present, because the disk is full. */
  lacksRoom?: boolean;
  onClick(id: string, keys: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }): void;
  onAdd(id: string): void;
  /** The files that come along when this one is dragged or its menu is used. */
  company(id: string): string[];
}

/** "1080p, 30 fps", "2400 × 1600" or "Sound". */
const facts = (m: MediaItem) => [m.type === 'audio' ? 'Sound' : m.type === 'image' ? `${m.width} × ${m.height}` : sizeWord(m), m.type === 'video' && m.fps ? fpsText(Math.round(m.fps * 100) / 100) : '', m.hdr ? 'HDR' : ''].filter(Boolean).join(', ');

const WAITS = 'Waits for room on the disk';

function stateOf(m: MediaItem): 'ready' | 'preparing' | 'failed' {
  const all = [m.type === 'video' ? m.derived.video : 'none', m.hasAudio ? m.derived.audio : 'none'];
  return all.includes('failed') ? 'failed' : all.includes('pending') ? 'preparing' : 'ready';
}

export const MediaTile = memo(function MediaTile({ media: m, layout, used, lacksRoom, onClick, onAdd, company }: MediaTileProps) {
  /** A press with the mouse gives the focus back at once; that must not end the skimming. */
  const byKeys = useRef(false);
  const thumb = useRef<ThumbHandle>(null), selected = useMediaState((s) => s.selected.includes(m.id)), renaming = useMediaState((s) => s.renaming === m.id);
  const part = useMediaState((s) => s.parts[m.id]), flash = useMediaState((s) => (s.reveal?.id === m.id ? s.reveal.turn : 0)), playing = useListening(m.id);
  const state = stateOf(m), length = m.duration === null ? '' : part ? `${formatDuration(part.out - part.in)} of ${formatDuration(m.duration)}` : formatDuration(m.duration);
  const sign = state === 'preparing' ? <ProgressRing value={m.derived.progress} label={lacksRoom ? WAITS : `Preparing ${m.name}`} size={11} />
    : state === 'failed' ? <span title="A preview of this file could not be made. Its picture or sound may be damaged."><CircleExclamationPoint size={12} className={css.failed} aria-label="No preview" /></span>
    : used ? <span title="Used on the timeline"><Check size={12} aria-label="Used on the timeline" /></span> : undefined;
  return (
    <div key={flash} className={cx(css.cell, flash > 0 && css.flash)} data-media-id={m.id} onFocus={() => { if (focusFromKeys()) { byKeys.current = true; thumb.current?.focus(true); } }} onBlur={() => { if (byKeys.current) thumb.current?.focus(false); byKeys.current = false; }}>
      <Tile
        title={m.name}
        isFile
        layout={layout === 'grid' ? 'grid' : 'row'}
        thumb={<MediaThumb ref={thumb} media={m} small={layout === 'list'} />}
        meta={layout === 'grid' ? length : [length, state === 'preparing' && lacksRoom ? WAITS : facts(m)].filter(Boolean).join(' · ')}
        detail={state === 'failed' ? 'No preview' : state === 'preparing' && lacksRoom ? WAITS : facts(m)}
        selected={selected}
        mark={sign}
        onSkim={(share) => thumb.current?.skim(share)}
        onSelect={(e) => onClick(m.id, e)}
        onOpen={() => onAdd(m.id)}
        action={{ label: part ? 'Add this part to the timeline' : 'Add to timeline', onClick: () => onAdd(m.id) }}
        corner={m.type === 'audio' ? { label: playing ? 'Stop' : 'Listen', icon: playing ? Pause : Play, pressed: playing, onClick: () => toggleFile(m, part?.in) } : { label: 'Preview', icon: Eye, onClick: () => openPreview(m.id) }}
        draggable={!renaming}
        onDragStart={(e) => { const ids = company(m.id), parts = partsOf(ids); startLibraryDrag(e, { type: 'media', ids, ...(parts ? { parts } : {}) }); }}
        onContextMenu={(e) => openMenu(e, fileMenu(company(m.id)), m.name)}
        editor={renaming ? <TextField label="Name of the file" autoFocus selectOnFocus maxLength={200} value={m.name} onCommit={(name) => void renameMedia(m.id, name)} onBlur={() => startRename(null)} /> : undefined}
      />
    </div>
  );
});

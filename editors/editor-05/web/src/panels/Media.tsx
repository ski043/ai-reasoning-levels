import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Camera, Clapperboard, Download, GalleryThumbnails, Image as ImageIcon, Mic, MonitorUp, MoreHorizontal, Pencil, Plus, Replace, Trash2, Upload as UploadIcon, X } from 'lucide-react';
import { mediaOf as mediaIn } from '../../../shared/model/schema.ts';
import type { MediaItem } from '../../../shared/model/types.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { entries, isMediaList } from '../edit/model.ts';
import { canReplace } from '../edit/ops.ts';
import type { Clip } from '../../../shared/model/types.ts';
import { mediaUrl } from '../lib/api.ts';
import { cx, download, formatBytes } from '../lib/util.ts';
import { addToTimeline, pickFiles, placesFor, replaceWith } from '../state/actions.ts';
import { addScene, canBeScene } from '../state/cameras.ts';
import { keysOf } from '../state/commands.ts';
import { doc, openDialog, openSource, useEditor, useEditorShallow, type Upload } from '../state/editor.ts';
import { cancelUpload, deleteMedia, renameMedia } from '../state/library.ts';
import { mediaIncoming } from '../timeline/gestures.ts';
import { tileAspect, tileAt } from '../timeline/pictures.ts';
import { anchorOf, openMenu, type Anchor, type MenuItem } from '../ui/float.tsx';
import { Button, IconButton, Progress, SearchField, Segmented } from '../ui/kit.tsx';
import { dragOut } from './drag.tsx';

type Kind = 'all' | 'video' | 'image' | 'here';
type Order = 'new' | 'old' | 'name' | 'long';

export const useUsed = (): ReadonlySet<string> => {
  const doc = useEditor((s) => s.doc);
  return useMemo(() => mediaIn(doc), [doc]);
};

const sorted = (list: MediaItem[], order: Order): MediaItem[] => {
  const at = (m: MediaItem) => m.details?.createdAt ?? 0;
  return [...list].sort((a, b) => (order === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : order === 'long' ? (b.duration ?? 0) - (a.duration ?? 0) : order === 'old' ? at(a) - at(b) : at(b) - at(a)));
};

export function MediaPanel() {
  const { media, uploads } = useEditorShallow((s) => ({ media: s.media, uploads: s.uploads }));
  const [find, setFind] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [order, setOrder] = useState<Order>('new');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const used = useUsed();
  const all = useMemo(() => [...media.values()].filter((m) => m.type !== 'audio'), [media]);
  const list = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    return sorted(all.filter((m) => words.every((w) => m.name.toLowerCase().includes(w)) && (kind === 'all' || (kind === 'here' ? used.has(m.id) : m.type === kind))), order);
  }, [all, find, kind, order, used]);
  const sounds = media.size - all.length;

  const pick = (m: MediaItem, e: React.MouseEvent | { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (e.shiftKey && chosen.size > 0) {
      const from = list.findIndex((x) => x.id === [...chosen].at(-1));
      const to = list.findIndex((x) => x.id === m.id);
      setChosen(new Set([...chosen, ...list.slice(Math.min(from, to), Math.max(from, to) + 1).map((x) => x.id)]));
    } else if (e.metaKey || e.ctrlKey) setChosen((c) => { const next = new Set(c); if (!next.delete(m.id)) next.add(m.id); return next; });
    else setChosen(new Set([m.id]));
  };
  const several = (m: MediaItem) => (chosen.has(m.id) && chosen.size > 1 ? list.filter((x) => chosen.has(x.id)) : [m]);

  return (
    <>
      <div className="head">
        <h2>Media</h2>
        <IconButton label="Record" onClick={(e) => openMenu(anchorOf(e.currentTarget), [
          { label: 'Camera…', icon: <Camera size={14} />, run: () => openDialog({ kind: 'record', what: 'camera' }) },
          { label: 'Screen…', icon: <MonitorUp size={14} />, run: () => openDialog({ kind: 'record', what: 'screen' }) },
          { label: 'Voice-over…', icon: <Mic size={14} />, keys: keysOf('voice'), run: () => openDialog({ kind: 'record', what: 'voice' }) },
        ])}><Clapperboard size={15} /></IconButton>
        <Button small kind="main" onClick={() => void pickFiles()} data-keys={keysOf('import')}><Plus size={14} />Import</Button>
      </div>
      {all.length > 0 && (
        <div className="tools">
          <div style={{ display: 'flex', gap: 6 }}>
            <div className="grow"><SearchField value={find} onChange={setFind} placeholder="Search files" /></div>
            <IconButton label="Sort" onClick={(e) => openMenu(anchorOf(e.currentTarget), ([['new', 'Newest first'], ['old', 'Oldest first'], ['name', 'By name'], ['long', 'Longest first']] as const).map(([id, label]) => ({ label, checked: order === id, run: () => setOrder(id) })), 'end')}><ArrowDownUp size={15} /></IconButton>
          </div>
          <Segmented label="Show" value={kind} onChange={setKind} options={[{ id: 'all', label: 'All' }, { id: 'video', label: 'Videos' }, { id: 'image', label: 'Pictures' }, { id: 'here', label: 'Used here' }]} />
        </div>
      )}
      <div className="scroll" onPointerDown={(e) => { if (e.target === e.currentTarget) setChosen(new Set()); }}>
        <Uploads uploads={uploads} />
        {all.length === 0 && uploads.length === 0 && (
          <button type="button" className="dropbox" onClick={() => void pickFiles()}>
            <UploadIcon size={22} />
            <strong>Import your footage</strong>
            <span>Drop videos, pictures and music here, or click to choose them.</span>
            {sounds > 0 && <span>Your {sounds} sound {sounds === 1 ? 'file is' : 'files are'} in the Audio panel.</span>}
          </button>
        )}
        {all.length > 0 && list.length === 0 && <div className="empty">{kind === 'here' && !find ? 'Nothing from here is on the timeline yet.' : 'No file matches.'}</div>}
        <div className="cards">
          {list.map((m) => <MediaCard key={m.id} media={m} used={used.has(m.id)} chosen={chosen.has(m.id)} onPick={(e) => pick(m, e)} several={() => several(m)} />)}
        </div>
      </div>
    </>
  );
}

export function Uploads({ uploads }: { uploads: readonly Upload[] }) {
  if (uploads.length === 0) return null;
  return (
    <ul className="uploads">
      {uploads.map((u) => (
        <li key={u.id} className={u.state}>
          {u.preview ? <img src={u.preview} alt="" /> : <span className="kind"><UploadIcon size={13} /></span>}
          <div className="grow">
            <div className="cutoff">{u.name}</div>
            {u.state === 'failed' ? <p>{u.error}</p> : <Progress value={u.progress} />}
            {u.state !== 'failed' && <p>{u.error ?? (u.state === 'waiting' ? 'Waiting' : u.state === 'checking' ? 'Reading the file…' : `${Math.round(u.progress * 100)} % of ${formatBytes(u.size)}`)}</p>}
          </div>
          <IconButton small label={u.state === 'failed' ? 'Hide' : 'Cancel'} onClick={() => cancelUpload(u.id)}><X size={13} /></IconButton>
        </li>
      ))}
    </ul>
  );
}

export function mediaMenu(m: MediaItem, several: readonly MediaItem[], rename: () => void, used: boolean): MenuItem[] {
  const many = several.length > 1;
  const places = many ? [] : placesFor(m).map((e) => e.id);
  const everywhere = () => entries(doc()).filter((e) => isMediaList(e.list) && (e.item as Clip).mediaId === m.id).map((e) => e.id);
  return [
    { label: many ? `Add ${several.length} files to the end` : 'Add to the end', icon: <Plus size={14} />, run: () => addToTimeline(several, 'end') },
    { label: 'Insert at the playhead', run: () => addToTimeline(several, 'insert') },
    ...(m.type !== 'audio' ? [{ label: 'Place on top at the playhead', run: () => addToTimeline(several, 'over') }] : []),
    ...(canBeScene(several) ? [{ label: 'Edit as one scene with several cameras', icon: <GalleryThumbnails size={14} />, run: () => void addScene(several) } as MenuItem] : []),
    ...(many ? [] : [{ label: places.length > 1 ? `Put it in place of the ${places.length} selected clips` : 'Put it in place of the selected clip', icon: <Replace size={14} />, off: places.length === 0, run: () => replaceWith(m, places) } as MenuItem]),
    '-',
    ...(used && !many && everywhere().length > 0 ? [{ label: 'Use another file instead, everywhere…', run: () => openDialog({ kind: 'replace', items: everywhere() }) } as MenuItem] : []),
    ...(many ? [] : [
      { label: 'Rename…', icon: <Pencil size={14} />, run: rename } as MenuItem,
      { label: 'Download original', icon: <Download size={14} />, run: () => download(`${mediaUrl(m.id, 'file')}?download`) } as MenuItem,
    ]),
    {
      label: many ? `Delete ${several.length} files…` : 'Delete…', icon: <Trash2 size={14} />, bad: true, off: used && !many,
      run: () => openDialog({
        kind: 'confirm', title: many ? `Delete ${several.length} files?` : `Delete “${m.name}”?`, danger: true, action: 'Delete',
        text: 'The files are removed from the server. Files that are used in a project cannot be deleted. This cannot be undone.', run: () => { void (async () => { for (const x of several) await deleteMedia(x.id); })(); },
      }),
    },
    ...(used && !many ? [{ title: 'Used in this project' } as MenuItem] : []),
  ];
}

const MediaCard = memo(function MediaCard({ media, used, chosen, onPick, several }: { media: MediaItem; used: boolean; chosen: boolean; onPick: (e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => void; several: () => MediaItem[] }) {
  const [renaming, setRenaming] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    const show = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== media.id) return;
      root.current?.scrollIntoView({ block: 'center' });
      setLit(true);
      setTimeout(() => setLit(false), 1400);
    };
    window.addEventListener('kerf:show-media', show);
    return () => window.removeEventListener('kerf:show-media', show);
  }, [media.id]);
  const menu = (at: Anchor | { clientX: number; clientY: number }) => { if (!chosen) onPick({ shiftKey: false, metaKey: false, ctrlKey: false }); openMenu(at, mediaMenu(media, several(), () => setRenaming(true), used)); };
  return (
    <div ref={root} className={cx('card media', (chosen || lit) && 'on')} onContextMenu={(e) => { e.preventDefault(); menu(e); }}>
      <button
        type="button" className="pic" aria-label={`${media.name}. Press Enter to add it to the timeline.`} aria-pressed={chosen}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const mods = { shiftKey: e.shiftKey, metaKey: e.metaKey, ctrlKey: e.ctrlKey };
          const items = several();
          dragOut(e, { label: items.length > 1 ? `${items.length} files` : media.name, incoming: () => mediaIncoming(items), onPicture: () => addToTimeline(items, 'over'), swap: items.length === 1 ? { fits: (x) => canReplace(x, media), media: () => media } : undefined, click: () => { onPick(mods); if (!mods.shiftKey && !mods.metaKey && !mods.ctrlKey) openSource(media.id); } });
        }}
        onDoubleClick={() => addToTimeline([media], 'end')} onKeyDown={(e) => { if (e.key === 'Enter') addToTimeline([media], 'end'); }}
      >
        <Peek media={media} />
        {media.duration !== null && <span className="badge">{formatDuration(media.duration, 0)}</span>}
        {media.type === 'image' && <span className="badge"><ImageIcon size={11} /></span>}
        {used && <i className="used" data-tip="Used in this project" />}
        <span className="plus" role="button" aria-label="Add to the end" data-tip="Add to the end" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); addToTimeline(several(), 'end'); }}><Plus size={15} /></span>
      </button>
      <IconButton small className="more" label="More" onClick={(e) => menu(anchorOf(e.currentTarget))}><MoreHorizontal size={14} /></IconButton>
      {renaming ? <RenameField media={media} onDone={() => setRenaming(false)} /> : <span className="name" data-tip={describe(media)} onDoubleClick={() => setRenaming(true)}>{media.name}</span>}
    </div>
  );
});

export function RenameField({ media, onDone }: { media: MediaItem; onDone: () => void }) {
  const done = (text: string) => { onDone(); if (text.trim() && text.trim() !== media.name) void renameMedia(media.id, text.trim()); };
  return <input className="field" autoFocus aria-label="New name" defaultValue={media.name} style={{ height: 22, padding: '0 5px' }} onFocus={(e) => e.target.setSelectionRange(0, media.name.replace(/\.[^.]+$/, '').length)} onBlur={(e) => done(e.target.value)}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = media.name; onDone(); } }} />;
}

export function describe(m: MediaItem): string {
  const d = m.details;
  const fps = d?.fpsNum && d.fpsDen ? `${Math.round((d.fpsNum / d.fpsDen) * 100) / 100} fps` : '';
  return [m.width ? `${m.width} × ${m.height}` : '', m.type === 'video' ? fps : '', m.duration ? formatDuration(m.duration) : '', d?.videoCodec?.toUpperCase(), d?.audioCodec?.toUpperCase(), m.type === 'video' && !m.hasAudio ? 'no sound' : '', d?.hdr ? 'HDR' : '', d ? formatBytes(d.size) : ''].filter(Boolean).join('  ·  ');
}

/** The thumbnail. Moving over a video shows what happens in it. */
export function Peek({ media }: { media: MediaItem }) {
  const [at, setAt] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [version, redraw] = useState(0);
  useEffect(() => {
    if (at === null || !canvas.current) return;
    const tile = tileAt(media, at * (media.duration ?? 0), () => redraw((n) => n + 1));
    if (!tile) return;
    const g = canvas.current.getContext('2d')!;
    canvas.current.width = Math.round(96 * tileAspect(media));
    canvas.current.height = 96;
    g.drawImage(tile.image, tile.x, tile.y, tile.w, tile.h, 0, 0, canvas.current.width, 96);
  }, [at, media, version]);
  const video = media.type === 'video';
  return (
    <span className="peek" onPointerMove={video ? (e) => { if (e.buttons) return; const r = e.currentTarget.getBoundingClientRect(); setAt(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); } : undefined} onPointerLeave={() => setAt(null)}>
      <img src={mediaUrl(media.id, 'thumb')} alt="" draggable={false} loading="lazy" className={media.details?.alpha ? 'alpha' : undefined} style={{ objectFit: media.width! / media.height! < 1.2 ? 'contain' : 'cover' }} />
      {at !== null && <><canvas ref={canvas} style={{ objectFit: media.width! / media.height! < 1.2 ? 'contain' : 'cover' }} /><i style={{ left: `${at * 100}%` }} /></>}
    </span>
  );
}

import { ArrowDownUp, Camera, Disc, ListPlus, MonitorUp, RotateCw, Search, Trash2, Upload, Webcam, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useEditor } from '../../state/store.ts';
import type { MediaItem, MediaType } from '../../../../shared/types.ts';
import { openContextMenu, openMenu } from '../common/Menu.tsx';
import type { MenuItem } from '../common/Menu.tsx';
import { Segmented } from '../common/fields.tsx';
import { replaceClipMedia } from '../edit.ts';
import { fileSize, plural } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';
import { openRecorder, useUi } from '../uiStore.ts';
import { chooseAndImport, useUploads } from '../upload.ts';
import { addAllInOrder, addFile, addFiles, endMediaDrag, footageToAdd, placeable, startMediaDrag } from './addFiles.ts';
import { soundTrackMenu } from './soundTracks.ts';
import { audition, stopAudition, useAudition } from './audition.ts';
import { MediaCard } from './MediaCard.tsx';
import type { CardActions } from './MediaCard.tsx';
import { deleteMediaItems, removeWatermark, retryMedia, setWatermark } from './mediaActions.ts';
import { addOrder, inOrder } from './order.ts';
import type { AddOrder } from './order.ts';
import { addToLibrary, removeFromLibrary, usedMediaIds } from './projectFiles.ts';
import { useBoxSelect } from './useBoxSelect.ts';

type Sort = 'added' | 'name' | 'recorded' | 'duration';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'added', label: 'Newest first' },
  { id: 'name', label: 'Name' },
  { id: 'recorded', label: 'Recording time' },
  { id: 'duration', label: 'Longest first' },
];

export function recordMenu(button: HTMLElement) {
  openMenu(
    button,
    [
      { label: 'Screen', icon: <MonitorUp size={14} />, onClick: () => openRecorder('screen') },
      { label: 'Camera', icon: <Webcam size={14} />, onClick: () => openRecorder('camera') },
      { label: 'Screen and camera', icon: <Camera size={14} />, onClick: () => openRecorder('both') },
    ],
    'right',
  );
}

/** "This video" is where one starts; the choice for all media lasts as long as the project is open */
const useScope = create<{ project: string; all: boolean }>()(() => ({ project: '', all: false }));

function Uploads() {
  const uploads = useUploads((s) => s.uploads);
  const failed = useUploads((s) => s.failed);
  if (!uploads.length && !failed.length) return null;
  return (
    <ul className="uploads">
      {failed.map((f) => (
        <li key={f.id} className="failed">
          <div>
            <span className="upload-name">{f.name}</span>
            <small role="alert">{f.error}</small>
          </div>
          <button className="btn ghost icon small" onClick={f.dismiss} aria-label={`Remove ${f.name} from the list`} data-tip="Remove from the list">
            <X size={13} />
          </button>
          {f.again && (
            <button className="btn retry-upload" onClick={f.again}>
              <RotateCw size={12} /> Try again
            </button>
          )}
        </li>
      ))}
      {uploads.map((u) => (
        <li key={u.id}>
          <div>
            <span className="upload-name">{u.name}</span>
            <small>
              {u.progress >= 1 ? 'Checking the file…' : u.progress > 0 ? `${Math.round(u.progress * 100)}% of ${fileSize(u.size)}` : `Waiting · ${fileSize(u.size)}`}
            </small>
          </div>
          <button className="btn ghost icon small" onClick={u.abort} aria-label={`Cancel upload of ${u.name}`} data-tip="Cancel upload">
            <X size={13} />
          </button>
          <progress max={1} value={u.progress} />
        </li>
      ))}
    </ul>
  );
}

/** the keyboard goes back to the timeline once something was put there */
const releaseFocus = () => (document.activeElement as HTMLElement | null)?.blur();

function addAndLeave(ids: string[], order?: AddOrder) {
  stopAudition();
  releaseFocus();
  if (ids.length > 1) addFiles(ids, order);
  else if (ids.length) addFile(ids[0]);
}

function itemMenu(item: MediaItem, rename: () => void): MenuItem[] {
  const { selection, project, media } = useEditor.getState();
  if (!project) return [];
  const usable = placeable(item);
  const used = usedMediaIds(project).has(item.id);
  const listed = !!project.library?.includes(item.id);
  const selected = [...project.clips, ...(project.overlays ?? []), ...project.audio].find((c) => selection.length === 1 && c.id === selection[0]);
  const add = (o: Parameters<typeof addFile>[1]) => {
    stopAudition();
    addFile(item.id, o);
  };
  const items: MenuItem[] =
    item.type === 'audio'
      ? [
          { label: 'Add at playhead', disabled: !usable, onClick: () => add({}) },
          { label: useAudition.getState().id === item.id ? 'Stop listening' : 'Listen', keys: 'Space', disabled: item.status !== 'ready', onClick: () => audition(item.id) },
        ]
      : [
          { label: 'Add to the end of the video', disabled: !usable, onClick: () => add({}) },
          { label: 'Insert at playhead', disabled: !usable, onClick: () => add({ time: useEditor.getState().playhead }) },
          { label: 'Add above at playhead (B-roll)', disabled: !usable, onClick: () => add({ track: 'overlay' }) },
          ...(item.type === 'video' && item.hasAudio
            ? [{ label: 'Add only its sound', disabled: !usable, onClick: () => add({ track: 'audio' }) } as MenuItem]
            : []),
        ];
  items.push(...soundTrackMenu(item));
  if (selected && selected.mediaId !== item.id && usable && media[selected.mediaId]) {
    items.push({ label: 'Replace the selected clip', onClick: () => replaceClipMedia(selected.id, item.id) });
  }
  if (item.type === 'image') {
    items.push(
      project.watermark?.mediaId === item.id
        ? { label: 'Remove watermark', onClick: removeWatermark }
        : { label: 'Use as watermark', disabled: item.status !== 'ready', onClick: () => setWatermark(item) },
    );
  }
  items.push('sep');
  if (item.status === 'failed') items.push({ label: 'Try again', onClick: () => void retryMedia(item.id) });
  items.push(
    { label: item.type === 'image' ? 'Look at it' : 'Preview and trim', disabled: item.status === 'processing', onClick: () => (stopAudition(), useUi.getState().set({ viewing: item.id })) },
    { label: 'Rename', keys: 'F2', onClick: rename },
  );
  if (!used) {
    items.push(
      listed
        ? { label: 'Remove from this video', onClick: () => removeFromLibrary([item.id]) }
        : { label: 'Add to this video', onClick: () => addToLibrary(project.id, [item.id]) },
    );
  }
  items.push({ label: 'Delete', danger: true, onClick: () => void deleteMediaItems([item]) });
  return items;
}

function manyMenu(items: MediaItem[]): MenuItem[] {
  const { project } = useEditor.getState();
  if (!project) return [];
  const ids = items.map((m) => m.id);
  const used = usedMediaIds(project);
  const unlisted = ids.filter((id) => !used.has(id) && !project.library?.includes(id));
  const removable = ids.filter((id) => !used.has(id) && project.library?.includes(id));
  return [
    { heading: plural(items.length, 'file') },
    { label: 'Add to timeline in name order', onClick: () => addAndLeave(ids, 'name') },
    { label: 'Add to timeline in recording order', onClick: () => addAndLeave(ids, 'recorded') },
    'sep',
    ...(unlisted.length ? [{ label: 'Add to this video', onClick: () => addToLibrary(project.id, unlisted) } as MenuItem] : []),
    ...(removable.length ? [{ label: 'Remove from this video', onClick: () => removeFromLibrary(removable) } as MenuItem] : []),
    { label: `Delete ${plural(items.length, 'file')}`, danger: true, onClick: () => void deleteMediaItems(items) },
  ];
}

export function MediaTab() {
  const media = useEditor((s) => s.media);
  const order = useEditor((s) => s.mediaOrder);
  const project = useEditor((s) => s.project)!;
  const uploading = useUploads((s) => s.uploads.length > 0);
  const scope = useScope();
  const showAll = scope.project === project.id && scope.all;
  const setShowAll = (all: boolean) => useScope.setState({ project: project.id, all });
  const [query, setQuery] = useState('');
  const [type, setType] = useState<MediaType | 'all'>('all');
  const [sort, setSort] = useState<Sort>(() => loadPref('mediaSort', 'added' as Sort));
  const [selection, setSelection] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [orderBy, setOrderBy] = useState<AddOrder>(addOrder);
  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);

  const used = useMemo(() => usedMediaIds(project), [project]);
  const mine = useMemo(() => new Set([...(project.library ?? []), ...used]), [project.library, used]);

  // built-in sounds that were only listened to belong to the Audio tab, not here
  const all = order.map((id) => media[id]).filter((m) => m && !(m.origin === 'generated' && m.type === 'audio' && !used.has(m.id)));
  const inVideo = all.filter((m) => mine.has(m.id));
  const needle = query.trim().toLowerCase();
  const matches = (m: MediaItem) => (type === 'all' || m.type === type) && (!needle || m.name.toLowerCase().includes(needle));
  const scoped = showAll ? all : inVideo;
  let shown = scoped.filter(matches).reverse();
  if (sort === 'name') shown = inOrder(shown, 'name');
  if (sort === 'recorded') shown = inOrder(shown, 'recorded');
  if (sort === 'duration') shown.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0));

  // only what can be seen counts as selected
  const visible = new Set(shown.map((m) => m.id));
  const selected = selection.filter((id) => visible.has(id));
  const chosen = selected.map((id) => media[id]);

  const emptyTimeline = !project.clips.length && !project.overlays?.length;
  const footage = emptyTimeline ? footageToAdd(project, media) : [];

  const now = useRef({ shown, selected });
  now.current = { shown, selected };

  const [actions] = useState<CardActions>(() => {
    const pick = (ids: string[]) => {
      now.current = { ...now.current, selected: ids };
      setSelection(ids);
    };
    const remove = (item: MediaItem) => {
      const { selected } = now.current;
      const { media } = useEditor.getState();
      void deleteMediaItems(selected.includes(item.id) ? selected.map((id) => media[id]).filter(Boolean) : [item]);
    };
    return {
      click(item, e) {
        const { shown, selected } = now.current;
        if (e.metaKey || e.ctrlKey) {
          anchor.current = item.id;
          pick(selected.includes(item.id) ? selected.filter((id) => id !== item.id) : [...selected, item.id]);
        } else if (e.shiftKey) {
          const ids = shown.map((m) => m.id);
          const from = Math.max(0, ids.indexOf(anchor.current ?? selected[0] ?? item.id));
          const to = ids.indexOf(item.id);
          pick(ids.slice(Math.min(from, to), Math.max(from, to) + 1));
        } else {
          anchor.current = item.id;
          pick([item.id]);
          if (item.type === 'audio' && item.status === 'ready' && e.detail === 1) audition(item.id);
        }
      },
      add: (item) => addAndLeave([item.id]),
      menu(item, at) {
        const { selected } = now.current;
        const list = selected.includes(item.id) ? selected : [item.id];
        if (!selected.includes(item.id)) {
          anchor.current = item.id;
          pick(list);
        }
        const media = useEditor.getState().media;
        const items = list.length > 1 ? manyMenu(list.map((id) => media[id])) : itemMenu(item, () => setRenaming(item.id));
        if (at instanceof HTMLElement) openMenu(at, items);
        else openContextMenu(at, items);
      },
      key(item, e) {
        const { shown, selected } = now.current;
        const several = selected.length > 1 && selected.includes(item.id);
        if (e.key === 'Enter') addAndLeave(several ? selected : [item.id]);
        else if (e.key === 'Delete' || e.key === 'Backspace') remove(item);
        else if (e.key === 'F2') setRenaming(item.id);
        else if (e.key === ' ' && item.type === 'audio' && item.status === 'ready') audition(item.id);
        else if (e.key === 'Escape' && (selected.length || useAudition.getState().id)) {
          pick([]);
          stopAudition();
          releaseFocus();
        } else if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey)) pick(shown.map((m) => m.id));
        else return;
        e.preventDefault();
        e.stopPropagation();
      },
      dragStart(item, e) {
        const { selected } = now.current;
        stopAudition();
        const list = selected.includes(item.id) ? selected : [item.id];
        startMediaDrag(e, list);
        // changing the page while a drag begins can cancel it
        if (!selected.includes(item.id)) setTimeout(() => pick(list), 0);
      },
      dragEnd: endMediaDrag,
      rename: setRenaming,
    };
  });

  const { box, onPointerDown } = useBoxSelect(() => now.current.selected, setSelection);

  useEffect(() => stopAudition, []);
  // a click elsewhere takes the keyboard away from the files: Delete must mean what was clicked
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const focused = document.activeElement as HTMLElement | null;
      if (focused && panel.current?.contains(focused) && !panel.current.contains(e.target as Node)) focused.blur();
    };
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, []);

  const scrollerKeys = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.length) void deleteMediaItems(chosen);
    else if (e.key === 'Enter' && selected.length) addAndLeave(selected);
    else if (e.key === 'Escape' && selected.length) setSelection([]);
    else if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey)) setSelection(shown.map((m) => m.id));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="media-tab" ref={panel}>
      <header className="panel-head">
        <h2>Media</h2>
        <button className="btn" onClick={(e) => recordMenu(e.currentTarget)} aria-label="Record" data-tip="Record screen or camera">
          <Disc size={14} className="record-dot" /> <span className="btn-label">Record</span>
        </button>
        <button className="btn primary" onClick={() => void chooseAndImport()} data-tip="Videos, music, sounds and images">
          <Upload size={14} /> Import
        </button>
      </header>
      {(all.length > 0 || uploading) && (
        <div className="panel-tools">
          <Segmented
            className="wide scope"
            label="Which files"
            value={showAll ? 'all' : 'video'}
            onChange={(v) => setShowAll(v === 'all')}
            options={[
              { value: 'video', label: <>This video <small>{inVideo.length}</small></>, tip: 'Files imported into or used by this video' },
              { value: 'all', label: <>All media <small>{all.length}</small></>, tip: 'Everything ever imported, to reuse intros, logos and music' },
            ]}
          />
          <label className="search">
            <Search size={13} />
            <input
              value={query}
              placeholder="Search media"
              aria-label="Search media"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  setQuery('');
                  e.currentTarget.blur();
                }
              }}
            />
            {query && (
              <button aria-label="Clear search" onClick={() => setQuery('')}>
                <X size={12} />
              </button>
            )}
          </label>
          <button
            className="btn ghost icon"
            data-tip="Sort"
            aria-label="Sort media"
            onClick={(e) =>
              openMenu(
                e.currentTarget,
                SORTS.map((s) => ({ label: s.label, checked: s.id === sort, onClick: () => (setSort(s.id), savePref('mediaSort', s.id)) })),
                'right',
              )
            }
          >
            <ArrowDownUp size={14} />
          </button>
          <Segmented
            className="wide"
            label="Kind of media"
            value={type}
            onChange={setType}
            options={[
              { value: 'all', label: 'All' },
              { value: 'video', label: 'Video' },
              { value: 'audio', label: 'Audio' },
              { value: 'image', label: 'Images' },
            ]}
          />
        </div>
      )}
      <div className="panel-scroll media-scroll" tabIndex={-1} onPointerDown={onPointerDown} onKeyDown={scrollerKeys}>
        <Uploads />
        {footage.length > 0 && (
          <div className="media-banner" data-no-box>
            <span>Double-click or drag a clip to the timeline.</span>
            <button className="btn primary" onClick={() => (releaseFocus(), addAllInOrder())} data-tip={`All ${plural(footage.length, 'file')} of this video, in ${orderBy === 'name' ? 'name' : 'recording'} order`}>
              <ListPlus size={14} /> Add all in order
            </button>
          </div>
        )}
        {all.length === 0 && !uploading ? (
          <button className="empty-drop" onClick={() => void chooseAndImport()}>
            <Upload size={28} />
            <strong>Bring in your footage</strong>
            <span>Drop videos, music and images anywhere in this window, paste them, or click to choose files.</span>
          </button>
        ) : (
          <>
            {!showAll && inVideo.length === 0 && !uploading ? (
              <div className="empty-note center">
                <strong>Nothing in this video yet</strong>
                <span>Import footage, or use a file from an earlier video.</span>
                <button className="btn" onClick={() => void chooseAndImport()}>
                  <Upload size={13} /> Import
                </button>
                <button className="btn" onClick={() => setShowAll(true)}>
                  Show all media
                </button>
              </div>
            ) : (
              shown.length === 0 && !uploading && (
                <div className="empty-note center">
                  <span>Nothing matches. Try another word or show all kinds.</span>
                  {!showAll && all.some(matches) && (
                    <button className="btn" onClick={() => setShowAll(true)}>
                      Search all media
                    </button>
                  )}
                </div>
              )
            )}
            <div className="media-grid">
              {shown.map((m) => (
                <MediaCard
                  key={m.id}
                  item={m}
                  used={used.has(m.id)}
                  watermark={project.watermark?.mediaId === m.id}
                  selected={selected.includes(m.id)}
                  marking={selected.length > 1}
                  renaming={renaming === m.id}
                  actions={actions}
                />
              ))}
            </div>
            {shown.length > 0 && selected.length < 2 && <p className="hint">Double-click adds to the timeline. Shift or Cmd click, or drag a box, to select several.</p>}
          </>
        )}
        {selected.length > 1 && (
          <div className="selection-bar" data-no-box role="toolbar" aria-label="Selected files">
            <strong>{selected.length} selected</strong>
            <button className="btn ghost icon small" onClick={() => setSelection([])} aria-label="Clear the selection" data-tip="Clear the selection">
              <X size={13} />
            </button>
            <span className="grow" />
            <Segmented
              label="Order for adding"
              value={orderBy}
              onChange={(v) => (setOrderBy(v), savePref('addOrder', v))}
              options={[
                { value: 'name', label: 'By name', tip: 'Add or drag them in name order' },
                { value: 'recorded', label: 'By time', tip: 'Add or drag them in the order they were recorded' },
              ]}
            />
            <button className="btn primary" onClick={() => addAndLeave(selected, orderBy)}>
              <ListPlus size={14} /> Add
            </button>
            <button className="btn icon" onClick={() => void deleteMediaItems(chosen)} aria-label={`Delete ${selected.length} files`} data-tip={`Delete ${selected.length} files`}>
              <Trash2 size={14} />
            </button>
          </div>
        )}
        {box && <div className="box-select" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
      </div>
    </div>
  );
}

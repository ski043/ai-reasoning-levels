import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpFromLine, AudioLines, BookmarkPlus, ClipboardPaste, Combine, Copy, Crosshair, Eye, EyeOff, Film, Focus, GalleryThumbnails, Headphones, Layers, Lock, LockOpen, Mic, Plus, Replace, ScanSearch, Scissors, Snowflake, Trash2, UnfoldHorizontal, VenetianMask, Volume2, VolumeX } from 'lucide-react';
import type { AudioItem, Clip, Marker, MediaItem, TrackState } from '../../../shared/model/types.ts';
import { heardOf } from '../../../shared/timeline/clip.ts';
import { transitionDef } from '../../../shared/render/shaders/transitions.ts';
import { cursor, look, player, projectLength, seek } from '../engine/index.ts';
import { joinable, looseCuts } from '../edit/join.ts';
import { hasJump } from '../edit/jumps.ts';
import { entryOf, isMediaList, isSound, isUpper, type Entry, type Row } from '../edit/model.ts';
import { neighbour } from '../edit/ops.ts';
import { zoomIn } from '../edit/zoom.ts';
import { useStore } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import * as act from '../state/actions.ts';
import { sceneInSelection } from '../state/cameras.ts';
import { keysOf, run } from '../state/commands.ts';
import { doc, heardIn, mediaOf, openDialog, select, selectCut, store, toast, useEditor, useEditorShallow } from '../state/editor.ts';
import { release } from '../state/following.ts';
import { droppedFiles } from '../state/library.ts';
import { showFrame, startZoom } from '../state/zooming.ts';
import { openMenu, type MenuItem } from '../ui/float.tsx';
import { Button } from '../ui/kit.tsx';
import { ClipView } from './ClipView.tsx';
import { contentPoint, hueOf, onWheel, startMarquee, startPan, startTransition, startTrim } from './gestures.ts';
import { MarkerFlag, Ruler, RULER } from './Ruler.tsx';
import { GAP, heightOf, rowsOf, type RowInfo } from './rows.ts';
import { TimelineBar } from './TimelineBar.tsx';
import { ui, type TimelineUi } from './ui.ts';
import { HEADER, LEAD_IN, timeAt, view, zoomToFit } from './view.ts';

const CHUNK = 600;
/** Texts narrower than this many pixels are shown together as one block. */
const NARROW = 3;

export function Timeline() {
  const s = useEditorShallow((x) => ({ doc: x.doc, media: x.media, zoom: x.zoom, selection: x.selection, cut: x.cut, tool: x.tool, rows: x.rows, phase: x.phase }));
  const { lifted, shift, gliding, blade, ghost, marquee, guide, target, aim } = useStore(ui, (x) => x);
  const scroller = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1000, height: 260 });
  const [win, setWin] = useState({ from: 0, to: 2400 });
  const { zoom } = s;
  const rows = useMemo(() => rowsOf(s.doc, s.rows), [s.doc, s.rows]);

  // ---- which part is visible -------------------------------------------------------------
  const track = useCallback(() => {
    const el = scroller.current!;
    const left = el.scrollLeft;
    const from = Math.floor((left - CHUNK * 0.5) / CHUNK) * CHUNK;
    const to = Math.ceil((left + el.clientWidth - HEADER + CHUNK * 0.5) / CHUNK) * CHUNK;
    setWin((w) => (w.from === from && w.to === to ? w : { from, to }));
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current!;
    view.scroller = el;
    const measure = () => { setSize({ width: el.clientWidth, height: el.clientHeight }); track(); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { watch.disconnect(); el.removeEventListener('wheel', onWheel); view.scroller = null; };
  }, [track]);
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (view.anchor) {
      el.scrollLeft = LEAD_IN + view.anchor.time * zoom - view.anchor.x;
      view.anchor = null;
    }
    track();
  }, [zoom, track]);
  const opened = s.phase === 'ready' ? s.doc.id : null;
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    // A project that was just opened is shown as a whole. Creating it on the server is not opening.
    if (opened === null || fitted.current === opened) return;
    const created = fitted.current === '' && store.get().past.length > 0;
    fitted.current = opened;
    if (!created) zoomToFit();
  }, [opened]);

  // ---- place of the main track -------------------------------------------------------------
  const room = size.height - RULER;
  const above = heightOf(rows.upper);
  const below = heightOf(rows.audio);
  const wanted = Math.max(52, Math.min((room - rows.main.height) * 0.46, room - rows.main.height - below - 30));
  const mainTop = Math.round(Math.max(wanted, above + 30));
  const tall = Math.max(room, mainTop + rows.main.height + GAP + below + 44);
  const lastTop = useRef(mainTop);
  useLayoutEffect(() => {
    scroller.current!.scrollTop += mainTop - lastTop.current;
    lastTop.current = mainTop;
  }, [mainTop]);
  const lane = size.width - HEADER;
  const wide = Math.max(lane, LEAD_IN + projectLength() * zoom + lane * 0.55);

  // ---- the playhead -----------------------------------------------------------------------------
  const head = useRef<HTMLDivElement>(null);
  const second = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let seen = true;
    const place = (time: number) => {
      const x = LEAD_IN + time * zoom;
      head.current!.style.transform = `translateX(${HEADER + x}px)`;
      const el = scroller.current!;
      if (!player.state.get().playing || store.get().source) { seen = true; return; }
      const at = x - el.scrollLeft;
      const visible = at >= 0 && at <= el.clientWidth - HEADER - 24;
      // Turns the page when the playhead runs out of the picture, unless the user looks elsewhere.
      if (!visible && seen) { el.scrollLeft = Math.max(0, x - 60); seen = true; } else seen = visible;
    };
    const glance = (at: number | null) => {
      const time = store.get().source ? null : at;
      const el = second.current!;
      el.style.display = time === null ? 'none' : '';
      if (time !== null) el.style.transform = `translateX(${HEADER + LEAD_IN + time * zoom}px)`;
    };
    place(cursor.value);
    glance(player.glance.value);
    const stop = [cursor.listen(place), player.glance.listen(glance)];
    return () => stop.forEach((f) => f());
  }, [zoom]);

  // ---- pointer -------------------------------------------------------------------------------------
  const down = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('[data-header], [data-own]')) return;
    if (e.button === 1 || (e.button === 0 && s.tool === 'hand')) { e.preventDefault(); startPan(e); return; }
    if (e.button === 0) startMarquee(e);
  };
  const skim = (e: React.PointerEvent) => {
    if (ui.get().blade && !(e.target as Element).closest('[data-clip]')) ui.set({ blade: null, guide: null });
    const state = store.get();
    if (!state.skim || state.source || e.buttons || player.state.get().playing) return;
    if ((e.target as Element).closest('[data-header]')) { look(null); return; }
    const t = timeAt(e.clientX);
    look(t <= projectLength() ? t : null, true);
  };

  // ---- files from outside ----------------------------------------------------------------------------
  const over = (e: React.DragEvent) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const row = (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-row]') as HTMLElement | null)?.dataset.row as Row | undefined;
    ui.set({ target: row ?? 'main', guide: row === 'main' ? null : timeAt(e.clientX) });
  };
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const row = ui.get().target ?? 'main';
    const time = timeAt(e.clientX);
    ui.set({ target: null, guide: null });
    void droppedFiles(e.dataTransfer).then((files) => {
      if (files.length === 0) return;
      toast(files.length === 1 ? 'The file appears here as soon as it is imported.' : 'The files appear here as soon as they are imported.');
      void act.importTo(files, { row: row === 'captions' ? 'main' : row, time });
    });
  };

  const menu = useCallback((e: React.MouseEvent, entry: Entry) => {
    e.preventDefault();
    e.stopPropagation();
    if (!store.get().selection.has(entry.id)) select([entry.id]);
    openMenu(e, clipMenu(entry));
  }, []);
  const open = useCallback((entry: Entry) => {
    if (entry.list === 'titles') { const t = cursor.value; if (t < entry.start || t >= entry.end) seek((entry.start + entry.end) / 2); store.set({ typing: entry.id }); }
    if (entry.list === 'cues') store.set({ panel: 'captions', panelOpen: true });
    if (zoomIn(entry)) showFrame(entry.id);
  }, []);
  const emptyMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const t = timeAt(e.clientX);
    openMenu(e, [
      { label: 'Paste', keys: keysOf('paste'), icon: <ClipboardPaste size={14} />, off: store.get().clipboard.length === 0, run: () => { seek(t); act.paste(); } },
      { label: 'Import files…', keys: keysOf('import'), run: () => run('import') },
      '-',
      { label: 'Add a title here', run: () => { act.addTitle({}, undefined, t); } },
      { label: 'Add an adjustment layer here', run: () => { act.addAdjustment({ color: {} }, t); } },
      { label: 'Zoom in here…', icon: <ScanSearch size={14} />, run: () => { seek(t); startZoom(); } },
      { label: 'Add a marker here', run: () => { act.addMarker(t); } },
      '-',
      { label: 'Close all gaps', run: () => run('close-gaps') },
      { label: 'Fit everything into the window', keys: keysOf('zoom-fit'), run: zoomToFit },
    ]);
  };

  const strip = (info: RowInfo, top: number) => (
    <Lane
      key={info.row} info={info} top={top} zoom={zoom} win={win} media={s.media} selection={s.selection} cut={s.cut} track={s.doc.tracks?.[info.row]} lifted={lifted}
      shift={shift && info.entries.some((x) => shift.ids.has(x.id)) ? shift : null} blade={blade && info.entries.some((x) => x.id === blade.id) ? blade : null} target={target === info.row} aim={aim} onMenu={menu} onOpen={open}
    />
  );
  const lanes: React.ReactNode[] = [];
  let y = mainTop - above;
  for (const info of rows.upper) { lanes.push(strip(info, y)); y += info.height + GAP; }
  lanes.push(strip(rows.main, y));
  y += rows.main.height + GAP;
  for (const info of rows.audio) { lanes.push(strip(info, y)); y += info.height + GAP; }
  const empty = s.doc.clips.length === 0 && rows.upper.length === 0 && rows.audio.length === 0;

  return (
    <section className="timeline" aria-label="Timeline">
      <TimelineBar />
      <div
        ref={scroller} className={cx('tl-scroll scroll', `tool-${s.tool}`, gliding && 'gliding')} onScroll={track} onPointerDown={down} onPointerMove={skim}
        onPointerLeave={() => { if (store.get().skim) look(null); if (ui.get().blade) ui.set({ blade: null, guide: null }); }}
        onDragOver={over} onDragLeave={() => ui.set({ target: null, guide: null })} onDrop={drop} onContextMenu={emptyMenu}
      >
        <div className="tl-content" style={{ width: HEADER + wide, height: RULER + tall }}>
          <div className="tl-ruler" style={{ height: RULER }} data-own="">
            <div className="tl-corner" data-header="" />
            <Ruler zoom={zoom} fps={s.doc.fps} width={lane} />
            <Markers markers={s.doc.markers} zoom={zoom} shift={shift && s.doc.markers?.some((m) => shift.ids.has(m.id)) ? shift : null} />
          </div>
          <div className="tl-rows" style={{ height: tall }}>{lanes}</div>
          {target === 'new-v' && <div className="newlane" style={{ top: RULER + mainTop - above - 27 }}>New layer</div>}
          {target === 'new-a' && <div className="newlane" style={{ top: RULER + y }}>New sound track</div>}
          <Range tall={tall} zoom={zoom} />
          {guide !== null && <div className="guide" style={{ left: HEADER + LEAD_IN + guide * zoom }} />}
          {marquee && <div className="marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
          {ghost && <div className="ghost" style={{ left: ghost.x, top: ghost.y, width: ghost.w, height: ghost.h, '--hue': ghost.hue } as React.CSSProperties}>{ghost.label}</div>}
          <div ref={second} className="skimhead" />
          <div ref={head} className="playhead"><i /></div>
        </div>
        {empty && s.phase === 'ready' && (
          <div className="tl-empty" data-own="">
            <Film size={20} />
            <span><strong>Drop videos, pictures or music here</strong><br />or import them and put them together in any order.</span>
            <Button small onClick={() => void act.pickFiles()}><Plus size={14} />Import files</Button>
          </div>
        )}
      </div>
      <Note />
    </section>
  );
}

const Markers = memo(function Markers({ markers, zoom, shift }: { markers: readonly Marker[] | undefined; zoom: number; shift: TimelineUi['shift'] }) {
  return <>{markers?.map((m) => <MarkerFlag key={m.id} marker={m} zoom={zoom} shift={shift?.ids.has(m.id) ? shift.by : 0} />)}</>;
});

function Range({ tall, zoom }: { tall: number; zoom: number }) {
  const range = useEditor((s) => s.range);
  if (range.from === null && range.to === null) return null;
  const from = range.from ?? 0;
  const to = range.to ?? projectLength();
  return <div className="tl-range" style={{ left: HEADER + LEAD_IN + from * zoom, width: Math.max(1, (to - from) * zoom), top: RULER, height: tall }} />;
}

function Note() {
  const note = useStore(ui, (x) => x.note);
  return note && <div className="tl-note mono" style={{ left: note.x + 14, top: note.y - 32 }}>{note.text}</div>;
}

// ---- one track ----------------------------------------------------------------------------------------

interface LaneProps {
  info: RowInfo;
  top: number;
  zoom: number;
  win: { from: number; to: number };
  media: ReadonlyMap<string, MediaItem>;
  selection: ReadonlySet<string>;
  cut: string | null;
  track: TrackState | undefined;
  lifted: ReadonlySet<string>;
  shift: { ids: ReadonlySet<string>; by: number } | null;
  blade: { time: number; id: string } | null;
  target: boolean;
  aim: string | null;
  onMenu: (e: React.MouseEvent, entry: Entry) => void;
  onOpen: (entry: Entry) => void;
}

function Lane({ info, top, zoom, win, media, selection, cut, track, lifted, shift, blade, target, aim, onMenu, onOpen }: LaneProps) {
  const shown = info.entries.filter((e) => LEAD_IN + e.end * zoom + (shift?.by ?? 0) >= win.from && LEAD_IN + e.start * zoom <= win.to);
  const off = !!track?.hidden || (isSound(info.row) && !!track?.muted);
  const pictures = info.row === 'main' || isUpper(info.row);
  const items: React.ReactNode[] = [];
  let block = null as { id: string; list: Entry['list']; from: number; to: number } | null;
  const finish = () => {
    if (block) items.push(<div key={`block:${block.id}`} className={cx('clip block', block.list, off && 'dimmed')} style={{ left: block.from, width: Math.max(2, block.to - block.from), height: info.height, '--hue': hueOf(block.list) } as React.CSSProperties} aria-hidden="true" />);
    block = null;
  };
  for (const e of shown) {
    const by = shift?.ids.has(e.id) ? shift.by : 0;
    const x = LEAD_IN + e.start * zoom + by;
    const w = (e.end - e.start) * zoom;
    if (w < NARROW && !isMediaList(e.list) && !selection.has(e.id) && !lifted.has(e.id)) {
      if (block?.list === e.list && x >= block.from && x - block.to < NARROW) block.to = Math.max(block.to, x + w);
      else { finish(); block = { id: e.id, list: e.list, from: x, to: x + w }; }
      continue;
    }
    finish();
    items.push(
      <Fragment key={e.id}><ClipView
        entry={e} media={isMediaList(e.list) ? media.get((e.item as Clip).mediaId) : undefined} heard={isMediaList(e.list) ? media.get(heardOf(e.item as Clip).mediaId) : undefined} zoom={zoom} x={x} w={w - 1} height={info.height}
        from={Math.max(0, win.from - x)} to={Math.max(0, Math.min(w - 1, win.to - x))} selected={selection.has(e.id)} lifted={lifted.has(e.id)}
        dimmed={off || !!(e.item as Clip).disabled} locked={!!track?.locked} blade={blade?.id === e.id ? (blade.time - e.start) * zoom : null} aimed={aim === e.id} onMenu={onMenu} onOpen={onOpen}
      />{pictures && <CutMark entry={e} zoom={zoom} shift={by} height={info.height} selected={cut === e.id} />}</Fragment>,
    );
  }
  finish();
  return (
    <div className={cx('lane', info.row, target && 'target', track?.locked && 'locked')} data-row={info.row} style={{ top, height: info.height }}>
      <TrackHeader info={info} track={track} />
      <div className="lane-items">{items}</div>
    </div>
  );
}

/** The place where two clips meet. Shows the transition, or offers to add one. */
function CutMark({ entry, zoom, shift, height, selected }: { entry: Entry; zoom: number; shift: number; height: number; selected: boolean }) {
  if (entry.list !== 'clips' && entry.list !== 'overlays') return null;
  const t = (entry.item as Clip).transition;
  const before = neighbour(doc(), entry.id, 'before');
  if (!t && (!before || entry.list !== 'clips')) return null;
  const room = Math.min((entry.end - entry.start) * zoom, before ? (before.end - before.start) * zoom : Infinity);
  if (!t && room < 40) return null;
  const x = LEAD_IN + entry.start * zoom + shift;
  const openPanel = () => store.set({ panel: 'transitions', panelOpen: true });
  if (!t) {
    // Lies on the edges of two clips, so dragging it trims the one under the pointer.
    const add = () => { selectCut(entry.id); openPanel(); };
    return (
      <button type="button" className="cutmark add" style={{ left: x, top: height / 2 }} data-own="" aria-label="Add a transition here" data-tip="Add a transition"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const box = e.currentTarget.getBoundingClientRect();
          const left = e.clientX < box.left + box.width / 2;
          startTrim(e, left ? before! : entry, left ? 'end' : 'start', add);
        }}
        onClick={(e) => { if (e.detail === 0) add(); }}><Plus size={11} /></button>
    );
  }
  const w = Math.max(14, Math.min(room, t.duration * zoom));
  return (
    <div className={cx('cutmark has', selected && 'selected')} style={{ left: x - w / 2, width: w, height }}>
      <svg viewBox="0 0 20 20" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0L10 10L0 20Z M20 0L10 10L20 20Z" /></svg>
      <div className="grip" data-own="" role="button" aria-label={`Transition ${transitionDef(t.type).label}`} data-tip={transitionDef(t.type).label}
        onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) selectCut(entry.id); }} onDoubleClick={openPanel}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); selectCut(entry.id); openMenu(e, [{ label: 'Change transition…', run: openPanel }, { label: 'Use it for every cut', run: () => act.transitionEverywhere(t.type) }, '-', { label: 'Remove', bad: true, keys: keysOf('delete'), run: () => act.applyTransition(null, [entry.id]) }]); }}
      >
        <b onPointerDown={(e) => { e.stopPropagation(); startTransition(e, entry.id, -1); }} />
        <b onPointerDown={(e) => { e.stopPropagation(); startTransition(e, entry.id, 1); }} />
      </div>
    </div>
  );
}

const TrackHeader = memo(function TrackHeader({ info, track }: { info: RowInfo; track: TrackState | undefined }) {
  const { row } = info;
  const sound = isSound(row);
  const flag = (key: 'muted' | 'hidden' | 'locked' | 'solo', on: string, offText: string, icons: [React.ReactNode, React.ReactNode]) => (
    <button type="button" className={cx(track?.[key] && 'on', key)} aria-pressed={!!track?.[key]} aria-label={`${track?.[key] ? offText : on} ${info.name}`} data-tip={track?.[key] ? offText : on}
      onClick={() => act.setTrack(row, track?.[key] ? offText : on, { [key]: track?.[key] ? undefined : true })}>{track?.[key] ? icons[1] : icons[0]}</button>
  );
  return (
    <div className="track" data-header="" onContextMenu={(e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu(e, [
        { label: 'Select everything on this track', off: info.entries.length === 0, run: () => select(info.entries.map((x) => x.id)) },
        { label: track?.locked ? 'Unlock' : 'Lock', run: () => act.setTrack(row, track?.locked ? 'Unlock' : 'Lock', { locked: track?.locked ? undefined : true }) },
        { label: 'Delete everything on this track', bad: true, off: info.entries.length === 0, run: () => { select(info.entries.map((x) => x.id)); act.removeSelection(); } },
      ]);
    }}>
      {row === 'main' ? <Film size={13} /> : sound ? <AudioLines size={13} /> : <Layers size={13} />}
      <span className="cutoff">{info.name}</span>
      <div>
        {row !== 'captions' && flag('muted', 'Mute', 'Sound on', [<Volume2 size={13} key="a" />, <VolumeX size={13} key="b" />])}
        {sound && flag('solo', 'Hear only this', 'Hear all', [<Headphones size={13} key="a" />, <Headphones size={13} key="b" />])}
        {!sound && flag('hidden', 'Hide', 'Show', [<Eye size={13} key="a" />, <EyeOff size={13} key="b" />])}
        {flag('locked', 'Lock', 'Unlock', [<LockOpen size={13} key="a" />, <Lock size={13} key="b" />])}
      </div>
    </div>
  );
});

// ---- menu of a clip --------------------------------------------------------------------------------------------

export function clipMenu(entry: Entry): MenuItem[] {
  const media = isMediaList(entry.list) ? mediaOf((entry.item as Clip).mediaId) : undefined;
  const sounds = !!heardIn(entry.item)?.hasAudio;
  const p = doc();
  const { selection } = store.get();
  const cmd = (id: string, label: string, extra: Partial<Extract<MenuItem, { label: string }>> = {}): MenuItem => ({ label, keys: keysOf(id), run: () => run(id), ...extra });
  const picture = entry.list === 'clips' || entry.list === 'overlays';
  const items: MenuItem[] = [
    ...(zoomIn(entry) ? [{ label: 'Choose the part in the picture', icon: <ScanSearch size={14} />, run: () => showFrame(entry.id) }, '-' as const] : []),
    cmd('split', 'Split at the playhead', { icon: <Scissors size={14} /> }),
    ...((selection.size > 1 && selection.has(entry.id) ? looseCuts(p, selection).length > 0 : joinable(p, entry.id, 'after') ?? joinable(p, entry.id, 'before')) ? [cmd('join', 'Join with the part next to it', { icon: <Combine size={14} /> })] : []),
    cmd('copy', 'Copy', { icon: <Copy size={14} /> }),
    cmd('cut', 'Cut'),
    cmd('duplicate', 'Duplicate'),
    cmd('paste-style', 'Paste style', { off: store.get().clipboard.length === 0 }),
    ...(entry.list === 'cues' ? [] : [cmd('save-design', 'Save for all projects…', { icon: <BookmarkPlus size={14} /> })]),
    '-',
  ];
  const scene = media ? sceneInSelection() : null;
  if (scene) items.push(cmd('use-cameras', scene === 'cameras' ? 'Use as cameras of one scene' : 'Use the recording as the sound of the video', { icon: scene === 'cameras' ? <GalleryThumbnails size={14} /> : <Mic size={14} /> }));
  if (media) items.push(cmd('replace', 'Replace the file…', { icon: <Replace size={14} /> }));
  if (media?.type === 'video') items.push(cmd('freeze', 'Freeze frame at the playhead', { icon: <Snowflake size={14} /> }), cmd('reverse', 'Play backwards', { checked: !!(entry.item as Clip).reverse }), cmd('steady', 'Stabilise', { checked: !!(entry.item as Clip).steady }));
  if (picture && sounds) items.push(cmd('detach', 'Detach audio'), { label: 'Cut out silent parts…', run: () => openDialog({ kind: 'silence', id: entry.id }) });
  if (entry.list === 'clips' && hasJump(p, entry.id, mediaOf)) items.push(cmd('soften', act.SOFTEN));
  if (entry.list === 'audio' && media && (entry.item as AudioItem).audio?.role === 'music') items.push(cmd('fit-music', 'Make it as long as the video', { icon: <UnfoldHorizontal size={14} /> }));
  else if (entry.list === 'audio' && media) items.push({ label: 'Cut out silent parts…', run: () => openDialog({ kind: 'silence', id: entry.id }) });
  if (sounds && !((entry.item as AudioItem).audio?.role === 'music') && (entry.list !== 'clips' || selection.size > 1)) items.push(cmd('match-sound', entry.list === 'audio' ? 'Line up with the camera sound' : 'Line up by the sound', { icon: <AudioLines size={14} /> }));
  if (sounds) items.push(cmd('mute', 'Mute', { checked: !!(entry.item as Clip).muted }));
  const tied = (entry.item as Clip).follow;
  if (picture) items.push(cmd('hide', 'Hide a face or something else…', { icon: <VenetianMask size={14} /> }), cmd('hold', 'Let the camera follow something…', { icon: <Focus size={14} /> }));
  if (['titles', 'shapes', 'overlays', 'adjustments'].includes(entry.list)) items.push(tied ? { label: 'Stop following', icon: <Crosshair size={14} />, run: () => release([entry.id]) } : cmd('follow', 'Follow something in the picture…', { icon: <Crosshair size={14} /> }));
  if (picture) items.push(cmd('lift-up', entry.list === 'clips' ? 'Move above the main track' : 'Move into the main track', { icon: <ArrowUpFromLine size={14} /> }));
  if (entry.list !== 'cues') items.push(cmd('disable', 'Turned on', { checked: !(entry.item as Clip).disabled }));
  if (media) items.push({ label: 'Show in the library', run: () => { store.set({ panel: media.type === 'audio' ? 'audio' : 'media', panelOpen: true }); setTimeout(() => window.dispatchEvent(new CustomEvent('kerf:show-media', { detail: media.id })), 60); } });
  items.push('-', cmd('delete', 'Delete', { icon: <Trash2 size={14} />, bad: true }));
  if (entry.list === 'clips') items.push(cmd('lift', 'Delete and leave a gap', { bad: true }));
  return items;
}

export const pointToEntry = (clientX: number, clientY: number): Entry | undefined => {
  void contentPoint;
  const id = (document.elementFromPoint(clientX, clientY)?.closest('[data-clip]') as HTMLElement | null)?.dataset.clip;
  return id ? entryOf(doc(), id) : undefined;
};

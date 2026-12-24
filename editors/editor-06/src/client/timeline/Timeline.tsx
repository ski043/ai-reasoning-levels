import { ArrowDown, ArrowUp, Import, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Project } from '@shared/types';
import { useCommand } from '../edit/commands';
import { isEmptyProject } from '../edit/ops';
import { useProject } from '../state/hooks';
import { useEditor, type HistoryEntry } from '../state/store';
import { Button, cx, IconButton, isTextEntry, Menu } from '../ui';
import { interfaceScale } from '../app/settings/scale';
import { installTimelineCommands } from './commands';
import { onDragLeave, onDragOver, onDrop } from './drop';
import { EdgeMark } from './EdgeMark';
import { takeKeyboard } from './elements';
import { installGlide } from './glide';
import { Headers } from './Headers';
import { Items } from './Items';
import { onKeyDown } from './keyboard';
import { layoutOf, useLayout, type Layout, type RowBox } from './layout';
import { setMarks } from './marks';
import { addRow, onContextMenu } from './menus';
import { MoveBy } from './MoveBy';
import { watchNew } from './navigate';
import { Pending } from './Pending';
import { installPlayhead } from './playhead';
import { changeHover, onHover, onHoverKey, onLeave, onPress } from './press';
import { onCopyRange } from './range';
import { leaveView, ownView, returnToView, watchView } from './remember';
import { Ruler } from './Ruler';
import { TimelineDialogs } from './TimelineDialogs';
import { Toolbar } from './Toolbar';
import { Transitions } from './Transitions';
import { attachView, HEAD, PAD, RULER, view } from './view';
import { onWheel } from './wheel';
import css from './Timeline.module.css';

export function Timeline() {
  const project = useProject(), root = useRef<HTMLDivElement>(null), open = !!project;
  // The width of the headers follows it.
  interfaceScale.use();
  useLayoutEffect(installTimelineCommands, []);
  // Native, because React also hears what is pressed in the menus and dialogs that are opened from here.
  useEffect(() => {
    const el = root.current, press = (e: PointerEvent) => { if (!isTextEntry(e.target)) takeKeyboard(); };
    el?.addEventListener('pointerdown', press, true);
    return () => el?.removeEventListener('pointerdown', press, true);
  }, [open]);
  if (!project) return null;
  return (
    <div ref={root} className={css.timeline} style={{ '--head': `${HEAD}px`, '--ruler': `${RULER}px`, '--pad': `${PAD}px` } as React.CSSProperties}>
      <Toolbar />
      <Tracks project={project} />
      <TimelineDialogs />
    </div>
  );
}

function Tracks({ project: p }: { project: Project }) {
  const layout = useLayout(p), tool = useEditor((s) => s.tool);
  const scroller = useRef<HTMLDivElement>(null), content = useRef<HTMLDivElement>(null), above = useRef<HTMLDivElement>(null), field = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null), code = useRef<HTMLSpanElement>(null);
  const [snap, blader, landing, band, bubble, ghosts] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];

  useLayoutEffect(() => {
    const el = scroller.current!;
    setMarks({ snap: snap.current!, blade: blader.current!, landing: landing.current!, band: band.current!, bubble: bubble.current!, ghosts: ghosts.current! });
    const off = [
      attachView({ scroller: el, content: content.current!, origins: [above.current!, field.current!] }),
      installPlayhead([grip.current!, line.current!], code.current!),
      installGlide(field.current!, css.glide),
      watchView(), watchNew(),
    ];
    // One native listener each: they know the event before React does, and dragging needs no component to be drawn.
    const stop = new AbortController(), { signal } = stop;
    el.addEventListener('pointerdown', onPress, { signal });
    el.addEventListener('pointermove', onHover, { signal, passive: true });
    el.addEventListener('pointerleave', onLeave, { signal });
    // The focus is with the tracks as a whole and not with the item that is pressed, so the keys keep their meaning.
    el.addEventListener('mousedown', (e) => { if (!(e.target as Element).closest('input')) e.preventDefault(); }, { signal });
    el.addEventListener('contextmenu', onContextMenu, { signal });
    el.addEventListener('keydown', onKeyDown, { signal });
    el.addEventListener('wheel', onWheel, { signal, passive: false });
    for (const type of ['dragenter', 'dragover'] as const) el.addEventListener(type, onDragOver, { signal });
    el.addEventListener('dragleave', onDragLeave, { signal });
    el.addEventListener('drop', onDrop, { signal });
    for (const type of ['keydown', 'keyup'] as const) window.addEventListener(type, onHoverKey, { signal });
    for (const type of ['copy', 'cut'] as const) document.addEventListener(type, onCopyRange, { signal, capture: true });
    return () => { stop.abort(); off.forEach((f) => f()); setMarks(null); };
  }, []);
  useEffect(changeHover, [tool]);
  useFirstView(p);
  useSteadyMain(layout);

  return (
    <div className={css.body}>
      <div ref={scroller} className={cx(css.scroller, tool === 'blade' && css.blade)} data-timeline-scroller role="group" aria-label="Tracks and ruler" tabIndex={-1}>
        <div ref={content} className={css.content} style={{ height: layout.height + RULER }}>
          <div className={css.corner} data-own-press>
            <span ref={code} className={css.code} aria-hidden />
            <Menu align="end" trigger={<IconButton icon={Plus} size="s" label="Add track" />} items={[{ label: 'For pictures and titles', onSelect: () => addRow('v') }, { label: 'For sound', onSelect: () => addRow('a') }]} />
          </div>
          <div className={css.ruler} data-ruler>
            <div ref={above} className={css.origin}>
              <Ruler project={p} />
              <div ref={grip} className={css.grip} data-playhead aria-hidden />
            </div>
          </div>
          <div className={css.lanes} role="group" aria-label="Tracks">
            {layout.rows.map((r) => <div key={r.key} className={cx(css.lane, r.lane === 'main' && css.main, r.meta.locked && css.locked)} style={{ top: r.top, height: r.height }} data-lane={r.key} />)}
            <div ref={field} className={css.origin}>
              <RangeShade />
              <Items project={p} layout={layout} />
              <Transitions project={p} main={layout.main} />
              <EdgeMark project={p} layout={layout} />
              <Pending layout={layout} />
              <div ref={landing} className={css.landing} hidden />
              <div ref={blader} className={css.bladeLine} hidden />
              <div ref={band} className={css.band} hidden />
              <div ref={line} className={css.playhead} aria-hidden />
              <div ref={snap} className={css.snap} hidden />
            </div>
          </div>
          {/* After the items, so Tab comes to these first. */}
          <div className={css.headers} data-headers data-own-press><Headers layout={layout} /></div>
        </div>
      </div>
      {isEmptyProject(p) && <Invitation main={layout.main} />}
      <BackToMain layout={layout} />
      <MoveBy />
      <div ref={ghosts} className={css.ghosts} aria-hidden />
      <div ref={bubble} className={css.bubble} hidden role="status" />
    </div>
  );
}

function RangeShade() {
  const range = useEditor((s) => s.range);
  return range && <div className={css.shade} style={{ left: `calc(var(--pps) * ${range.start}px)`, width: `calc(var(--pps) * ${range.end - range.start}px)` }} />;
}

/** Lies in the main track of an empty project, where the first files will go. */
function Invitation({ main }: { main: RowBox }) {
  const load = useCommand('import');
  return (
    <div className={css.invitation} style={{ top: main.top + RULER, height: main.height }}>
      <div>
        <strong>Drop videos, photos or music here</strong>
        <p>From your computer or from the library. They line up one behind the other.</p>
      </div>
      <Button icon={Import} onClick={load.run}>Import files</Button>
    </div>
  );
}

/**
 * A project opens where it was left, and otherwise with all of the video in sight. The first clip gets a good size. When
 * everything was deleted and comes back, the view does as well.
 */
function useFirstView(p: Project): void {
  const last = useRef<{ project: Project; empty: boolean; history: HistoryEntry[] }>(null), empty = isEmptyProject(p), dragging = useEditor((s) => !!s.gesture);
  useLayoutEffect(() => {
    if (dragging) return;
    const before = last.current, { history } = useEditor.getState();
    last.current = { project: p, empty, history };
    // It goes on under another id when a copy is kept after a conflict.
    const same = !!before && (before.project.id === p.id || before.project.clips === p.clips);
    if (!same) leaveView();
    if (empty) { if (!same) view.scrollTo(0, 0); }
    else if (!same) { if (!returnToView(p.id)) { view.fit(); showMain(layoutOf(p)); } }
    else if (before.empty && !(before.history.some((h) => h.project === p) && returnToView(p.id))) view.fit(0.7);
    ownView(p.id);
  }, [p.id, empty, dragging]);
}

/** The main track in the middle, or a little lower when that shows the topmost track whole. */
function showMain({ rows, main }: Layout): void {
  const middle = main.top - (view.height - main.height) / 2, cut = rows.find((r) => r.top < middle && middle < r.top + r.height);
  view.scrollTo(view.left, Math.max(0, Math.round(cut && main.top + main.height - cut.top <= view.height ? cut.top - 2 : middle)));
}

/** The main track stays where it is on the screen when tracks above it come, go or change their height. */
function useSteadyMain(layout: Layout): void {
  const last = useRef(layout.main.top), { top } = layout.main;
  useLayoutEffect(() => {
    const by = top - last.current;
    last.current = top;
    const el = view.element;
    if (by && el && (view.top > 0 || el.scrollHeight > el.clientHeight + 1)) view.scrollTo(view.left, Math.max(0, view.top + by));
  }, [top]);
}

/** With many tracks the main one can be scrolled away. This brings it back. */
function BackToMain({ layout }: { layout: Layout }) {
  const { top, height } = layout.main, [place, setPlace] = useState<'above' | 'below' | null>(null);
  useEffect(() => {
    const look = () => setPlace(top + height < view.top + 8 ? 'above' : top > view.top + view.height - 8 ? 'below' : null);
    look();
    const off = [view.onScroll(look), view.onZoom(look)];
    return () => off.forEach((f) => f());
  }, [top, height]);
  return place && <Button size="s" icon={place === 'above' ? ArrowUp : ArrowDown} className={cx(css.back, css[place])} onClick={() => showMain(layout)}>Main track</Button>;
}

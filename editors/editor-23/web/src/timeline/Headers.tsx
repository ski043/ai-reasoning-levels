// Names and switches (mute, hide, lock) beside each track, scrolling with the canvas.
import type { ComponentType, PointerEvent, RefObject } from 'react';
import { Captions, Eye, EyeOff, Film, Layers, Lock, LockOpen, Music, Shapes, Type, Volume2, VolumeX } from 'lucide-react';
import { useEditor } from '../state/store.ts';
import { setTrackFlag } from '../state/ops.ts';
import type { TrackFlags } from '../../../shared/types.ts';
import { RULER_H } from './geometry.ts';
import { HEIGHT_LIMITS, resetRowHeight, setRowHeight, useHeights } from './heights.ts';
import type { SizedRow } from './heights.ts';
import type { Lane, RowType } from './layout.ts';
import { trackMenu } from './menus.ts';
import { openMenu, useTimelineUI } from './uiStore.ts';

const KINDS: Partial<Record<RowType, { icon: ComponentType<{ size?: number }>; name: (lane: number) => string; mute: boolean; hide: boolean }>> = {
  titles: { icon: Type, name: () => 'Titles', mute: false, hide: true },
  shapes: { icon: Shapes, name: () => 'Shapes', mute: false, hide: true },
  captions: { icon: Captions, name: () => 'Captions', mute: false, hide: true },
  overlay: { icon: Layers, name: (l) => `Overlay ${l}`, mute: true, hide: true },
  main: { icon: Film, name: () => 'Main', mute: true, hide: true },
  audio: { icon: Music, name: (l) => `Audio ${l + 1}`, mute: true, hide: false },
};

function Switch({ on, label, icon: Icon, onClick }: { on: boolean; label: string; icon: ComponentType<{ size?: number }>; onClick: () => void }) {
  return (
    <button type="button" className={`tl-switch ${on ? 'on' : ''}`} data-tip={label} data-side="top" aria-label={label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon size={13} />
    </button>
  );
}

/** the bottom edge of a track header: drag it to make this kind of track taller or lower */
function Resize({ lane, name }: { lane: Lane; name: string }) {
  const type = lane.type as SizedRow;
  const custom = useHeights((s) => s.custom[type]);
  const [min, max] = HEIGHT_LIMITS[type];
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const start = e.clientY, height = lane.row, per = lane.subs;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: globalThis.PointerEvent) => setRowHeight(type, height + (ev.clientY - start) / per);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };
  return (
    <div
      className="tl-resize"
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Height of ${name}`}
      aria-valuenow={lane.row}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      data-tip={custom ? 'Drag to resize, double click to reset' : 'Drag to resize'}
      data-side="top"
      onPointerDown={down}
      onDoubleClick={() => resetRowHeight(type)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        setRowHeight(type, lane.row + (e.key === 'ArrowDown' ? 6 : -6));
      }}
    />
  );
}

function Header({ lane, offsetY, flags, scroller }: { lane: Lane; offsetY: number; flags: TrackFlags; scroller: RefObject<HTMLDivElement | null> }) {
  const kind = KINDS[lane.type];
  if (!kind) return null;
  const name = kind.name(lane.lane);
  const toggle = (flag: keyof TrackFlags, label: string) => () => useEditor.getState().apply(label, (d) => setTrackFlag(d, lane.key, flag, !flags[flag]));
  // the headers never scroll by themselves: a control reached with the keyboard brings the
  // whole timeline to its track
  const reveal = () => {
    const box = scroller.current;
    if (!box) return;
    const top = offsetY + lane.y;
    if (top < RULER_H) box.scrollTop -= RULER_H - top;
    else if (top + lane.h > box.clientHeight) box.scrollTop += Math.min(top - RULER_H, top + lane.h - box.clientHeight);
  };
  return (
    <div
      className={`tl-header ${lane.type === 'main' ? 'main' : ''} ${flags.locked ? 'locked' : ''}`}
      style={{ top: offsetY + lane.y, height: lane.h }}
      onFocus={reveal}
      onContextMenu={(e) => {
        e.preventDefault();
        openMenu(e.clientX, e.clientY, trackMenu(lane.key, name, kind));
      }}
    >
      <kind.icon size={13} />
      <span className="tl-name">{name}</span>
      <span className="tl-switches">
        {kind.mute && <Switch on={!!flags.muted} label={flags.muted ? `Unmute ${name}` : `Mute ${name}`} icon={flags.muted ? VolumeX : Volume2} onClick={toggle('muted', 'Mute track')} />}
        {kind.hide && <Switch on={!!flags.hidden} label={flags.hidden ? `Show ${name}` : `Hide ${name}`} icon={flags.hidden ? EyeOff : Eye} onClick={toggle('hidden', 'Hide track')} />}
        <Switch on={!!flags.locked} label={flags.locked ? `Unlock ${name}` : `Lock ${name}`} icon={flags.locked ? Lock : LockOpen} onClick={toggle('locked', 'Lock track')} />
      </span>
      {(lane.type === 'main' || lane.type === 'overlay' || lane.type === 'audio') && <Resize lane={lane} name={name} />}
    </div>
  );
}

export function Headers({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const lanes = useTimelineUI((s) => s.lanes);
  const offsetY = useTimelineUI((s) => s.offsetY);
  const tracks = useEditor((s) => s.project?.tracks);
  return (
    <div className="tl-headers" onWheel={(e) => scroller.current?.scrollBy({ top: e.deltaY, left: e.deltaX })}>
      {lanes.map((lane) => <Header key={lane.key} lane={lane} offsetY={offsetY} flags={tracks?.[lane.key] ?? {}} scroller={scroller} />)}
      <div className="tl-corner" style={{ height: RULER_H }}>Tracks</div>
    </div>
  );
}

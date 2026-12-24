import { Eye, EyeOff, Headphones, Lock, LockOpen, Volume2, VolumeX, type LucideIcon } from 'lucide-react';
import { memo } from 'react';
import type { TrackMeta } from '@shared/types';
import { setTrack } from '../edit/ops';
import { begin, cancel, commit, end, getProject, update } from '../state/store';
import { clamp, cx, IconButton, Slider } from '../ui';
import { openDialog } from './dialogs';
import { gainBubble, gainToHeight, heightToGain, tidyGain } from './gain';
import { MAX_ROW, MIN_ROW, rowName, type Layout, type RowBox } from './layout';
import { runSession } from './session';
import css from './Headers.module.css';

type Flag = 'hidden' | 'muted' | 'solo' | 'locked';
const FLAGS: Record<Flag, { on: LucideIcon; off: LucideIcon; do: string; undo: string }> = {
  hidden: { on: EyeOff, off: Eye, do: 'Hide', undo: 'Show' },
  muted: { on: VolumeX, off: Volume2, do: 'Mute', undo: 'Unmute' },
  solo: { on: Headphones, off: Headphones, do: 'Hear only', undo: 'Stop hearing only' },
  locked: { on: Lock, off: LockOpen, do: 'Lock', undo: 'Unlock' },
};
const FOR_LANE: Record<RowBox['lane'], Flag[]> = { v: ['hidden', 'muted', 'locked'], main: ['hidden', 'muted', 'solo', 'locked'], a: ['muted', 'solo', 'locked'] };

/** From this height on the buttons have a line of their own, below the name. */
const TWO_LINES = 44;

export function Headers({ layout }: { layout: Layout }) {
  return layout.rows.map((r) => <Header key={r.key} id={r.key} lane={r.lane} number={r.number} top={r.top} height={r.height} silent={r.silent} meta={r.meta} />);
}

const Header = memo(function Header({ id, lane, number, top, height, silent, meta }: { id: string; lane: RowBox['lane']; number: number; top: number; height: number; silent: boolean; meta: TrackMeta }) {
  const name = rowName({ lane, number, meta }), tall = height >= TWO_LINES;
  return (
    <div role="group" aria-label={`Track ${name}`} data-head={id} className={cx(css.head, css[lane], tall ? css.tall : css.low)} style={{ top, height }}>
      <span className={css.name} title={`${name} (double-click to rename)`} onDoubleClick={() => openDialog({ kind: 'renameTrack', id })}>{name}</span>
      <span className={css.flags}>
        {FOR_LANE[lane].map((f) => (f === 'muted' && silent && !meta.muted ? <span key={f} className={css.none} /> : <Toggle key={f} track={id} name={name} flag={f} on={!!meta[f]} />))}
        {lane === 'a' && tall && <Volume track={id} name={name} value={meta.volume ?? 1} />}
      </span>
      <Edge track={id} side={lane === 'v' ? 'top' : 'bottom'} height={height} name={name} />
    </div>
  );
});

function Toggle({ track, name, flag, on }: { track: string; name: string; flag: Flag; on: boolean }) {
  const f = FLAGS[flag], label = `${on ? f.undo : f.do} ${name}`;
  return (
    <IconButton
      icon={on ? f.on : f.off} iconSize={13} label={label} tooltipSide="right" pressed={on} className={cx(css.flag, on && css.on)}
      onClick={() => commit(`${on ? f.undo : f.do} track`, (p) => setTrack(p, track, { [flag]: !on }))}
    />
  );
}

/** Volume of a whole track. The slider has the same scale as the volume lines on the items. */
function Volume({ track, name, value }: { track: string; name: string; value: number }) {
  return (
    <Slider
      className={css.volume} label={`Volume of ${name}`} value={gainToHeight(value)} min={0} max={1} step={0.005} origin={0} defaultValue={gainToHeight(1)} snaps={[gainToHeight(1)]}
      format={(h) => gainBubble(heightToGain(h))}
      onStart={() => begin('Change track volume')} onEnd={end} onCancel={cancel}
      onChange={(h) => update((p) => { const v = tidyGain(heightToGain(h)); return setTrack(p, track, { volume: v === 1 ? undefined : v }); })}
    />
  );
}

/** The edge that is dragged to make a track higher or lower: away from the main track. */
function Edge({ track, side, height, name }: { track: string; side: 'top' | 'bottom'; height: number; name: string }) {
  const set = (h: number | undefined) => (p: NonNullable<ReturnType<typeof getProject>>) => setTrack(p, track, { height: h === undefined ? undefined : clamp(Math.round(h), MIN_ROW, MAX_ROW) });
  return (
    <div
      role="separator" aria-orientation="horizontal" aria-label={`Height of ${name}`} aria-valuenow={height} aria-valuemin={MIN_ROW} aria-valuemax={MAX_ROW} tabIndex={-1}
      className={cx(css.edge, css[side])}
      title="Drag to change the height, double-click for the normal one"
      onDoubleClick={() => commit('Change track height', set(undefined))}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        runSession(e.nativeEvent, {
          cursor: 'row-resize', scroll: 'none', threshold: 2,
          start: () => begin('Change track height'),
          move: (at) => update(set(height + (side === 'top' ? -1 : 1) * (at.y - e.clientY))),
          end, cancel,
        });
      }}
    />
  );
}

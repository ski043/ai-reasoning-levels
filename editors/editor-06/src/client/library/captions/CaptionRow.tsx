import { ArrowDownToLine, ArrowRight, ArrowUpToLine, Merge, Scissors, Trash2, TriangleAlert } from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { frameToTime, timeToFrame } from '@shared/timing';
import type { Project, Title } from '@shared/types';
import { playhead, seekTo } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { player } from '../../engine/player';
import { commit, getProject, select, useEditor } from '../../state/store';
import { cx, IconButton, openMenu, TimecodeField, type MenuEntry } from '../../ui';
import { readingSpeed, setTimes, TOO_FAST } from './edit';
import { holdCaptions } from './fit';
import { focusCaption, useCaptionState } from './state';
import css from './CaptionRow.module.css';

const captions = () => { const p = getProject(); return p ? ops.captionsOf(p) : []; };
const neighbour = (id: string, by: 1 | -1) => { const list = captions(); return list[list.findIndex((c) => c.id === id) + by] as Title | undefined; };
const remove = (id: string) => commit('Delete caption', (p, ctx) => ops.deleteItems(p, ctx, [id], { ripple: false }));

/** One caption of some, at the place of the first. */
export function joined(p: Project, ctx: ops.Ctx, ids: string[]): ops.Edit {
  const r = ops.mergeCaptions(p, ctx, ids);
  return { ...r, project: holdCaptions(r.project, p) };
}
function divided(p: Project, ctx: ops.Ctx, id: string, at: number): ops.Edit {
  const r = ops.splitCaptionText(p, ctx, id, at);
  return { ...r, project: holdCaptions(r.project, p) };
}
function merge(first: string, second: string): void {
  const at = captions().find((c) => c.id === first)?.text.trim().length ?? 0;
  if (commit('Join captions', (p, ctx) => joined(p, ctx, [first, second]))) focusCaption(first, at + 1);
}

/** One caption: its times, and its words to type in directly. */
export const CaptionRow = memo(function CaptionRow({ caption: c, fps, active, select: onSelect }: { caption: Title; fps: number; active: boolean; select(id: string, e: MouseEvent): void }) {
  const area = useRef<HTMLTextAreaElement>(null), wanted = useCaptionState((s) => (s.focus?.id === c.id ? s.focus : null)), selected = useEditor((s) => s.selection.ids.includes(c.id));
  const speed = readingSpeed(c), hurried = speed > TOO_FAST;
  useLayoutEffect(() => {
    if (!wanted || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(wanted.at, wanted.at);
    useCaptionState.setState({ focus: null });
  }, [wanted]);
  // A caption that loses its words while it is being written goes when people leave it.
  const leave = () => { const now = captions().find((x) => x.id === c.id); if (now && !now.text.trim()) remove(c.id); };
  useEffect(() => () => { if (document.activeElement === area.current) leave(); }, []);

  const write = (text: string) => { commit('Edit caption', (p) => holdCaptions(ops.setProps(p, [c.id], { text }), p), { coalesce: `caption:${c.id}`, within: Infinity }); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget, { selectionStart: from, selectionEnd: to, value } = el, before = neighbour(c.id, -1), after = neighbour(c.id, 1);
    if (e.nativeEvent.isComposing) return;
    const use = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (e.key === 'Escape') use(() => el.blur());
    else if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) use(() => {
      if (value.slice(0, from).trim() && value.slice(to).trim()) commit('Split caption', (p, ctx) => {
        const r = divided(p, ctx, c.id, from);
        if (r.select[0] !== c.id) focusCaption(r.select[0], 0);
        return r;
      });
      else if (after) focusCaption(after.id, after.text.length);
    });
    else if (e.key === 'Backspace' && from === 0 && to === 0 && before) use(() => merge(before.id, c.id));
    else if (e.key === 'Delete' && from === value.length && to === from && after) use(() => merge(c.id, after.id));
    else if (e.key === 'ArrowUp' && from === 0 && to === 0 && before) use(() => focusCaption(before.id, before.text.length));
    else if (e.key === 'ArrowDown' && from === value.length && after) use(() => focusCaption(after.id, 0));
  };
  const time = (label: string, key: 'start' | 'end') => (
    <TimecodeField
      inList
      size="s" quiet={key === 'end'} label={label} fps={fps} frame={timeToFrame(c[key], fps)}
      onCommit={(frame) => commit(`Change ${label.toLowerCase()}`, (p) => setTimes(p, c.id, key === 'start' ? frameToTime(frame, fps) : c.start, key === 'end' ? frameToTime(frame, fps) : c.end))}
    />
  );
  return (
    <div className={cx(css.row, active && css.active, selected && css.selected)} data-caption-id={c.id} onContextMenu={(e) => { if (!(e.target as Element).closest('textarea, input')) openMenu(e, menuFor(c), 'Caption'); }}>
      <div className={css.times} onClick={(e) => { if (!(e.target as Element).closest('button, input')) onSelect(c.id, e); }}><span className={css.from}>{time('Start', 'start')}<ArrowRight size={10} aria-hidden /></span>{time('End', 'end')}</div>
      <textarea
        ref={area} className={css.text} rows={2} value={c.text} aria-label={`Caption at ${Math.round(c.start * 10) / 10} seconds`} spellCheck
        onChange={(e) => write(e.target.value)} onBlur={leave} onKeyDown={onKeyDown}
        onFocus={() => { select([c.id], { linked: false }); if (!player.state.playing) seekTo(c.start); }}
      />
      <div className={css.end}>
        <IconButton icon={Trash2} size="s" label="Delete caption" className={css.remove} tabIndex={-1} onClick={() => remove(c.id)} />
        {hurried && <span className={css.warn} title={`${Math.round(speed)} characters a second are hard to read. Make it longer or shorten the text.`}><TriangleAlert size={12} aria-label="Too fast to read" /></span>}
      </div>
    </div>
  );
});

function menuFor(c: Title): MenuEntry[] {
  const now = playhead(), after = neighbour(c.id, 1), before = neighbour(c.id, -1), inside = now > c.start && now < c.end;
  const times = (label: string, start: number, end: number) => () => { commit(label, (p) => setTimes(p, c.id, start, end)); };
  return [
    { label: 'Start at playhead', icon: ArrowUpToLine, disabled: now >= c.end, onSelect: times('Change start', now, c.end) },
    { label: 'End at playhead', icon: ArrowDownToLine, disabled: now <= c.start, onSelect: times('Change end', c.start, now) },
    { label: 'Split at playhead', icon: Scissors, disabled: !inside, onSelect: () => splitAt(c, now) },
    'separator',
    { label: 'Join with previous', icon: Merge, disabled: !before, onSelect: () => { if (before) merge(before.id, c.id); } },
    { label: 'Join with next', icon: Merge, disabled: !after, onSelect: () => { if (after) merge(c.id, after.id); } },
    'separator',
    { label: 'Delete caption', icon: Trash2, danger: true, onSelect: () => { remove(c.id); } },
  ];
}

/** Divides the words like the time, at the nearest gap between two words. */
function splitAt(c: Title, time: number): void {
  const want = ((time - c.start) / (c.end - c.start)) * c.text.length, gaps = [...c.text.matchAll(/\s+/g)].map((m) => m.index);
  const at = gaps.sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
  if (at === undefined) return;
  commit('Split caption', (p, ctx) => {
    const r = divided(p, ctx, c.id, at);
    return { ...r, project: setTimes(r.project, c.id, c.start, time) };
  });
}

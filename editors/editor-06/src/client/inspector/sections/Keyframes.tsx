// All keyframes of one item on a small timeline of their own: one lane per property, with the way between them.
import { Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { frameToTime, timeToFrame } from '@shared/timing';
import type { AnimProp, Ease, Keyframe, Project } from '@shared/types';
import { playhead } from '../../edit/actions';
import { addKeyframe, clearKeyframes, findItem, removeKeyframe, updateKeyframe, type Placed } from '../../edit/ops';
import { player } from '../../engine/player';
import { begin, cancel, commit, end, selectKeyframe, update, useEditor } from '../../state/store';
import { Button, clamp, cx, IconButton, Menu, NumberField, Row, Section, startDrag, TimecodeField } from '../../ui';
import { keyframesOf } from '../model/animated';
import { EASES, easePath } from '../model/eases';
import { propertiesOf, shownValue, type PropertyInfo } from '../model/properties';
import { gesture, useScope } from '../model/shared';
import { Note } from '../parts/rows';
import css from './Keyframes.module.css';

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

export function KeyframesPart() {
  const { ids } = useScope(), project = useEditor((s) => s.project), chosen = useEditor((s) => s.selection.keyframe);
  const x = project && ids.length === 1 ? findItem(project, ids[0]) : undefined;
  if (!project || !x) return null;
  const all = propertiesOf(x, project), used = all.filter((i) => keyframesOf(x.item, i.prop).length > 0), free = all.filter((i) => !used.includes(i));
  const picked = chosen?.itemId === x.id ? used.find((i) => i.prop === chosen.prop) : undefined;
  const key = picked && keyframesOf(x.item, picked.prop).find((k) => near(k.t, chosen!.t));
  const add = (i: PropertyInfo) => { commit(`Add keyframe: ${i.label.toLowerCase()}`, (p) => addKeyframe(p, [x.id], i.prop, playhead())); };
  return (
    <Section
      id="inspector.keyframes" title="Keyframes"
      action={free.length > 0 && <Menu align="end" trigger={<Button size="s" variant="quiet" icon={Plus}>Animate</Button>} items={free.map((i) => ({ label: i.label, onSelect: () => add(i) }))} />}
    >
      {used.length === 0 && <Note>A keyframe holds a value at one moment. Set two of them with different values, and it changes on the way from one to the next. Use the diamonds beside the sliders, or the Animate button.</Note>}
      {used.length > 0 && <Lanes x={x} project={project} used={used} />}
      {picked && key && <Details x={x} project={project} info={picked} at={key} />}
    </Section>
  );
}

/** Calls `show` with the playhead as a part of the item's length, without drawing the component again. */
function usePlayheadShare(x: Placed, fps: number, line: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const show = () => {
      const share = (frameToTime(player.state.frame, fps) - x.start) / (x.end - x.start), el = line.current;
      if (!el) return;
      el.style.left = `${clamp(share, 0, 1) * 100}%`;
      el.dataset.outside = String(share < 0 || share > 1);
    };
    show();
    return player.subscribe(show);
  }, [x.start, x.end, fps, line]);
}

function Lanes({ x, project, used }: { x: Placed; project: Project; used: PropertyInfo[] }) {
  const line = useRef<HTMLSpanElement>(null), length = x.end - x.start;
  usePlayheadShare(x, project.fps, line);
  const scrub = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const box = e.currentTarget.getBoundingClientRect(), first = timeToFrame(x.start, project.fps), last = timeToFrame(x.end, project.fps) - 1;
    const go = (at: number, more: boolean) => player.seek(clamp(Math.round(first + ((at - box.left) / box.width) * (last + 1 - first)), first, last), { scrub: more });
    player.pause();
    go(e.clientX, true);
    startDrag(e, { cursor: 'ew-resize', onMove: (ev) => go(ev.clientX, true), onEnd: (ev) => { if (ev) go(ev.clientX, false); } });
  };
  return (
    <div className={css.lanes} role="group" aria-label="Animated properties">
      <div className={css.ruler} onPointerDown={scrub} title="Drag to move the playhead">
        {[0, 0.25, 0.5, 0.75, 1].map((s) => <i key={s} style={{ left: `${s * 100}%` }} />)}
      </div>
      {used.map((i) => <Lane key={i.prop} x={x} project={project} info={i} length={length} />)}
      <div className={css.playheadBox} aria-hidden><span ref={line} className={css.playhead} /></div>
    </div>
  );
}

function Lane({ x, project, info, length }: { x: Placed; project: Project; info: PropertyInfo; length: number }) {
  const list = keyframesOf(x.item, info.prop), { fps } = project, box = useRef<HTMLDivElement>(null);
  const chosen = useEditor((s) => (s.selection.keyframe?.itemId === x.id && s.selection.keyframe.prop === info.prop ? s.selection.keyframe.t : null));
  const share = (t: number) => clamp(t / length, 0, 1) * 100;
  const timeAt = (e: { clientX: number }) => { const r = box.current!.getBoundingClientRect(); return frameToTime(Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * length * fps), fps); };

  const drag = (k: Keyframe) => (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectKeyframe(x.id, info.prop, k.t);
    const width = box.current!.getBoundingClientRect().width, now = playhead() - x.start, others = list.filter((o) => o !== k).map((o) => o.t);
    let open = false;
    startDrag(e, {
      cursor: 'ew-resize', threshold: 3,
      onMove(ev, dx) {
        if (!open) { begin('Move keyframe'); open = true; }
        let t = clamp(k.t + (dx / width) * length, 0, length);
        // Sticks to the playhead; Shift switches that off.
        if (!ev.shiftKey && Math.abs(t - now) * (width / length) < 5) t = now;
        t = frameToTime(Math.round(clamp(t, 0, length) * fps), fps);
        // Two keyframes cannot stand on one frame.
        if (others.some((o) => near(o, t))) return;
        update((p) => updateKeyframe(p, x.id, info.prop, k.t, { t }));
        selectKeyframe(x.id, info.prop, t);
      },
      onEnd(_, moved) {
        if (open) end();
        if (!moved) { player.pause(); player.seek(timeToFrame(x.start + k.t, fps)); }
      },
      onCancel() { if (open) cancel(); },
    });
  };
  const keys = (k: Keyframe) => (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (step) {
      const t = frameToTime(clamp(Math.round(k.t * fps) + step * (e.shiftKey ? 10 : 1), 0, Math.round(length * fps)), fps);
      if (!list.some((o) => o !== k && near(o.t, t)) && commit('Move keyframe', (p) => updateKeyframe(p, x.id, info.prop, k.t, { t }), { coalesce: `keyframe:${x.id}:${info.prop}` })) {
        selectKeyframe(x.id, info.prop, t);
        const el = e.currentTarget as HTMLElement, at = list.indexOf(k);
        requestAnimationFrame(() => box.current?.querySelectorAll<HTMLElement>('button')[Math.max(0, at)]?.focus() ?? el.focus());
      }
    } else if (e.key === 'Delete' || e.key === 'Backspace') commit('Delete keyframe', (p) => removeKeyframe(p, x.id, info.prop, k.t));
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  /** Chooses the way under the pointer by the keyframe it starts from. */
  const pickSegment = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const t = timeAt(e), from = [...list].reverse().find((k) => k.t <= t) ?? list[0];
    selectKeyframe(x.id, info.prop, from.t);
  };
  return (
    <div className={css.lane}>
      <span className={css.label} title={info.label}>{info.label}</span>
      <div ref={box} className={css.track} onPointerDown={pickSegment} onDoubleClick={(e) => { const t = timeAt(e); commit(`Add keyframe: ${info.label.toLowerCase()}`, (p) => addKeyframe(p, [x.id], info.prop, x.start + t)); selectKeyframe(x.id, info.prop, t); }}>
        <Curve list={list} length={length} chosen={chosen} />
        {list.map((k, i) => (
          <button
            key={i} type="button" className={cx(css.key, chosen !== null && near(chosen, k.t) && css.chosen)} style={{ left: `${share(k.t)}%` }}
            aria-label={`${info.label} ${shownValue(info, k.v)} at ${k.t.toFixed(2)} seconds`} aria-pressed={chosen !== null && near(chosen, k.t)} title={shownValue(info, k.v)}
            onPointerDown={drag(k)} onKeyDown={keys(k)} onDoubleClick={(e) => e.stopPropagation()} onFocus={() => { if (chosen === null || !near(chosen, k.t)) selectKeyframe(x.id, info.prop, k.t); }}
          ><i /></button>
        ))}
      </div>
      <IconButton icon={X} size="s" iconSize={12} label={`Remove all keyframes of ${info.label.toLowerCase()}`} onClick={() => { commit(`Remove keyframes: ${info.label.toLowerCase()}`, (p) => clearKeyframes(p, [x.id], info.prop, playhead())); }} />
    </div>
  );
}

/** The value over the item's length; the chosen way stands out. */
function Curve({ list, length, chosen }: { list: Keyframe[]; length: number; chosen: number | null }) {
  const low = Math.min(...list.map((k) => k.v)), high = Math.max(...list.map((k) => k.v)), flat = high - low < 1e-9;
  const X = (t: number) => (clamp(t / length, 0, 1) * 100), Y = (v: number) => (flat ? 50 : 82 - ((v - low) / (high - low)) * 64);
  const first = list[0], last = list[list.length - 1];
  return (
    <svg className={css.curve} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <path d={`M0 ${Y(first.v)}H${X(first.t)}`} />
      {list.slice(1).map((k, i) => {
        const a = list[i], up = k.v >= a.v, x = X(a.t), w = X(k.t) - x, top = Math.min(Y(a.v), Y(k.v)), h = Math.abs(Y(a.v) - Y(k.v));
        // The curve goes from low to high; on the way down it is turned over.
        return <g key={i} transform={up ? undefined : `translate(0 ${2 * top + h}) scale(1 -1)`} className={chosen !== null && near(chosen, a.t) ? css.way : undefined}><path d={easePath(a.ease, x, top, w, h)} /></g>;
      })}
      <path d={`M${X(last.t)} ${Y(last.v)}H100`} />
    </svg>
  );
}

function Details({ x, project, info, at: k }: { x: Placed; project: Project; info: PropertyInfo; at: Keyframe }) {
  const list = keyframesOf(x.item, info.prop), isLast = near(list[list.length - 1].t, k.t), { fps } = project;
  const change = (label: string, prop: AnimProp, patch: Partial<Keyframe>) => {
    if (commit(label, (p) => updateKeyframe(p, x.id, prop, k.t, patch)) && patch.t !== undefined) selectKeyframe(x.id, prop, patch.t);
  };
  return (
    <div className={css.details}>
      <Row label={info.label}>
        <NumberField
          label={`${info.label} at this keyframe`} width={76} unit={info.unit} value={k.v - info.zero} scale={info.scale} min={info.min - info.zero} max={info.max - info.zero} step={info.step} precision={info.precision}
          {...gesture<number>('Change keyframe', (p, v) => updateKeyframe(p, x.id, info.prop, k.t, { v: v + info.zero }))}
        />
        <span className={css.fill} />
        <IconButton icon={Trash2} size="s" variant="danger" label="Delete this keyframe" onClick={() => { commit('Delete keyframe', (p) => removeKeyframe(p, x.id, info.prop, k.t)); }} />
      </Row>
      <Row label="Time">
        <TimecodeField label="Time of this keyframe" size="s" frame={Math.round(k.t * fps)} fps={fps} max={timeToFrame(x.end, fps) - timeToFrame(x.start, fps)} onCommit={(f) => change('Move keyframe', info.prop, { t: frameToTime(f, fps) })} />
      </Row>
      <div className={css.next}>
        {!isLast && (
          <div className={css.eases} role="radiogroup" aria-label="Way to the next keyframe">
            {EASES.map((e) => <EaseButton key={e.id} id={e.id} name={e.name} on={(k.ease ?? 'linear') === e.id} pick={() => change('Change easing', info.prop, { ease: e.id })} />)}
          </div>
        )}
        {isLast && list.length > 1 && <Note>This is the last keyframe. The value stays from here on.</Note>}
        {list.length === 1 && <Note>One keyframe alone holds the value all the time. Move the playhead and change the value to add another.</Note>}
      </div>
    </div>
  );
}

function EaseButton({ id, name, on, pick }: { id: Ease; name: string; on: boolean; pick(): void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={cx(css.ease, on && css.on)} onMouseDown={(e) => e.preventDefault()} onClick={pick}>
      <svg viewBox="0 0 40 30" aria-hidden><path d={easePath(id, 4, 7, 32, 17)} /></svg>
      <span>{name}</span>
    </button>
  );
}

import { useContext, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AnimationRef, Animations, AnimationUnit, Clip, EaseId } from '../../../shared/model/types.ts';
import { ENTRANCES, LOOPS, motionAt } from '../../../shared/render/animate.ts';
import { animated } from '../../../shared/timeline/ease.ts';
import { effectDef } from '../../../shared/render/shaders/effects.ts';
import { clearKeys, easeKeys } from '../state/keys.ts';
import { entryOf } from '../edit/model.ts';
import { doc } from '../state/editor.ts';
import { player, seek } from '../engine/index.ts';
import { mediaUrl } from '../lib/api.ts';
import { cx } from '../lib/util.ts';
import { IconButton, Param, Row, Section, Segmented } from '../ui/kit.tsx';
import { Selected, useEntries, useFirst, usePatch } from './parts.tsx';

/** Ready-made movements, and an overview of the keyframes. */

type Slot = 'in' | 'out' | 'loop';

const EASY: readonly { id: EaseId; label: string }[] = [
  { id: 'inOut', label: 'Smooth' }, { id: 'linear', label: 'Even' }, { id: 'in', label: 'Speeds up' }, { id: 'out', label: 'Slows down' },
  { id: 'back', label: 'Overshoots' }, { id: 'bounce', label: 'Bounces' }, { id: 'expo', label: 'Very fast' }, { id: 'hold', label: 'Jumps' },
];

export function MotionTab({ text }: { text: boolean }) {
  const [slot, setSlot] = useState<Slot>('in');
  const entries = useEntries();
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const ref = c.anim?.[slot];
  const presets = slot === 'loop' ? LOOPS : ENTRANCES;
  const list = Object.entries(presets).filter(([, p]) => (text ? p.text !== 'never' : p.text !== 'only'));
  const thumb = 'mediaId' in c ? mediaUrl(c.mediaId, 'thumb') : null;
  const length = Math.min(...entries.map((e) => e.end - e.start));
  const set = (label: string, change: (a: AnimationRef | undefined) => AnimationRef | undefined) => patch(label, `anim:${slot}`, (x) => {
    const anim: Animations = { ...x.anim, [slot]: change(x.anim?.[slot]) };
    if (!anim[slot]) delete anim[slot];
    return { ...x, anim: Object.keys(anim).length ? anim : undefined };
  });
  const choose = (type: string | null) => {
    set(type ? 'Add movement' : 'Remove movement', (a) => (type ? (slot === 'loop' ? { type, duration: 1, amount: a?.amount ?? 1, ...(a?.by ? { by: a.by } : {}) } : { type, duration: a?.duration ?? (type === 'type' ? 1.4 : 0.6), ...(a?.by ? { by: a.by } : {}) }) : undefined));
    if (!type || entries.length !== 1) return;
    // Show what was chosen right away.
    const e = entryOf(doc(), entries[0].id);
    if (!e || player.state.get().playing) return;
    seek(slot === 'out' ? Math.max(e.start, e.end - 1.1) : e.start + 1e-4);
    void player.play();
    const stop = slot === 'out' ? e.end : e.start + Math.min(e.end - e.start, slot === 'loop' ? 2.6 : 1.3);
    const off = player.playhead.listen((t) => { if (t >= stop - 0.02 || !player.state.get().playing) { off(); if (player.state.get().playing) player.pause(); } });
  };
  return (
    <>
      <div className="slots"><Segmented label="When" value={slot} options={[{ id: 'in', label: `In${c.anim?.in ? ' •' : ''}` }, { id: 'out', label: `Out${c.anim?.out ? ' •' : ''}` }, { id: 'loop', label: `All the time${c.anim?.loop ? ' •' : ''}` }]} onChange={setSlot} /></div>
      <div className="motions">
        {ref && (
          <div className="now">
            {slot !== 'loop' && <Param label="Length" value={ref.duration} base={0.6} min={0.05} max={Math.max(0.2, Math.min(6, length))} step={0.05} digits={2} unit="s" onChange={(duration) => set('Change movement', (a) => a && { ...a, duration })} />}
            {slot === 'loop' && <Param label="Strength" value={ref.amount ?? 1} base={1} min={0.05} max={3} scale={100} unit="%" onChange={(amount) => set('Change movement', (a) => a && { ...a, amount })} />}
            {text && <Row label="Moves by"><Segmented label="Moves by" value={ref.by ?? (['type', 'spread', 'wave'].includes(ref.type) ? 'char' : 'block')} options={([['block', 'All'], ['line', 'Line'], ['word', 'Word'], ['char', 'Letter']] as [AnimationUnit, string][]).map(([id, label]) => ({ id, label }))} onChange={(by) => set('Change movement', (a) => a && { ...a, by })} /></Row>}
          </div>
        )}
        <div className="motiongrid">
          <button type="button" className={cx('motion', !ref && 'on')} aria-pressed={!ref} onClick={() => choose(null)}><span className="field2"><X size={16} /></span><em>None</em></button>
          {list.map(([id, p]) => <MotionCard key={`${slot}:${id}`} slot={slot} type={id} label={p.label} on={ref?.type === id} text={text} thumb={thumb} onUse={() => choose(id)} />)}
        </div>
      </div>
      <KeyList />
    </>
  );
}

function MotionCard({ slot, type, label, on, text, thumb, onUse }: { slot: Slot; type: string; label: string; on: boolean; text: boolean; thumb: string | null; onUse: () => void }) {
  const box = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(false);
  const letters = text ? ['A', 'b', 'c'] : ['x'];
  useEffect(() => {
    const parts = [...box.current!.children] as HTMLElement[];
    const show = (t: number) => {
      const slow = slot === 'loop' && LOOPS[type]?.slow;
      const length = slot === 'loop' ? (slow ? 2 : 3) : 1.15;
      const anim: Animations = { [slot]: { type, duration: 0.8, amount: slot === 'loop' ? 1.6 : undefined } };
      parts.forEach((el, index) => {
        const m = motionAt({ anim, local: t % length, length, index, count: parts.length });
        el.style.transform = m ? `translate(${m.dx * 90}px, ${(m.dy + m.slideY * 0.4) * 60}px) rotate(${m.rotation}deg) scale(${m.scaleX}, ${m.scaleY})${m.spread ? ` translateX(${(index - 1) * m.spread * 14}px)` : ''}` : '';
        el.style.opacity = m ? String(m.opacity) : '1';
        el.style.filter = m?.blur ? `blur(${m.blur * 90}px)` : '';
        el.style.clipPath = m && (m.cutL || m.cutT || m.cutR || m.cutB) ? `inset(${m.cutT * 100}% ${m.cutR * 100}% ${m.cutB * 100}% ${m.cutL * 100}%)` : '';
      });
    };
    if (!over) { show(slot === 'loop' ? 0 : slot === 'in' ? 1.1 : 0); return; }
    const start = performance.now();
    let request = 0;
    const step = () => { show((performance.now() - start) / 1000); request = requestAnimationFrame(step); };
    step();
    return () => cancelAnimationFrame(request);
  }, [over, slot, type]);
  return (
    <button type="button" className={cx('motion', on && 'on')} aria-pressed={on} onClick={onUse} onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)} onFocus={() => setOver(true)} onBlur={() => setOver(false)}>
      <span className="field2" ref={box}>{letters.map((l) => (text ? <b key={l}>{l}</b> : <i key={l} style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} />))}</span>
      <em>{label}</em>
    </button>
  );
}

// ---- keyframes ----------------------------------------------------------------------------------------------

const NAMES: Record<string, string> = { x: 'Sideways', y: 'Up, down', scale: 'Size', rotation: 'Angle', opacity: 'Opacity', volume: 'Volume', 'look:amount': 'Look', 'mask:x': 'Mask sideways', 'mask:y': 'Mask up, down', 'mask:w': 'Mask width', 'mask:h': 'Mask height', 'mask:rotation': 'Mask angle', 'mask:feather': 'Mask edge', 'zoom:by': 'Closer', 'zoom:x': 'Sideways', 'zoom:y': 'Up, down' };

function nameOf(prop: string, item: Clip): string {
  if (NAMES[prop]) return NAMES[prop];
  const [head, key, param] = prop.split(':');
  if (head === 'color') return key[0].toUpperCase() + key.slice(1);
  if (head === 'fx') {
    const def = effectDef(item.effects?.find((f) => f.id === key)?.type ?? '');
    return def ? `${def.label}: ${def.params.find((p) => p.key === param)?.label ?? param}` : 'Effect';
  }
  return prop;
}

/** All values with keyframes, drawn over the length of the item. */
export function KeyList() {
  const { lists } = useContext(Selected);
  const entries = useEntries();
  const e = entries[0];
  const item = e.item as Clip;
  const props = Object.keys(item.keys ?? {}).filter((p) => item.keys![p].length > 0);
  if (entries.length > 1) return null;
  const length = Math.max(0.01, e.end - e.start);
  return (
    <Section title="Keyframes" id="keys" extra={props.length > 0 && <IconButton small label="Remove all keyframes" onClick={() => clearKeys(props, lists)}><X size={13} /></IconButton>}>
      {props.length === 0 && <p className="hint">Press the diamond next to a value to fix it at the playhead. Move on, change the value, and it travels from one to the other.</p>}
      {props.map((prop) => {
        const frames = item.keys![prop];
        const values = frames.map((k) => k.v);
        const lo = Math.min(...values);
        const hi = Math.max(...values);
        const y = (v: number) => (hi - lo < 1e-9 ? 50 : 86 - ((v - lo) / (hi - lo)) * 72);
        return (
          <div key={prop} className="keyrow">
            <div className="line"><span className="grow cutoff">{nameOf(prop, item)}</span>
              <select className="field slim" aria-label={`Movement of ${nameOf(prop, item)}`} value={frames[0].e ?? 'linear'} onChange={(x) => easeKeys(e.id, [prop], x.target.value as EaseId)}>{EASY.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              <IconButton small label={`Remove keyframes of ${nameOf(prop, item)}`} onClick={() => clearKeys([prop], lists)}><X size={12} /></IconButton>
            </div>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" onPointerDown={(x) => { const r = x.currentTarget.getBoundingClientRect(); seek(e.start + ((x.clientX - r.left) / r.width) * length); }}>
              <path d={Array.from({ length: 101 }, (_, i) => `${i ? 'L' : 'M'}${i} ${y(animated(item.keys, prop, (i / 100) * length, 0))}`).join('')} />
              {frames.map((k) => <path key={k.t} className="point" d={`M${(k.t / length) * 100} ${y(k.v)}h.01`} />)}
            </svg>
          </div>
        );
      })}
    </Section>
  );
}

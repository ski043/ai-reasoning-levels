import { useRef } from 'react';
import { Snowflake } from 'lucide-react';
import type { Clip, SpeedPoint } from '../../../shared/model/types.ts';
import { clipLength, hasRamp } from '../../../shared/timeline/clip.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import * as ops from '../edit/ops.ts';
import { trackPointer } from '../lib/pointer.ts';
import { clamp, round } from '../lib/util.ts';
import { freeze, setSpeed } from '../state/actions.ts';
import { heardIn, mediaOf, mode } from '../state/editor.ts';
import { live } from '../state/live.ts';
import { Button, NumberField, Param, Row, Section } from '../ui/kit.tsx';
import { Toggle, useEntries, useFirst, usePatch } from './parts.tsx';

/** Constant speed, speed ramps, reverse and length. */

const PRESETS: readonly { label: string; ramp: readonly (readonly [number, number])[] }[] = [
  { label: 'Speed up', ramp: [[0, 0.6], [0.4, 0.6], [0.62, 3], [1, 3]] },
  { label: 'Slow down', ramp: [[0, 3], [0.38, 3], [0.6, 0.6], [1, 0.6]] },
  { label: 'Hero', ramp: [[0, 3], [0.3, 3], [0.42, 0.4], [0.62, 0.4], [0.74, 3], [1, 3]] },
  { label: 'Bullet', ramp: [[0, 5], [0.42, 5], [0.48, 0.25], [0.58, 0.25], [0.64, 5], [1, 5]] },
  { label: 'Montage', ramp: [[0, 0.6], [0.18, 3], [0.38, 0.6], [0.58, 3], [0.78, 0.6], [1, 3]] },
  { label: 'Jump in', ramp: [[0, 6], [0.3, 6], [0.5, 1], [1, 1]] },
];

export function SpeedTab() {
  const entries = useEntries();
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const ids = entries.map((e) => e.id);
  const speed = c.speed ?? 1;
  const ramped = hasRamp(c);
  const mixed = entries.some((e) => ((e.item as Clip).speed ?? 1) !== speed);
  const video = mediaOf(c.mediaId)?.type === 'video';
  const length = clipLength(c);
  const change = (label: string, key: string, part: (x: Clip) => { speed?: number; ramp?: SpeedPoint[] }) =>
    live(label, `${key}:${ids.join()}`, (p) => entries.reduce((q, e) => ops.setSpeed(q, e.id, part(e.item as Clip), mode()), p));
  const setRamp = (ramp: SpeedPoint[] | undefined) => change('Change speed ramp', 'ramp', () => ({ ramp }));
  return (
    <>
      <Section title="Speed" id="speed" onReset={speed !== 1 || ramped ? () => change('Normal speed', 'speed', () => ({ speed: 1, ramp: undefined })) : undefined}>
        <Param label={ramped ? 'All of it' : 'Speed'} value={speed} base={1} min={0.1} max={16} log scale={100} unit="%" mixed={mixed} onChange={(v) => change('Change speed', 'speed', () => ({ speed: v }))} />
        <div className="chips tight">{[0.25, 0.5, 1, 1.5, 2, 4, 8].map((v) => <button key={v} type="button" className="chip" aria-pressed={!mixed && !ramped && Math.abs(speed - v) < 1e-3} onClick={() => setSpeed(v)}>{v}×</button>)}</div>
        <Row label="Length" tip="Type how long it should be. The speed follows.">
          <NumberField label="Length in seconds" value={length} min={0.05} max={36000} step={0.1} digits={2} unit="s" width={84} onChange={(v) => change('Change length', 'length', (x) => ({ speed: clamp(((x.speed ?? 1) * clipLength(x)) / v, 0.05, 20) }))} />
        </Row>
        <Toggle label="Backwards" value={!!c.reverse} onChange={(on) => patch('Reverse', 'reverse', (x) => ({ ...x, reverse: on || undefined }))} />
        {heardIn(c)?.hasAudio && <Toggle label="Keep the pitch" tip="Voices sound normal at any speed" value={c.keepPitch ?? true} onChange={(on) => patch('Change pitch', 'keepPitch', (x) => ({ ...x, keepPitch: on ? undefined : false }))} />}
        {video && <Button small wide onClick={() => void freeze()}><Snowflake size={14} />Freeze the picture at the playhead</Button>}
      </Section>
      <Section title="Speed ramp" id="ramp" onReset={ramped ? () => setRamp(undefined) : undefined}>
        <p className="hint">{ramped ? `Lasts ${formatDuration(length)} now. Drag the points, click to add one, double-click to remove one.` : 'The speed changes within the clip. Choose a start and shape it.'}</p>
        <div className="chips tight">{PRESETS.map((x) => <button key={x.label} type="button" className="chip" onClick={() => setRamp(x.ramp.map(([p, v]) => ({ p, v })))}>{x.label}</button>)}</div>
        {ramped && entries.length === 1 && <RampField points={c.ramp!} onChange={setRamp} />}
      </Section>
    </>
  );
}

const LOW = Math.log2(1 / 10);
const HIGH = Math.log2(10);
const up = (v: number): number => (Math.log2(v) - LOW) / (HIGH - LOW);

function RampField({ points, onChange }: { points: SpeedPoint[]; onChange: (points: SpeedPoint[]) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const sorted = [...points].sort((a, b) => a.p - b.p);
  const near = (e: { clientX: number; clientY: number }, r: DOMRect) => sorted.findIndex((q) => Math.hypot(q.p * r.width - (e.clientX - r.left), (1 - up(q.v)) * r.height - (e.clientY - r.top)) < 12);
  const down = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    let list = sorted;
    let i = near(e, r);
    if (i < 0) {
      const made = { p: round(clamp((e.clientX - r.left) / r.width, 0, 1), 4), v: round(2 ** (LOW + (1 - clamp((e.clientY - r.top) / r.height, 0, 1)) * (HIGH - LOW)), 3) };
      list = [...sorted, made].sort((a, b) => a.p - b.p);
      i = list.indexOf(made);
      onChange(list);
    }
    const from = list[i];
    trackPointer(e, {
      threshold: 1,
      move: (m) => {
        const lo = i === 0 ? 0 : list[i - 1].p + 0.01;
        const hi = i === list.length - 1 ? 1 : list[i + 1].p - 0.01;
        let v = 2 ** clamp(Math.log2(from.v) - (m.dy / r.height) * (HIGH - LOW), LOW, HIGH);
        if (Math.abs(Math.log2(v)) < 0.09) v = 1;
        onChange(list.map((q, k) => (k === i ? { p: round(clamp(from.p + m.dx / r.width, lo, hi), 4), v: round(v, 3) } : q)));
      },
    });
  };
  const line = Array.from({ length: 81 }, (_, i) => {
    const p = i / 80;
    const k = sorted.findIndex((q) => q.p >= p);
    const v = k === 0 ? sorted[0].v : k < 0 ? sorted.at(-1)!.v : sorted[k - 1].v + ((sorted[k].v - sorted[k - 1].v) * (p - sorted[k - 1].p)) / Math.max(1e-6, sorted[k].p - sorted[k - 1].p);
    return `${i ? 'L' : 'M'}${p * 100} ${(1 - up(v)) * 100}`;
  }).join('');
  return (
    <div className="rampbox">
      <svg ref={svg} className="curve ramp" viewBox="0 0 100 100" preserveAspectRatio="none" role="application" aria-label="Speed over the clip" onPointerDown={down}
        onDoubleClick={(e) => { const i = near(e, svg.current!.getBoundingClientRect()); if (i >= 0 && sorted.length > 2) onChange(sorted.filter((_, k) => k !== i)); }}>
        <path className="grid" d={`M0 ${(1 - up(2)) * 100}H100M0 ${(1 - up(5)) * 100}H100M0 ${(1 - up(0.5)) * 100}H100M0 ${(1 - up(0.2)) * 100}H100`} />
        <path className="grid one" d="M0 50H100" />
        <path d={line} />
        {sorted.map((q, i) => <path key={i} className="point" d={`M${q.p * 100} ${(1 - up(q.v)) * 100}h.01`} />)}
      </svg>
      {[5, 2, 1, 0.5, 0.2].map((v) => <span key={v} style={{ top: `${(1 - up(v)) * 100}%` }}>{v}×</span>)}
    </div>
  );
}

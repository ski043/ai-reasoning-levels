import { useContext, useEffect, useRef, useState } from 'react';
import { BookmarkPlus, ChevronDown, ChevronUp, Eye, EyeOff, Palette, Plus, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import type { Clip, CurvePoint, EffectInstance, Grade, Rgb } from '../../../shared/model/types.ts';
import { LOOKS } from '../../../shared/render/looks.ts';
import { effectDef } from '../../../shared/render/shaders/effects.ts';
import { curveTable } from '../../../shared/render/shaders/grade.ts';
import { trackPointer } from '../lib/pointer.ts';
import { clamp, cx, round } from '../lib/util.ts';
import { mediaOf, store, toast, useEditor } from '../state/editor.ts';
import { saveLook } from '../state/saved.ts';
import { Button, ColorField, IconButton, Row, Section, Segmented } from '../ui/kit.tsx';
import { balance } from './balance.ts';
import { AreaOf } from './Follow.tsx';
import { Num, pixelsOf, Select, Selected, useEntries, useFirst, usePatch } from './parts.tsx';
import { Scopes } from './Scopes.tsx';

/** Colour correction, looks and effects. */

const NEUTRAL: Rgb = [0, 0, 0];

function useGrade() {
  const patch = usePatch<Clip>();
  return (label: string, key: string, change: (g: Grade) => Grade) => patch(label, `color:${key}`, (c) => {
    const next = Object.fromEntries(Object.entries(change(c.color ?? {})).filter(([, v]) => v !== undefined && v !== 0));
    return { ...c, color: Object.keys(next).length ? next : undefined };
  });
}

const without = (item: Clip, prefix: string): Clip['keys'] => {
  const left = Object.fromEntries(Object.entries(item.keys ?? {}).filter(([k]) => !k.startsWith(prefix)));
  return Object.keys(left).length ? left : undefined;
};

export function ColourTab() {
  const entries = useEntries();
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const [busy, setBusy] = useState(false);
  const media = 'mediaId' in c ? mediaOf(c.mediaId) : undefined;
  const auto = async () => {
    setBusy(true);
    const grades = new Map<string, Grade>();
    for (const e of entries) {
      const image = await pixelsOf(e, 128, 72);
      if (image) grades.set(e.id, balance(image));
    }
    setBusy(false);
    if (grades.size === 0) { toast('The picture is not ready yet. Try again in a moment.'); return; }
    patch('Improve colours', 'auto', (x) => ({ ...x, color: { ...x.color, exposure: undefined, contrast: undefined, shadows: undefined, highlights: undefined, whites: undefined, blacks: undefined, temperature: undefined, tint: undefined, vibrance: undefined, ...grades.get(x.id) } }));
  };
  const clear = (label: string, keys: readonly (keyof Grade)[]) => () => patch(label, 'reset', (x) => {
    const color = Object.fromEntries(Object.entries(x.color ?? {}).filter(([k]) => !keys.includes(k as keyof Grade)));
    let kept = x.keys;
    for (const k of keys) kept = without({ ...x, keys: kept }, `color:${k}`);
    return { ...x, color: Object.keys(color).length ? color : undefined, keys: kept };
  });
  const slider = (key: keyof Grade, label: string, tint?: string) => <Num key={key} prop={`color:${key}`} label={label} base={0} min={-1} max={1} step={0.01} scale={100} tint={tint} />;
  return (
    <>
      <LookBox />
      {media && media.type !== 'audio' && (
        <div className="lead"><Button small wide disabled={busy} onClick={() => void auto()}><WandSparkles size={14} />{busy ? 'Looking at the picture…' : 'Improve light and colour'}</Button></div>
      )}
      <Section title="Light" id="light" onReset={clear('Reset light', ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'])}>
        {slider('exposure', 'Exposure')}{slider('contrast', 'Contrast')}{slider('highlights', 'Highlights')}{slider('shadows', 'Shadows')}{slider('whites', 'Whites')}{slider('blacks', 'Blacks')}
      </Section>
      <Section title="Colour" id="colour" onReset={clear('Reset colour', ['temperature', 'tint', 'saturation', 'vibrance', 'hue', 'fade', 'sharpen'])}>
        {slider('temperature', 'Warmth', 'linear-gradient(90deg,#4a90ff,#8a8780,#ffa132)')}
        {slider('tint', 'Tint', 'linear-gradient(90deg,#3fc45a,#8a8780,#d94fc6)')}
        {slider('saturation', 'Saturation')}{slider('vibrance', 'Vibrance')}
        <Num prop="color:hue" label="Hue" base={0} min={-1} max={1} step={0.005} scale={180} unit="°" tint="linear-gradient(90deg,#0ff,#00f,#f0f,#f00,#ff0,#0f0,#0ff)" />
        <Num prop="color:fade" label="Faded" base={0} min={0} max={1} step={0.01} scale={100} />
        {slider('sharpen', 'Sharpness')}
      </Section>
      <Section title="Colour wheels" id="wheels" open={false} onReset={clear('Reset colour wheels', ['lift', 'gamma', 'gain'])}>
        <div className="wheels"><Wheel part="lift" label="Shadows" /><Wheel part="gamma" label="Midtones" /><Wheel part="gain" label="Highlights" /></div>
      </Section>
      <Section title="Curves" id="curves" open={false} onReset={clear('Reset curves', ['curves'])}><Curves /></Section>
      <EffectList />
      <Section title="Scopes" id="scopes" open={false}><Scopes /></Section>
    </>
  );
}

// ---- look -------------------------------------------------------------------------------------------------

function LookBox() {
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const luts = useEditor((s) => s.doc.luts);
  const name = c.look && (LOOKS.find((l) => l.id === c.look!.id)?.label ?? luts?.find((l) => l.id === c.look!.id)?.name ?? 'Missing look');
  return (
    <Section title="Look" id="look" extra={(c.look || c.color || c.effects?.length) && <IconButton small label="Keep colours, look and effects for all projects" onClick={saveLook}><BookmarkPlus size={13} /></IconButton>} onReset={c.look ? () => patch('Remove look', 'look', (x) => ({ ...x, look: undefined, keys: without(x, 'look:') })) : undefined}>
      <Button small wide onClick={() => store.set({ panel: 'looks', panelOpen: true })}><Palette size={14} /><span className="cutoff">{name ?? 'Choose a look'}</span></Button>
      {c.look && <Num prop="look:amount" label="Strength" base={1} scale={100} unit="%" />}
    </Section>
  );
}

// ---- colour wheels --------------------------------------------------------------------------------------------

const THIRD = (2 * Math.PI) / 3;
const fromWheel = (x: number, y: number, middle: number): Rgb => {
  const a = Math.atan2(y, x);
  const k = Math.hypot(x, y);
  return [0, 1, 2].map((i) => round(clamp(middle + k * Math.cos(a - i * THIRD), -1, 1), 4)) as Rgb;
};
const middleOf = (v: Rgb): number => (v[0] + v[1] + v[2]) / 3;
const toWheel = (v: Rgb): [number, number] => {
  const m = middleOf(v);
  return [0, 1].map((axis) => (2 / 3) * v.reduce((sum, c, i) => sum + (c - m) * (axis ? Math.sin(i * THIRD) : Math.cos(i * THIRD)), 0)) as [number, number];
};

function Wheel({ part, label }: { part: 'lift' | 'gamma' | 'gain'; label: string }) {
  const c = useFirst<Clip>();
  const set = useGrade();
  const field = useRef<HTMLDivElement>(null);
  const value = c.color?.[part] ?? NEUTRAL;
  const [x, y] = toWheel(value);
  const middle = middleOf(value);
  const change = (next: Rgb) => set(`Change ${label.toLowerCase()}`, part, (g) => ({ ...g, [part]: next.every((v) => Math.abs(v) < 1e-3) ? undefined : next }));
  const down = (e: React.PointerEvent) => {
    const size = field.current!.clientWidth / 2;
    trackPointer(e, {
      threshold: 1,
      move: (m) => {
        // Small movements count less, so fine corrections are easy.
        const speed = m.shift ? 0.25 : 0.6;
        let [nx, ny] = [x + (m.dx / size) * speed, y + (m.dy / size) * speed];
        const far = Math.hypot(nx, ny);
        if (far > 1) { nx /= far; ny /= far; }
        change(fromWheel(nx, ny, middle));
      },
    });
  };
  const key = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    change(fromWheel(clamp(x + by[0], -1, 1), clamp(y + by[1], -1, 1), middle));
  };
  return (
    <div className="wheelbox">
      <div ref={field} className="wheel" role="slider" tabIndex={0} aria-label={`Colour of the ${label.toLowerCase()}`} aria-valuenow={Math.round(Math.hypot(x, y) * 100)} onPointerDown={down} onKeyDown={key} onDoubleClick={() => change(fromWheel(0, 0, middle))}>
        <i style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%` }} />
      </div>
      <input type="range" className="range" aria-label={`Brightness of the ${label.toLowerCase()}`} min={-1} max={1} step={0.01} value={middle} style={{ '--from': `${Math.min(50, 50 + middle * 50)}%`, '--to': `${Math.max(50, 50 + middle * 50)}%` } as React.CSSProperties} onChange={(e) => change(fromWheel(x, y, Math.abs(Number(e.target.value)) < 0.03 ? 0 : Number(e.target.value)))} onDoubleClick={() => change(fromWheel(x, y, 0))} />
      <span>{label}</span>
    </div>
  );
}

// ---- curves -------------------------------------------------------------------------------------------------------

type Channel = 'm' | 'r' | 'g' | 'b';
const CHANNELS: readonly { id: Channel; label: string; color: string }[] = [{ id: 'm', label: 'All', color: '#ece9e2' }, { id: 'r', label: 'Red', color: '#ff6a5e' }, { id: 'g', label: 'Green', color: '#5ed17f' }, { id: 'b', label: 'Blue', color: '#6aa5ff' }];
const LINE: CurvePoint[] = [[0, 0], [1, 1]];
const SHAPES: readonly { label: string; points: CurvePoint[] | undefined }[] = [
  { label: 'None', points: undefined }, { label: 'Soft S', points: [[0, 0], [0.25, 0.2], [0.75, 0.81], [1, 1]] }, { label: 'Strong S', points: [[0, 0], [0.25, 0.14], [0.75, 0.87], [1, 1]] },
  { label: 'Matte', points: [[0, 0.11], [0.3, 0.27], [0.75, 0.78], [1, 0.95]] }, { label: 'Brighter', points: [[0, 0], [0.45, 0.57], [1, 1]] },
];

function Curves() {
  const [channel, setChannel] = useState<Channel>('m');
  const c = useFirst<Clip>();
  const set = useGrade();
  const svg = useRef<SVGSVGElement>(null);
  const curves = c.color?.curves;
  const points = curves?.[channel] ?? LINE;
  const change = (next: CurvePoint[] | undefined) => set('Change curve', `curves:${channel}`, (g) => {
    const all = { ...g.curves, [channel]: next && next.length >= 2 && next.some(([x, y]) => Math.abs(x - y) > 1e-3) ? next : undefined };
    for (const k of Object.keys(all) as Channel[]) if (!all[k]) delete all[k];
    return { ...g, curves: Object.keys(all).length ? all : undefined };
  });
  const line = (p: CurvePoint[] | undefined): string => { const f = curveTable(p); return Array.from({ length: 65 }, (_, i) => `${i ? 'L' : 'M'}${(i / 64) * 100} ${(1 - clamp(f(i / 64), 0, 1)) * 100}`).join(''); };
  const down = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const at: CurvePoint = [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)];
    let list = points;
    let index = list.findIndex(([x, y]) => Math.hypot((x - at[0]) * r.width, (y - at[1]) * r.height) < 11);
    if (index < 0) {
      if (list.length >= 16) return;
      list = [...list, at].sort((a, b) => a[0] - b[0]);
      index = list.indexOf(at);
      change(list);
    }
    const from = list[index];
    trackPointer(e, {
      threshold: 1,
      move: (m) => {
        const lo = index === 0 ? 0 : list[index - 1][0] + 0.02;
        const hi = index === list.length - 1 ? 1 : list[index + 1][0] - 0.02;
        const y = from[1] - m.dy / r.height;
        const inner = index > 0 && index < list.length - 1;
        // Pulled far out of the field, a point is gone.
        if (inner && (y < -0.25 || y > 1.25)) { change(list.filter((_, i) => i !== index)); return; }
        change(list.map((p, i) => (i === index ? [round(clamp(from[0] + m.dx / r.width, lo, hi), 4), round(clamp(y, 0, 1), 4)] : p)));
      },
    });
  };
  const color = CHANNELS.find((x) => x.id === channel)!.color;
  return (
    <>
      <Segmented label="Channel" value={channel} options={CHANNELS.map(({ id, label }) => ({ id, label }))} onChange={setChannel} />
      <svg ref={svg} className="curve" viewBox="0 0 100 100" preserveAspectRatio="none" role="application" aria-label="Curve. Click to add a point, drag it to change the brightness, double-click to remove it" onPointerDown={down}
        onDoubleClick={(e) => {
          const r = svg.current!.getBoundingClientRect();
          const i = points.findIndex(([x, y]) => Math.hypot(x * r.width - (e.clientX - r.left), (1 - y) * r.height - (e.clientY - r.top)) < 12);
          if (i > 0 && i < points.length - 1) change(points.filter((_, k) => k !== i));
        }}>
        <path className="grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100M0 100L100 0" />
        {CHANNELS.filter((x) => x.id !== channel && curves?.[x.id]).map((x) => <path key={x.id} d={line(curves?.[x.id])} style={{ stroke: x.color, opacity: 0.4 }} />)}
        <path d={line(curves?.[channel])} style={{ stroke: color }} />
        {points.map(([x, y], i) => <path key={i} className="point" d={`M${x * 100} ${(1 - y) * 100}h.01`} style={{ stroke: color }} />)}
      </svg>
      <div className="chips tight">{SHAPES.map((s) => <button key={s.label} type="button" className="chip" onClick={() => change(s.points && structuredClone(s.points))}>{s.label}</button>)}</div>
    </>
  );
}

// ---- effects ----------------------------------------------------------------------------------------------------------

function EffectList() {
  const { entries } = useContext(Selected);
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const list = c.effects ?? [];
  const many = entries.length > 1;
  const box = useRef<HTMLDivElement>(null);
  const count = useRef(list.length);
  useEffect(() => {
    // A new effect should be seen right away.
    if (list.length > count.current) box.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    count.current = list.length;
  }, [list.length]);
  const change = (label: string, key: string, next: (all: EffectInstance[]) => EffectInstance[]) => patch(label, `effects:${key}`, (x) => { const all = next(x.effects ?? []); return { ...x, effects: all.length ? all : undefined }; });
  const remove = (id: string) => patch('Remove effect', 'effects', (x) => { const all = (x.effects ?? []).filter((f) => f.id !== id); return { ...x, effects: all.length ? all : undefined, keys: without(x, `fx:${id}:`) }; });
  return (
    <Section title={list.length ? `Effects (${list.length})` : 'Effects'} id="effects" extra={<IconButton small label="Add an effect" onClick={() => store.set({ panel: 'effects', panelOpen: true })}><Plus size={14} /></IconButton>}>
      {list.length === 0 && <Button small wide onClick={() => store.set({ panel: 'effects', panelOpen: true })}><Sparkles size={14} />Choose an effect</Button>}
      {many && list.length > 0 && <p className="hint">Shown for the first clip. “Paste style” brings effects to other clips.</p>}
      <div ref={box} className="fxlist">
        {list.map((f, i) => {
          const def = effectDef(f.type);
          return (
            <div key={f.id} className={cx('fx', f.off && 'off')}>
              <header>
                <IconButton small label={f.off ? 'Turn on' : 'Turn off'} onClick={() => change(f.off ? 'Turn effect on' : 'Turn effect off', f.id, (all) => all.map((x) => { if (x.id !== f.id) return x; const { off, ...rest } = x; return off ? rest : { ...rest, off: true }; }))}>{f.off ? <EyeOff size={13} /> : <Eye size={13} />}</IconButton>
                <strong className="cutoff grow">{def?.label ?? 'Unknown effect'}</strong>
                <IconButton small label="Move up" disabled={i === 0} onClick={() => change('Move effect', 'order', (all) => { const n = [...all]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; })}><ChevronUp size={13} /></IconButton>
                <IconButton small label="Move down" disabled={i === list.length - 1} onClick={() => change('Move effect', 'order', (all) => { const n = [...all]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; })}><ChevronDown size={13} /></IconButton>
                <IconButton small label="Remove effect" onClick={() => remove(f.id)}><Trash2 size={13} /></IconButton>
              </header>
              {!f.off && def?.params.map((q) => {
                if (q.kind === 'range') {
                  const scale = q.unit === '%' ? 100 : 1;
                  const digits = q.unit === '%' || q.step >= 1 ? 0 : q.step >= 0.1 ? 1 : 2;
                  return <Num key={q.key} prop={`fx:${f.id}:${q.key}`} label={q.label} base={q.value} min={q.min} max={q.max} step={q.step} scale={scale} digits={digits} unit={q.unit} />;
                }
                const put = (v: string) => change('Change effect', `${f.id}:${q.key}`, (all) => all.map((x) => (x.id === f.id ? { ...x, p: { ...x.p, [q.key]: v } } : x)));
                const value = String(f.p[q.key] ?? q.value);
                return q.kind === 'color' ? <Row key={q.key} label={q.label}><ColorField label={q.label} value={value} onChange={put} /></Row>
                  : <Select key={q.key} label={q.label} value={value} options={q.options.map(([id, label]) => ({ id, label }))} onChange={put} />;
              })}
              {!f.off && def && <AreaOf f={f} set={(label, key, next) => change(label, key, (all) => all.map((x) => (x.id === f.id ? next(x) : x)))} />}
            </div>
          );
        })}
      </div>
    </Section>
  );
}


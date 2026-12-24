import { useEffect, useMemo, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, CaseUpper, Check, ChevronDown, Italic, Underline } from 'lucide-react';
import type { CaptionStyle, Saved, TextStyle, Title } from '../../../shared/model/types.ts';
import { closestWeight, fontFamily, FONTS, type FontGroup } from '../../../shared/text/fonts.ts';
import { cssFont, loadCssFont } from '../lib/fonts.ts';
import { cx } from '../lib/util.ts';
import { player } from '../engine/index.ts';
import { entryOf, tidy } from '../edit/model.ts';
import { doc } from '../state/editor.ts';
import { localTime } from '../state/keys.ts';
import { tied, untied } from '../../../shared/render/follow.ts';
import { poseAt } from '../../../shared/render/geometry.ts';
import { CAPTION_LOOKS } from '../panels/Captions.tsx';
import { useSaved } from '../panels/saved.tsx';
import { SceneCard, sceneClip, sceneProject } from '../panels/scene.tsx';
import { anchorOf, Popover, type Anchor } from '../ui/float.tsx';
import { ColorField, IconButton, Param, Row, SearchField, Section, Segmented } from '../ui/kit.tsx';
import { Toggle, useFirst, usePatch } from './parts.tsx';

/** How text looks. Titles and captions share these controls. */

export interface Styled extends TextStyle { size: number; color: string; boxWidth?: number }
type Set = (label: string, key: string, change: (s: Styled) => Styled) => void;

const WEIGHTS: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };

export function TextControls({ s, set, align }: { s: Styled; set: Set; align?: (to: 'left' | 'center' | 'right') => void }) {
  const family = fontFamily(s.font);
  const weight = closestWeight(family, s.weight);
  const put = (label: string, key: keyof Styled) => (value: Styled[keyof Styled]) => set(label, key, (x) => ({ ...x, [key]: value }));
  const { stroke, shadow, glow, box, gradient } = s;
  return (
    <>
      <Section title="Font" id="font">
        <FontPicker value={family.name} onChange={(font) => set('Change font', 'font', (x) => ({ ...x, font, weight: closestWeight(fontFamily(font), x.weight) }))} />
        <div className="line">
          <select className="field" aria-label="Weight" value={weight} disabled={family.weights.length < 2} onChange={(e) => put('Change weight', 'weight')(Number(e.target.value))}>{family.weights.map((w) => <option key={w} value={w}>{WEIGHTS[w] ?? w}</option>)}</select>
          <span className="iconrow">
            <IconButton small label="Italic" on={!!s.italic} onClick={() => put('Italic', 'italic')(s.italic ? undefined : true)}><Italic size={14} /></IconButton>
            <IconButton small label="Underline" on={!!s.underline} onClick={() => put('Underline', 'underline')(s.underline ? undefined : true)}><Underline size={14} /></IconButton>
            <IconButton small label="Capital letters" on={!!s.upper} onClick={() => put('Capital letters', 'upper')(s.upper ? undefined : true)}><CaseUpper size={16} /></IconButton>
          </span>
        </div>
        <Param label="Size" value={s.size} base={0.11} min={0.01} max={0.8} log scale={100} digits={1} step={0.005} unit="%" onChange={put('Change text size', 'size')} />
        <Row label="Align"><Segmented label="Align" value={s.align ?? 'center'} options={[{ id: 'left', icon: <AlignLeft size={14} />, tip: 'Left' }, { id: 'center', icon: <AlignCenter size={14} />, tip: 'Centre' }, { id: 'right', icon: <AlignRight size={14} />, tip: 'Right' }]} onChange={(to) => (align ? align(to) : set('Align text', 'align', (x) => ({ ...x, align: to === 'center' ? undefined : to })))} /></Row>
        <Param label="Letter gap" value={s.tracking ?? 0} base={0} min={-0.15} max={1} step={0.005} scale={100} unit="%" onChange={put('Change letter gap', 'tracking')} />
        <Param label="Line height" value={s.leading ?? 1.2} base={1.2} min={0.6} max={2.6} step={0.01} scale={100} unit="%" origin={1.2} onChange={put('Change line height', 'leading')} />
        <Toggle label="Break lines" tip="Long lines wrap at this width" value={s.boxWidth !== undefined} onChange={(on) => put('Break lines', 'boxWidth')(on ? 0.7 : undefined)} />
        {s.boxWidth !== undefined && <Param label="Line width" value={s.boxWidth} base={0.7} min={0.05} max={1} step={0.01} scale={100} unit="%" onChange={put('Change line width', 'boxWidth')} />}
      </Section>
      <Section title="Colour" id="textcolour">
        {!gradient && <Row label="Text"><ColorField label="Colour of the text" value={s.color} onChange={put('Change text colour', 'color')} /></Row>}
        <Toggle label="Gradient" value={!!gradient} onChange={(on) => put('Change gradient', 'gradient')(on ? { from: '#ffe14d', to: '#ff5a36', angle: 90 } : undefined)} />
        {gradient && (
          <>
            <Row label="From, to"><ColorField label="First colour" value={gradient.from} onChange={(from) => set('Change gradient', 'gradient', (x) => ({ ...x, gradient: { ...gradient, from } }))} /><ColorField label="Second colour" value={gradient.to} onChange={(to) => set('Change gradient', 'gradient', (x) => ({ ...x, gradient: { ...gradient, to } }))} /></Row>
            <Param label="Direction" value={gradient.angle} base={90} origin={0} min={-180} max={180} step={1} unit="°" onChange={(angle) => set('Change gradient', 'gradient', (x) => ({ ...x, gradient: { ...gradient, angle } }))} />
          </>
        )}
      </Section>
      <Section title="Outline and shadow" id="outline">
        <Row label="Outline"><ColorField label="Colour of the outline" value={stroke?.color} onChange={(color) => set('Change outline', 'stroke', (x) => ({ ...x, stroke: { width: x.stroke?.width ?? 0.07, color } }))} onClear={() => put('Remove outline', 'stroke')(undefined)} /></Row>
        {stroke && <Param label="Outline width" value={stroke.width} base={0.07} min={0.005} max={0.4} step={0.005} scale={100} unit="%" onChange={(width) => set('Change outline', 'stroke', (x) => ({ ...x, stroke: { ...stroke, width } }))} />}
        <Row label="Shadow"><ColorField label="Colour of the shadow" value={shadow?.color} onChange={(color) => set('Change shadow', 'shadow', (x) => ({ ...x, shadow: { x: 0, y: 0.05, blur: 0.18, opacity: 0.7, ...x.shadow, color } }))} onClear={() => put('Remove shadow', 'shadow')(undefined)} /></Row>
        {shadow && (['opacity', 'blur', 'x', 'y'] as const).map((k) => (
          <Param key={k} label={{ opacity: 'Strength', blur: 'Softness', x: 'Sideways', y: 'Down' }[k]} value={shadow[k]} base={{ opacity: 0.7, blur: 0.18, x: 0, y: 0.05 }[k]} min={k === 'x' || k === 'y' ? -0.5 : 0} max={k === 'opacity' ? 1 : k === 'blur' ? 1 : 0.5} step={0.005} scale={100} unit="%" onChange={(v) => set('Change shadow', 'shadow', (x) => ({ ...x, shadow: { ...shadow, [k]: v } }))} />
        ))}
        <Row label="Glow"><ColorField label="Colour of the glow" value={glow?.color} onChange={(color) => set('Change glow', 'glow', (x) => ({ ...x, glow: { size: x.glow?.size ?? 0.35, color } }))} onClear={() => put('Remove glow', 'glow')(undefined)} /></Row>
        {glow && <Param label="Glow size" value={glow.size} base={0.35} min={0.02} max={1.5} step={0.01} scale={100} unit="%" onChange={(size) => set('Change glow', 'glow', (x) => ({ ...x, glow: { ...glow, size } }))} />}
      </Section>
      <Section title="Box behind the text" id="textbox" open={!!box}>
        <Row label="Box"><ColorField label="Colour of the box" value={box?.color} onChange={(color) => set('Change box', 'box', (x) => ({ ...x, box: { opacity: 1, padX: 0.35, padY: 0.16, radius: 0.16, ...x.box, color } }))} onClear={() => put('Remove box', 'box')(undefined)} /></Row>
        {box && (
          <>
            {(['opacity', 'padX', 'padY', 'radius'] as const).map((k) => (
              <Param key={k} label={{ opacity: 'Opacity', padX: 'Space beside', padY: 'Space above', radius: 'Rounding' }[k]} value={box[k]} base={{ opacity: 1, padX: 0.35, padY: 0.16, radius: 0.16 }[k]} min={0} max={k === 'opacity' ? 1 : k === 'radius' ? 1 : 1.5} step={0.01} scale={100} unit="%" onChange={(v) => set('Change box', 'box', (x) => ({ ...x, box: { ...box, [k]: v } }))} />
            ))}
            <Toggle label="Box for each line" value={!!box.perLine} onChange={(on) => set('Change box', 'box', (x) => ({ ...x, box: tidy({ ...box, perLine: on || undefined }) }))} />
          </>
        )}
      </Section>
    </>
  );
}

// ---- choosing a font -------------------------------------------------------------------------------------------

const GROUPS: readonly FontGroup[] = ['Clean', 'Bold', 'Fun', 'Tech', 'Handwritten', 'Classic'];
const recent: string[] = [];

function FontPicker({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  useEffect(() => { void loadCssFont(value); }, [value]);
  return (
    <>
      <button type="button" className="fontbutton" aria-label={`Font: ${value}`} aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : anchorOf(e.currentTarget))}>
        <span className="grow cutoff" style={{ fontFamily: cssFont(value) }}>{value}</span><ChevronDown size={14} />
      </button>
      {anchor && <Popover anchor={anchor} side="left" align="start" className="fonts" label="Fonts" onClose={() => setAnchor(null)}><FontList value={value} onChange={(font) => { onChange(font); if (!recent.includes(font)) { recent.unshift(font); recent.splice(4); } }} /></Popover>}
    </>
  );
}

function FontList({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const [find, setFind] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const words = find.trim().toLowerCase();
  const shown = useMemo(() => GROUPS.map((g) => ({ group: g as string, fonts: FONTS.filter((f) => f.group === g && `${f.name} ${g}`.toLowerCase().includes(words)).map((f) => f.name) })), [words]);
  const groups = [...(recent.length && !words ? [{ group: 'Used last', fonts: [...recent] }] : []), ...shown].filter((g) => g.fonts.length > 0);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' }); }, []);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const all = [...new Set(groups.flatMap((g) => g.fonts))];
    const next = all[(all.indexOf(value) + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
    if (next) { onChange(next); setTimeout(() => list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }), 0); }
  };
  return (
    <div onKeyDown={keys}>
      <SearchField value={find} onChange={setFind} placeholder="Search fonts" />
      <div ref={list} className="scroll" role="listbox" aria-label="Fonts">
        {groups.map((g) => <div key={g.group}><h4>{g.group}</h4>{g.fonts.map((f) => <FontRow key={f} name={f} on={f === value} onUse={() => onChange(f)} />)}</div>)}
        {groups.length === 0 && <div className="empty">No font matches.</div>}
      </div>
    </div>
  );
}

function FontRow({ name, on, onUse }: { name: string; on: boolean; onUse: () => void }) {
  const row = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; watch.disconnect(); void loadCssFont(name).then(() => setReady(true)); }, { rootMargin: '120px' });
    watch.observe(row.current!);
    return () => watch.disconnect();
  }, [name]);
  return <button ref={row} type="button" role="option" aria-selected={on} className={cx('fontrow', !ready && 'waiting')} style={{ fontFamily: cssFont(name) }} onClick={onUse}><span className="cutoff">{name}</span>{on && <Check size={14} />}</button>;
}

// ---- titles ------------------------------------------------------------------------------------------------------

export function TitleText() {
  const t = useFirst<Title>();
  const patch = usePatch<Title>();
  return (
    <Section title="Text" id="words">
      <textarea className="field" aria-label="Text" rows={Math.min(6, Math.max(2, t.text.split('\n').length))} value={t.text} onChange={(e) => { const text = e.target.value; patch('Type', 'text', (x) => ({ ...x, text })); }} />
    </Section>
  );
}

export function TitleStyle() {
  const t = useFirst<Title>();
  const patch = usePatch<Title>();
  /** The lines are aligned differently, but the block stays where it is. */
  const align = (to: 'left' | 'center' | 'right') => patch('Align text', 'align', (x, e) => {
    const box = player.shown.value.boxes.find((b) => b.id === x.id);
    const rest = { ...x, align: to === 'center' ? undefined : to };
    if (!box || !entryOf(doc(), x.id) || Math.abs(box.rotation) > 0.01) return rest;
    const at = to === 'left' ? box.cx - box.w / 2 : to === 'right' ? box.cx + box.w / 2 : box.cx;
    const [aspect, own, tie] = [doc().width / doc().height, poseAt(x, localTime(e)), box.tie ?? null];
    const by = untied(tie, at, tied(tie, own.x, own.y, aspect)[1], aspect)[0] - own.x;
    return { ...rest, anchor: to === 'center' ? undefined : to, x: x.x + by, keys: x.keys?.x ? { ...x.keys, x: x.keys.x.map((k) => ({ ...k, v: k.v + by })) } : x.keys };
  });
  return <><QuickStyles /><TextControls s={t} align={align} set={(label, key, change) => patch(label, key, (x) => change(x) as Title)} /></>;
}

const CLEAN = { stroke: undefined, shadow: undefined, box: undefined, glow: undefined, gradient: undefined, upper: undefined, italic: undefined, tracking: undefined, leading: undefined };
const MORE: readonly { id: string; label: string; style: Partial<TextStyle & { color: string }> }[] = [
  { id: 'plain', label: 'Plain', style: { font: 'Inter', weight: 700, color: '#ffffff' } },
  { id: 'neon', label: 'Neon', style: { font: 'Outfit', weight: 500, color: '#ffffff', glow: { color: '#ff3df2', size: 0.5 }, stroke: { color: '#ff7af6', width: 0.02 } } },
  { id: 'fire', label: 'Sunset', style: { font: 'Archivo Black', weight: 400, color: '#ffffff', gradient: { from: '#ffd84a', to: '#ff3f6c', angle: 90 } } },
  { id: 'sticker', label: 'Sticker', style: { font: 'Lilita One', weight: 400, color: '#ff4f5e', stroke: { color: '#ffffff', width: 0.16 }, shadow: { color: '#000000', x: 0, y: 0.08, blur: 0.12, opacity: 0.45 } } },
  { id: 'chrome', label: 'Steel', style: { font: 'Anton', weight: 400, upper: true, color: '#ffffff', gradient: { from: '#ffffff', to: '#7d8894', angle: 90 }, shadow: { color: '#000000', x: 0, y: 0.05, blur: 0.1, opacity: 0.8 } } },
  { id: 'tag', label: 'Tag', style: { font: 'Archivo', weight: 800, color: '#141517', box: { color: '#ffb224', opacity: 1, padX: 0.32, padY: 0.12, radius: 0.1 } } },
];
const QUICK = [...MORE, ...CAPTION_LOOKS.filter((l) => !['reveal', 'karaoke', 'chip'].includes(l.id)).map((l) => { const { x: _x, y: _y, size: _size, boxWidth: _w, highlight: _h, ...style } = l.style as Partial<CaptionStyle>; return { id: l.id, label: l.label, style }; })];

/** Designs of one's own that are nothing but a title can also give their style to other titles. */
function ownStyles(saved: readonly Saved[]): typeof QUICK {
  return saved.flatMap(({ id, name, project: p }) => {
    if (p.titles.length !== 1 || [p.clips, p.audio, p.overlays, p.shapes, p.adjustments].some((l) => l?.length)) return [];
    const { font, weight, color, ...rest } = p.titles[0];
    const more = Object.fromEntries(Object.keys(CLEAN).filter((k) => rest[k as keyof typeof rest] !== undefined).map((k) => [k, rest[k as keyof typeof rest]]));
    return [{ id, label: name, style: { font, weight, color, ...more } }];
  });
}

function QuickStyles() {
  const t = useFirst<Title>();
  const patch = usePatch<Title>();
  const own = ownStyles(useSaved('design'));
  const same = (s: Partial<TextStyle & { color: string }>) => t.font === s.font && t.color === s.color && JSON.stringify(t.box ?? null) === JSON.stringify(s.box ?? null) && JSON.stringify(t.gradient ?? null) === JSON.stringify(s.gradient ?? null) && JSON.stringify(t.glow ?? null) === JSON.stringify(s.glow ?? null);
  return (
    <Section title="Quick styles" id="quick" open={false}>
      <div className="cards wide quickstyles">
        {[...own, ...QUICK].map((q) => (
          <SceneCard key={q.id} name={`qs:${q.id}`} label={q.label} on={same(q.style)} plus={false} at={0.5} onUse={() => patch('Change style', 'style', (x) => ({ ...x, ...CLEAN, ...structuredClone(q.style) }))}
            make={() => sceneProject({ clips: [sceneClip('@a', { color: { exposure: -0.35, saturation: -0.3 } })], titles: [{ id: 't', text: 'Title', start: 0, end: 4, x: 0.5, y: 0.5, size: 0.42, color: '#ffffff', ...q.style }] })} />
        ))}
      </div>
    </Section>
  );
}

// Words, font and paragraph of titles.
import { AlignCenter, AlignLeft, AlignRight, CaseUpper, Italic, Underline } from 'lucide-react';
import { useMemo, useRef } from 'react';
import { DEFAULT_FONT, FONTS, fontStack, loadFonts } from '@shared/render';
import type { Title } from '@shared/types';
import { setProps } from '../../edit/ops';
import { begin, cancel, commit, update, useEditor } from '../../state/store';
import { FontSelect, Row, Segmented, Select, TextArea, ToggleGroup } from '../../ui';
import { applyLens, prop, useLens, useScope, useShared, orNull, type Lens } from '../model/shared';
import { Part } from '../parts/Part';
import { AnimatedRow, Block, ColorRow, NumberRow } from '../parts/rows';

// ---------------------------------------------------------------- words

const TEXT = prop('text', '', { keep: true });

export function WordsPart() {
  const { ids } = useScope(), text = orNull(useShared(TEXT.get));
  /** One undo step from the first key until the field is left; every key is saved. */
  const visit = useRef(0);
  const type = (value: string) => { commit('Change text', (p) => applyLens(p, ids, TEXT, value), { coalesce: `text:${ids.join()}:${visit.current}`, within: Infinity }); };
  return (
    <Block>
      <TextArea
        label="Text" minRows={2} maxRows={8} value={text ?? ''} onChange={type} onFocus={() => { visit.current++; }} onBlur={() => { visit.current++; }}
        placeholder={text === null ? `${ids.length} titles with different words. Typing replaces them all.` : 'Your text'}
      />
    </Block>
  );
}

// ---------------------------------------------------------------- font

const WEIGHT_NAMES: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
const fontOf = (id: string | undefined) => FONTS.find((f) => f.id === (id ?? DEFAULT_FONT)) ?? FONTS[0];
const nearest = (weights: readonly number[], w: number) => weights.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));
const fontList = FONTS.map((f) => ({ id: f.id, name: f.name, category: f.category, family: fontStack(f.id) }));

/** Choosing a font also takes a weight that it has. */
const FONT: Lens<string> = {
  initial: DEFAULT_FONT,
  get: (it) => (it as Title).font ?? DEFAULT_FONT,
  set: (it, id) => {
    const f = fontOf(id), t = it as Title;
    return { font: id === DEFAULT_FONT ? undefined : id, weight: nearest(f.weights, t.weight ?? 700), ...(t.italic && !f.italic ? { italic: undefined } : {}) };
  },
};
const WEIGHT: Lens<number> = { initial: 700, get: (it) => nearest(fontOf((it as Title).font).weights, (it as Title).weight ?? 700), set: (_, v) => ({ weight: v }) };
const COLOR = prop('color', '#ffffff', { keep: true });
const ITALIC = prop('italic', false), UNDERLINE = prop('underline', false), CAPS = prop('uppercase', false);
const FONT_LENSES = [FONT, WEIGHT, COLOR, ITALIC, UNDERLINE, CAPS], SIZE = ['size'] as const;

export function FontPart() {
  const { ids, style } = useScope(), font = useLens(FONT, 'font'), weight = useLens(WEIGHT, 'weight'), height = useEditor((s) => s.project?.height ?? 1080);
  const weights = font.value === null ? null : fontOf(font.value).weights;
  /** Shows the font under the pointer in the picture, without keeping it. */
  const preview = (id: string | null) => {
    if (id === null || id === font.value) { if (useEditor.getState().gesture?.temporary) cancel(); return; }
    if (!useEditor.getState().gesture) begin('Look at a font', { temporary: true });
    update((p) => applyLens(p, style, FONT, id));
  };
  return (
    <Part id="font" title="Font" lenses={FONT_LENSES} props={SIZE}>
      <Row label="Font" changed={font.changed} onReset={font.reset}>
        <span style={{ display: 'flex', flex: 1, minWidth: 0 }} onPointerEnter={() => void loadFonts().catch(() => {})} onFocus={() => void loadFonts().catch(() => {})}>
          <FontSelect fonts={fontList} value={font.value} onPreview={preview} onChange={(id) => { if (useEditor.getState().gesture?.temporary) cancel(); font.put(id); }} />
        </span>
      </Row>
      <Row label="Weight" changed={weight.changed} onReset={weight.reset} disabled={weights?.length === 1}>
        <Select<number> width="100%" value={weight.value} disabled={!weights || weights.length === 1} onChange={weight.put} options={(weights ?? []).map((w) => ({ value: w, label: WEIGHT_NAMES[w] ?? String(w) }))} />
      </Row>
      <AnimatedRow prop="size" label="Text size" min={0.01} max={0.6} typedMax={2} step={1 / height} curve="log" scale={height} precision={0} unit="px" defaultValue={0.1} />
      <ColorRow lens={COLOR} label="Colour" what="text colour" />
      <StyleRow italics={ids.length > 0 && font.value !== null && fontOf(font.value).italic} />
    </Part>
  );
}

type Mark = 'italic' | 'underline' | 'uppercase';
function StyleRow({ italics }: { italics: boolean }) {
  const { style } = useScope(), italic = useLens(ITALIC, 'italic'), underline = useLens(UNDERLINE, 'underline'), caps = useLens(CAPS, 'capitals');
  const all: Record<Mark, typeof italic> = { italic, underline, uppercase: caps };
  const on = (Object.keys(all) as Mark[]).filter((k) => all[k].value === true);
  return (
    <Row label="Style" changed={Object.values(all).some((l) => l.changed)} onReset={() => { commit('Reset style', (p) => setProps(p, style, { italic: undefined, underline: undefined, uppercase: undefined })); }}>
      <ToggleGroup<Mark>
        value={on}
        options={[{ value: 'italic', label: italics ? 'Italic' : 'This font has no italic', icon: Italic, disabled: !italics }, { value: 'underline', label: 'Underline', icon: Underline }, { value: 'uppercase', label: 'All capitals', icon: CaseUpper }]}
        onChange={(next) => { for (const k of Object.keys(all) as Mark[]) if (next.includes(k) !== on.includes(k)) all[k].put(next.includes(k)); }}
      />
    </Row>
  );
}

// ---------------------------------------------------------------- paragraph

type Align = NonNullable<Title['align']>;
const ALIGN = prop<Align>('align', 'center'), LINE = prop('lineHeight', 1.15), LETTER = prop('letterSpacing', 0), WIDTH = prop('width', 0.92);
const PARAGRAPH_LENSES = [ALIGN, LINE, LETTER, WIDTH];

export function ParagraphPart() {
  const align = useLens(ALIGN, 'alignment');
  const options = useMemo(() => [{ value: 'left' as const, label: 'Left', icon: AlignLeft }, { value: 'center' as const, label: 'Middle', icon: AlignCenter }, { value: 'right' as const, label: 'Right', icon: AlignRight }], []);
  return (
    <Part id="paragraph" title="Paragraph" lenses={PARAGRAPH_LENSES}>
      <Row label="Alignment" changed={align.changed} onReset={align.reset}><Segmented<Align> value={align.value} options={options} onChange={align.put} /></Row>
      <NumberRow lens={LINE} label="Line height" min={0.6} max={2.5} typedMin={0} typedMax={10} step={0.01} precision={2} unit="×" snaps={[1.15]} />
      <NumberRow lens={LETTER} label="Letter space" what="letter spacing" min={-0.1} max={0.6} typedMin={-1} typedMax={4} step={0.005} scale={100} precision={1} origin={0} snaps={[0]} signed unit="%" />
      <NumberRow lens={WIDTH} label="Wrap at" what="wrap width" min={0.1} max={1} typedMax={4} step={0.01} scale={100} unit="%" hint="Text wider than this part of the picture breaks into another line." />
    </Part>
  );
}

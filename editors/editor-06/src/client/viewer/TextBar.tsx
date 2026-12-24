import { AlignCenter, AlignLeft, AlignRight, Italic, type LucideIcon } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { DEFAULT_FONT, FONTS, fontStack, loadFonts } from '@shared/render';
import type { Project, Title } from '@shared/types';
import { captionsOf, isTrackLocked, setValue } from '../edit/ops';
import { isSticker } from '../edit/titles';
import { captionsFitted } from '../library/captions/state';
import { begin, cancel, commit, end, getProject, update, useEditor, type Change } from '../state/store';
import { usePlayer, usePrimaryItem } from '../state/hooks';
import { ColorField, FontSelect, IconButton, NumberField, Segmented, Select, type FontOption, type SegmentOption } from '../ui';
import { isAnimated, resizedTitle, restyle } from './change';
import { boundsOf } from './geometry';
import { afterPaint, repaint } from './live';
import { primaryNow, seenNow, timeNow } from './seen';
import { KEEPS_TEXT } from './text';
import { placeBar } from './place-bar';
import { boxOnStage, pictureRect, useViewer, viewer } from './view';
import css from './Bars.module.css';

const WEIGHTS: Record<number, string> = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
const fontOf = (id?: string) => FONTS.find((f) => f.id === (id ?? DEFAULT_FONT)) ?? FONTS[0];
const nearest = (weights: readonly number[], weight: number) => weights.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
const fontList = FONTS.map((f): FontOption => ({ id: f.id, name: f.name, category: f.category, family: fontStack(f.id) }));
const loadAll = () => void loadFonts().catch(() => {});

type Align = NonNullable<Title['align']>;
const ALIGN: SegmentOption<Align>[] = ([['left', 'Align left', AlignLeft], ['center', 'Centre', AlignCenter], ['right', 'Align right', AlignRight]] as [Align, string, LucideIcon][]).map(([value, label, icon]) => ({ value, label, icon }));

/** The settings of a title that are changed most, right next to it. */
export function TextBar() {
  const x = usePrimaryItem(), alone = useEditor((s) => s.selection.ids.length === 1), playing = usePlayer((s) => s.playing);
  const free = useViewer((s) => !s.full && !s.dragging && s.maskOf === null && (s.mode.type === 'select' || s.mode.type === 'text'));
  const locked = useEditor((s) => !!s.project && !!x && isTrackLocked(s.project, x.track));
  // A sticker is one emoji: font, weight and colour do nothing to it.
  if (x?.kind !== 'title' || isSticker(x.item as Title) || !alone || playing || !free || locked || x.item.disabled) return null;
  return <Bar title={x.item as Title} />;
}

function Bar({ title: t }: { title: Title }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const el = box.current, seen = seenNow().find((q) => q.id === t.id), { area, mode } = viewer();
      if (!el) return;
      const at = seen && placeBar(boundsOf([boxOnStage(pictureRect(), seen.box)]), { w: el.offsetWidth, h: el.offsetHeight }, area, mode.type === 'select' && !!primaryNow());
      el.style.visibility = at ? '' : 'hidden';
      if (at) el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    };
    place();
    repaint();
    return afterPaint(place);
  }, [t.id]);

  // Captions belong together: they change their look together.
  const ids = (): string[] => { const p = getProject(); return t.caption && p ? captionsOf(p).map((c) => c.id) : [t.id]; };
  const styled = (change: (now: Title) => Partial<Title>) => (p: Project): Project => captionsFitted(ids().reduce((q, id) => restyle(q, id, change), p), p);
  const what = t.caption ? 'captions' : 'title', put = (label: string, change: (now: Title) => Partial<Title>) => { commit(label, styled(change)); };
  const gesture = (label: string) => ({ onStart: () => begin(label), onEnd: end, onCancel: cancel });

  const font = fontOf(t.font), height = useEditor((s) => s.project?.height ?? 1080);
  /** A font brings a weight that it has. */
  const inFont = (id: string) => (now: Title): Partial<Title> => ({ font: id === DEFAULT_FONT ? undefined : id, weight: nearest(fontOf(id).weights, now.weight ?? 700) });
  const tryFont = (id: string | null) => {
    if (id === null || id === font.id) { if (useEditor.getState().gesture?.temporary) cancel(); return; }
    begin('Try font', { temporary: true });
    update(styled(inFont(id)));
  };
  const setSize = (v: number): Change => (p) => {
    const size = v / p.height;
    if (isAnimated(t, 'size') && !t.caption) return setValue(p, [t.id], 'size', size, timeNow());
    // Captions get new lines instead of wider ones that would leave the picture.
    if (t.caption) return styled(() => ({ size }))(p);
    return restyle(p, t.id, (now) => { const next = resizedTitle(now, p, size / now.size); return { size: next.size, width: next.width }; });
  };

  return (
    <div ref={box} className={css.float} {...{ [KEEPS_TEXT]: '' }} role="toolbar" aria-label={t.caption ? 'Look of all captions' : 'Look of the title'}>
      <span className={css.font} onPointerEnter={loadAll} onFocus={loadAll}><FontSelect fonts={fontList} value={font.id} onPreview={tryFont} onChange={(id) => put('Change font', inFont(id))} /></span>
      <NumberField label="Size of the text" width={46} value={Math.round(t.size * height)} min={8} max={height} step={1} {...gesture('Change size')} onChange={(v) => { if (useEditor.getState().gesture) update(setSize(v)); else commit('Change size', setSize(v)); }} />
      <ColorField label="Colour of the text" compact value={t.color} {...gesture('Change colour')} onChange={(color) => { const change = styled(() => ({ color, gradient: undefined })); if (useEditor.getState().gesture) update(change); else commit(`Change colour of ${what}`, change); }} />
      <span className={css.weight}><Select label="Weight" value={nearest(font.weights, t.weight ?? 700)} disabled={font.weights.length === 1} options={font.weights.map((w) => ({ value: w, label: WEIGHTS[w] ?? String(w) }))} onChange={(w) => put('Change weight', () => ({ weight: w }))} /></span>
      <IconButton size="s" icon={Italic} label={font.italic ? 'Italic' : 'Slanted'} pressed={!!t.italic} onClick={() => put('Italic', () => ({ italic: t.italic ? undefined : true }))} />
      <Segmented<Align> label="Alignment" value={t.align ?? 'center'} options={ALIGN} onChange={(align) => put('Align text', () => ({ align }))} />
    </div>
  );
}

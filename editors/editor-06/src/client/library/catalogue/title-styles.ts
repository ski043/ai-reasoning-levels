// Title styles: the built-in ones, the ones people save themselves, and stickers. All are named by one string.
import { layoutTitle, TITLE_PRESETS, type Ctx2D, type TitlePreset } from '@shared/render';
import type { Project, Title } from '@shared/types';
import { newId, titleSize } from '../../edit/ops';
import { kept } from '../common/kept';

export interface OwnStyle { id: string; name: string; text: string; style: TitlePreset['style'] }
/** Saved in this browser, newest first. Sizes are kept as for a wide picture, like in the built-in styles. */
export const ownStyles = kept<OwnStyle[]>('library.title-styles', []);

/** What makes a title look and move the way it does. */
const STYLE_KEYS = ['x', 'y', 'size', 'color', 'font', 'weight', 'italic', 'underline', 'uppercase', 'align', 'lineHeight', 'letterSpacing', 'width', 'gradient', 'stroke', 'shadow',
  'glow', 'box', 'highlight', 'rotation', 'opacity', 'scale', 'blend', 'fadeIn', 'fadeOut', 'animIn', 'animOut', 'animLoop'] as const satisfies readonly (keyof Title)[];

type Shape = Pick<Project, 'width' | 'height'>;

export function saveOwnStyle(title: Title, project: Shape, name: string): OwnStyle {
  const style = Object.fromEntries(STYLE_KEYS.filter((k) => title[k] !== undefined).map((k) => [k, title[k]])) as TitlePreset['style'];
  style.size = title.size / Math.min(1, project.width / project.height);
  const own: OwnStyle = { id: newId(), name: name.trim() || 'My style', text: title.text, style };
  ownStyles.set((list) => [own, ...list]);
  return own;
}

/** Everything about the look of a title that this style decides, also what it leaves out. */
export const wholeStyle = (preset: Pick<TitlePreset, 'text' | 'style'>, project: Shape): Partial<Title> =>
  ({ ...Object.fromEntries(STYLE_KEYS.map((k) => [k, undefined])), x: 0.5, y: 0.5, color: '#ffffff', ...styleFor(preset, project) });

export const EMOJI = 'emoji:';
const emojiStyle = (char: string): TitlePreset => ({ id: `${EMOJI}${char}`, name: char, category: 'Fun', text: char, style: { x: 0.5, y: 0.5, size: 0.3, color: '#ffffff', animIn: { type: 'pop', duration: 0.4 } } });

/** `id`: a built-in style, 'own:<id>' or 'emoji:<character>'. */
export function findTitleStyle(id: string): Pick<TitlePreset, 'name' | 'text' | 'style'> | undefined {
  if (id.startsWith(EMOJI)) return emojiStyle(id.slice(EMOJI.length));
  if (id.startsWith('own:')) return ownStyles.get().find((s) => s.id === id.slice(4));
  return TITLE_PRESETS.find((p) => p.id === id);
}

let measuring: Ctx2D | null = null;
/** A context for measuring text. */
export const measure = () => (measuring ??= document.createElement('canvas').getContext('2d') as Ctx2D);
/** Free space beside a lower third, and around everything else, as parts of the picture. */
const MARGIN = 0.06, EDGE = 0.04;

/** The style for this picture: text keeps its size for the eye in tall videos, and nothing runs over an edge. */
export function styleFor(preset: Pick<TitlePreset, 'text' | 'style'>, project: Shape): Partial<Title> {
  const { width: W, height: H } = project;
  const style = { ...preset.style, size: titleSize(project, preset.style.size ?? 0.1) };
  // The styles are made for this shape.
  if (Math.abs(W / H - 16 / 9) < 0.01) return style;
  const turn = ((style.rotation ?? 0) * Math.PI) / 180, scale = style.scale ?? 1;
  const spanAt = (size: number) => {
    const { box } = layoutTitle({ id: '', text: preset.text, start: 0, end: 1, x: 0.5, y: 0.5, color: '#ffffff', ...style, size } as Title, project, measure());
    const w = box.w * scale, h = box.h * scale, c = Math.abs(Math.cos(turn)), s = Math.abs(Math.sin(turn));
    return { x: (w * c + h * s) / W, y: (w * s + h * c) / H };
  };
  let span = spanAt(style.size);
  // Smaller text may need fewer lines, which are longer again, so this takes a few rounds.
  for (let i = 0; i < 8 && Math.max(span.x, span.y) > 1 - 2 * EDGE; i++) {
    style.size = Math.round(style.size * Math.min(0.97, (1 - 2 * EDGE) / Math.max(span.x, span.y)) * 1e4) / 1e4;
    span = spanAt(style.size);
  }
  const x = style.x ?? 0.5, y = style.y ?? 0.5, inside = (at: number, part: number) => Math.min(Math.max(at, EDGE + part / 2), 1 - EDGE - part / 2);
  const left = style.align === 'left' && x < 0.4;
  return { ...style, x: left ? Math.min(0.5, MARGIN + span.x / 2) : inside(x, span.x), y: inside(y, span.y) };
}

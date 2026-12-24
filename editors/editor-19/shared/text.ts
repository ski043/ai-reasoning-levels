// Title and caption layout and drawing.
import { fontCss } from './fonts.ts';
import type { Caption, CaptionStyle, TextAnim, TextStyle, Title } from './types.ts';
import { clamp } from './timeline.ts';
import { parseHex } from './grade.ts';

type Ctx = any;

export interface TextLayout {
  lines: string[];
  widths: number[];
  px: number;
  lineHeight: number;
  /** Bounding box relative to the centre point, in canvas pixels. */
  width: number;
  height: number;
}

export function layoutText(ctx: Ctx, text: string, style: TextStyle, size: number, W: number, H: number): TextLayout {
  const px = Math.max(1, size * H);
  ctx.font = fontCss(style.font, px);
  const max = Math.max(px, (style.maxWidth ?? 0.92) * W);
  const lines: string[] = [];
  const source = style.uppercase ? text.toUpperCase() : text;
  for (const para of source.split('\n')) {
    const words = para.split(' ');
    let line = '';
    for (const word of words) {
      const next = line === '' ? word : line + ' ' + word;
      if (line !== '' && ctx.measureText(next).width > max) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const widths = lines.map((l) => ctx.measureText(l).width);
  const lineHeight = px * 1.2;
  return { lines, widths, px, lineHeight, width: Math.max(px * 0.5, ...widths), height: lineHeight * lines.length };
}

interface AnimState {
  alpha: number;
  dx: number;
  dy: number;
  scale: number;
  blur: number;
  chars: number; // share of characters visible
  words: number; // share of words visible
}

const easeOut = (u: number) => 1 - Math.pow(1 - u, 3);
const backOut = (u: number) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);

function applyAnim(s: AnimState, anim: TextAnim | undefined, u: number, W: number, H: number, entering: boolean) {
  if (!anim || anim === 'none' || u >= 1) return;
  u = clamp(u, 0, 1);
  const e = easeOut(u);
  switch (anim) {
    case 'fade': s.alpha *= u; break;
    case 'pop': s.alpha *= clamp(u * 2, 0, 1); s.scale *= Math.max(0.01, 0.4 + 0.6 * backOut(u)); break;
    case 'rise': s.alpha *= e; s.dy += (1 - e) * H * 0.08 * (entering ? 1 : -1); break;
    case 'slide': s.alpha *= e; s.dx += (1 - e) * W * 0.25 * (entering ? -1 : 1); break;
    case 'zoom': s.alpha *= e; s.scale *= 1 + (1 - e) * 0.8; break;
    case 'blur': s.alpha *= u; s.blur += (1 - e) * H * 0.025; break;
    case 'typewriter': s.chars = Math.min(s.chars, u); break;
    case 'words': s.words = Math.min(s.words, u); break;
  }
}

function rgba(hex: string, a: number) {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${a})`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

interface DrawOptions {
  /** Index of the word to paint in the highlight colour. */
  highlightWord?: number;
  highlight?: string;
}

/**
 * How much lower (in ems) colour emoji must be drawn to sit where the browser
 * puts them. The server's text engine places them higher; it sets this.
 */
let emojiShift = 0;
export const setEmojiShift = (v: number) => void (emojiShift = v);

const EMOJI = /((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:\p{Emoji_Modifier}|\uFE0F|\u20E3|\u200D\p{Extended_Pictographic}|\p{Regional_Indicator})*)/gu;

/** fillText or strokeText, moving emoji by the platform correction. */
function put(ctx: Ctx, method: 'fillText' | 'strokeText', text: string, x: number, y: number, px: number) {
  if (!emojiShift || !/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text)) return ctx[method](text, x, y);
  let done = '';
  text.split(EMOJI).forEach((run, i) => {
    if (run) ctx[method](run, x + ctx.measureText(done).width, y + (i % 2 ? emojiShift * px : 0));
    done += run;
  });
}

function drawBlock(ctx: Ctx, L: TextLayout, style: TextStyle & { color?: string }, st: AnimState, opts: DrawOptions) {
  const { px, lineHeight } = L;
  const align = style.align ?? 'center';
  const top = -L.height / 2;
  const lineX = (w: number) => (align === 'left' ? -L.width / 2 : align === 'right' ? L.width / 2 - w : -w / 2);
  ctx.font = fontCss(style.font, px);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  if (style.bg) {
    ctx.fillStyle = rgba(style.bg, style.bgOpacity ?? 0.75);
    const padX = px * 0.35;
    const padY = px * 0.08;
    roundRect(ctx, -L.width / 2 - padX, top - padY, L.width + padX * 2, L.height + padY * 2, px * 0.2);
    ctx.fill();
  }

  const totalChars = L.lines.reduce((n, l) => n + [...l].length, 0);
  const totalWords = L.lines.reduce((n, l) => n + l.split(' ').filter(Boolean).length, 0);
  let charsLeft = st.chars >= 1 ? Infinity : Math.floor(st.chars * totalChars + 1e-6);
  let wordsLeft = st.words >= 1 ? Infinity : Math.ceil(st.words * totalWords - 1e-6);
  let wordIndex = 0;
  const color = style.color ?? '#ffffff';
  const stroke = (style.strokeWidth ?? 0) * px;
  const shadow = style.shadow ?? 0;

  L.lines.forEach((line, i) => {
    const y = top + lineHeight * i + lineHeight / 2 + px * 0.36;
    let x = lineX(L.widths[i]);
    // Split into segments only when parts of the line differ.
    const perWord = opts.highlightWord !== undefined || wordsLeft !== Infinity;
    const parts: { text: string; color: string; x: number }[] = [];
    if (perWord) {
      let prefix = '';
      for (const word of line.split(' ')) {
        if (word !== '') {
          if (wordsLeft > 0) {
            parts.push({ text: word, color: wordIndex === opts.highlightWord ? (opts.highlight ?? color) : color, x: x + ctx.measureText(prefix).width });
          }
          wordsLeft--;
          wordIndex++;
        }
        prefix += word + ' ';
      }
    } else if (charsLeft !== Infinity) {
      const chars = [...line];
      const shown = chars.slice(0, Math.max(0, charsLeft)).join('');
      charsLeft -= chars.length;
      parts.push({ text: shown, color, x });
    } else parts.push({ text: line, color, x });

    for (const part of parts) {
      if (!part.text) continue;
      ctx.save();
      if (shadow > 0) {
        ctx.shadowColor = `rgba(0,0,0,${Math.min(1, shadow)})`;
        ctx.shadowBlur = px * 0.18;
        ctx.shadowOffsetY = px * 0.06;
      }
      if (stroke > 0) {
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        ctx.lineWidth = stroke * 2;
        ctx.strokeStyle = style.strokeColor ?? '#000000';
        put(ctx, 'strokeText', part.text, part.x, y, px);
        ctx.shadowColor = 'transparent';
      }
      ctx.fillStyle = part.color;
      put(ctx, 'fillText', part.text, part.x, y, px);
      ctx.restore();
    }
  });
}

function paint(
  ctx: Ctx, L: TextLayout, style: TextStyle & { color?: string }, st: AnimState,
  cx: number, cy: number, rotation: number, H: number, italic: boolean, opts: DrawOptions,
) {
  if (st.alpha <= 0.001) return;
  ctx.save();
  ctx.globalAlpha = clamp(st.alpha, 0, 1);
  if (st.blur > 0.3) ctx.filter = `blur(${st.blur.toFixed(2)}px)`;
  ctx.translate(cx + st.dx, cy + st.dy);
  if (rotation) ctx.rotate((rotation * Math.PI) / 180);
  if (st.scale !== 1) ctx.scale(st.scale, st.scale);
  if (italic) ctx.transform(1, 0, -0.2, 1, 0, 0);
  drawBlock(ctx, L, style, st, opts);
  ctx.restore();
}

const freshState = (alpha: number): AnimState => ({ alpha, dx: 0, dy: 0, scale: 1, blur: 0, chars: 1, words: 1 });

export function drawTitle(ctx: Ctx, title: Title, t: number, W: number, H: number) {
  if (!title.text) return;
  const L = layoutText(ctx, title.text, title, title.size, W, H);
  const st = freshState(title.opacity ?? 1);
  const span = title.end - title.start;
  const dur = Math.min(title.animDuration ?? 0.5, span / 2);
  if (dur > 0) {
    applyAnim(st, title.animIn, (t - title.start) / dur, W, H, true);
    applyAnim(st, title.animOut, (title.end - t) / dur, W, H, false);
  }
  paint(ctx, L, title, st, title.x * W, title.y * H, title.rotation ?? 0, H, !!title.italic, {});
}

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  font: 'montserrat', size: 0.052, color: '#ffffff', highlight: '#ffe14d', y: 0.84,
  mode: 'highlight', strokeColor: '#000000', strokeWidth: 0.09, shadow: 0, maxWidth: 0.84,
};

export function drawCaption(ctx: Ctx, caption: Caption, style: CaptionStyle, t: number, W: number, H: number) {
  const s = { ...DEFAULT_CAPTION_STYLE, ...style };
  const words = caption.words?.length ? caption.words : null;
  const list = caption.text.split(/\s+/).filter(Boolean);
  if (!list.length) return;
  // Which word is being spoken: use timings if the text still matches them.
  let index: number;
  if (words && words.length === list.length) {
    index = 0;
    while (index + 1 < words.length && t >= words[index + 1].s - 1e-6) index++;
  } else {
    index = Math.min(list.length - 1, Math.floor(((t - caption.start) / Math.max(1e-3, caption.end - caption.start)) * list.length));
  }
  const text = s.mode === 'word' ? list[Math.max(0, index)] : caption.text;
  const size = (s.size ?? 0.052) * (s.mode === 'word' ? 1.6 : 1);
  const L = layoutText(ctx, text, s, size, W, H);
  paint(ctx, L, s, freshState(1), 0.5 * W, (s.y ?? 0.84) * H, 0, H, !!s.italic,
    s.mode === 'highlight' ? { highlightWord: index, highlight: s.highlight } : {});
}

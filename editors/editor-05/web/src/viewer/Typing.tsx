import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Title } from '../../../shared/model/types.ts';
import type { LayerBox } from '../../../shared/render/compositor.ts';
import { finderOf } from '../engine/finder.ts';
import { cursor } from '../engine/index.ts';
import { entryOf, patchItem } from '../edit/model.ts';
import { cssFont, cssWeight, loadCssFont } from '../lib/fonts.ts';
import { edit, store, useEditor } from '../state/editor.ts';
import { localTime } from '../state/keys.ts';

const pen = document.createElement('canvas').getContext('2d')!;

/**
 * Typing directly in the picture. The renderer draws the letters; on top lies a
 * text field with the same font, size and line breaks that shows only the
 * cursor and the selection.
 */
export function Typing({ id, box, width, height }: { id: string; box: LayerBox | undefined; width: number; height: number }) {
  const entry = useEditor((s) => entryOf(s.doc, id));
  const title = entry?.item as Title | undefined;
  const field = useRef<HTMLTextAreaElement>(null);
  const [fonts, setFonts] = useState(0);
  const font = title?.font;
  useEffect(() => { void loadCssFont(font).then(() => setFonts((n) => n + 1)); }, [font]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.select();
  }, []);

  const pose = title && entry ? finderOf().pose(title, localTime(entry), cursor.value, finderOf().levelOf(id)).pose : null;
  const size = title && pose ? title.size * height * pose.scale : 0;
  const pitch = size * (title?.leading ?? 1.2);
  const shift = useMemo(() => {
    if (!title || size <= 0) return 0;
    pen.font = `${title.italic ? 'italic ' : ''}${cssWeight(font, title.weight)} 200px ${cssFont(font)}`;
    const m = pen.measureText('H');
    // The renderer centres capital letters in the line, the browser the whole font.
    return ((m.actualBoundingBoxAscent - (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent)) / 2 / 200) * size;
  }, [title, font, size, fonts]);

  if (!title || !pose || entry?.list !== 'titles') return null;
  const align = title.align ?? 'center';
  const rows = Math.max(1, title.text.split('\n').length);
  const wrap = title.boxWidth ? title.boxWidth * width * pose.scale : null;
  const pad = (title.box?.padX ?? 0) * 2 * size;
  const block = box ? Math.max(size * 0.3, box.w * width - pad) : size * 0.3;
  const wide = wrap ?? block + size * 3;
  const tall = box ? Math.max(pitch * rows, box.h * height - (title.box?.padY ?? 0) * 2 * size) : pitch * rows;
  // Left and right aligned lines start at the edge of the block, whose middle is the title's place.
  const centre = title.anchor && box ? { x: box.cx, y: box.cy } : pose;
  const left = align === 'left' ? -block / 2 : align === 'right' ? block / 2 - wide : -wide / 2;
  return (
    <div className="typing" style={{ left: centre.x * width, top: centre.y * height, transform: pose.rotation ? `rotate(${pose.rotation}deg)` : undefined }} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <span className="frame" style={{ left: -block / 2 - 8 - pad / 2, top: -tall / 2 - 6, width: block + 16 + pad, height: tall + 12 }} />
      <textarea
        ref={field} aria-label="Text of the title" spellCheck={false} value={title.text} rows={rows}
        style={{
          left, top: -tall / 2 + shift, width: wide, height: tall + pitch * 0.4, fontFamily: `${cssFont(font)}, "Noto Sans"`, fontSize: size, lineHeight: `${pitch}px`, fontWeight: cssWeight(font, title.weight), fontStyle: title.italic ? 'italic' : 'normal',
          letterSpacing: (title.tracking ?? 0) * size, textAlign: align, textTransform: title.upper ? 'uppercase' : 'none', whiteSpace: wrap ? 'pre-wrap' : 'pre', caretColor: 'var(--accent)',
        }}
        onChange={(e) => { const text = e.target.value; edit('Type', (p) => patchItem(p, id, { text }), { key: `type:${id}` }); }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); store.set({ typing: null }); }
        }}
        onBlur={(e) => { if (!(e.relatedTarget as Element | null)?.closest?.('.inspector')) store.set((s) => (s.typing === id ? { typing: null } : {})); }}
      />
    </div>
  );
}

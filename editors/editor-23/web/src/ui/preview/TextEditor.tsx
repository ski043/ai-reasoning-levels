// Typing a title right on the picture.
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useEditor } from '../../state/store.ts';
import { layoutText } from '../../../../shared/raster.ts';
import { titleMetrics } from '../../../../shared/plan.ts';
import { fontDef, fontString } from '../../../../shared/fonts.ts';
import type { Project } from '../../../../shared/types.ts';
import { measureCtx } from '../draw.ts';
import { splitColor } from '../common/ColorField.tsx';
import { hasMod } from '../platform.ts';
import { useUi } from '../uiStore.ts';
import { startTextEditing, usePicture } from './Overlay.tsx';

/** a sticker is a title that is only pictures: there is no placeholder to type over */
const isSticker = (text: string) => /\p{Extended_Pictographic}/u.test(text) && !/[\p{L}\p{N}]/u.test(text);

/**
 * A title that was just added, by whatever route (a preset, the T key, a drop, the search),
 * is typed into right away, so that the next keys are never taken as editing shortcuts.
 */
function useTypeNewTitles() {
  useEffect(() => {
    let projectId: string | undefined;
    const seen = new Set<string>();
    const note = (p: Project) => {
      for (const t of p.titles) seen.add(t.id);
    };
    const start = useEditor.getState().project;
    if (start) {
      projectId = start.id;
      note(start);
    }
    return useEditor.subscribe((s) => {
      const p = s.project;
      if (!p) return;
      if (p.id !== projectId) {
        projectId = p.id;
        seen.clear();
        return note(p);
      }
      const added = p.titles.filter((t) => !seen.has(t.id));
      if (!added.length) return;
      note(p);
      // pasted and duplicated titles come with their text: only a new one is typed into
      if (added.length !== 1 || s.past.at(-1)?.label !== 'Add title' || isSticker(added[0].text)) return;
      const { id } = added[0];
      queueMicrotask(() => startTextEditing(id));
    });
  }, []);
}

/** the same faces, in the same order, as the picture is drawn with */
function familiesOf(font: string, text: string): string {
  const css = fontString(font, 1, text);
  return css.slice(css.indexOf('px ') + 3);
}

export function TextEditor({ width }: { width: number }) {
  useTypeNewTitles();
  const id = useUi((s) => s.textEditing);
  const { project, plan, boxes } = usePicture();
  const area = useRef<HTMLTextAreaElement>(null);
  /** the title whose text has been selected for typing */
  const selected = useRef<string | null>(null);
  const title = project?.titles.find((t) => t.id === id);
  const box = boxes.find((b) => b.id === id);
  const selection = useEditor((s) => s.selection);

  useLayoutEffect(() => {
    if (!id) {
      selected.current = null;
      return;
    }
    const node = area.current;
    // once per title: selecting again while typing would let the next key replace everything
    if (!node || selected.current === id) return;
    selected.current = id;
    node.focus({ preventScroll: true });
    node.select();
  });

  const finish = () => {
    if (!useUi.getState().textEditing) return;
    useUi.getState().set({ textEditing: null });
    const { apply, endGesture, project } = useEditor.getState();
    const t = project?.titles.find((x) => x.id === id);
    if (t && !t.text.trim()) apply('Delete empty title', (d) => void (d.titles = d.titles.filter((x) => x.id !== id)));
    endGesture();
  };

  // selecting something else, or deleting the title, ends the typing
  useEffect(() => {
    if (id && (!title || !selection.includes(id))) finish();
  }, [selection, !!title]);

  if (!id || !title || !plan || !project) return null;
  const k = width / plan.width;
  const { style, px, maxWidth } = titleMetrics(title, project);
  const layout = layoutText(measureCtx(), title.text || ' ', style, px, maxWidth);
  const scale = (plan.height / project.height) * k * (box?.scale ?? 1);
  // the size the picture is drawn at: smaller than asked for where a word would not fit
  const size = layout.px * scale;
  const wrapped = layout.lines.length > title.text.split('\n').length;
  const fill = splitColor(title.color);
  const color = fill.alpha < 0.3 ? (title.stroke?.color ?? '#ffffff') : fill.hex;
  const luminance = (() => {
    const n = parseInt(splitColor(color).hex.slice(1), 16);
    return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  })();
  const plate = title.box && title.box.opacity > 0.4 ? title.box.color : luminance > 0.35 ? '#0c0d10' : '#f4f4f6';
  const x = box ? box.cx * k : title.x * width;
  const y = box ? box.cy * k : title.y * plan.height * k;
  return (
    <textarea
      ref={area}
      className={`title-editor${wrapped ? ' wrapped' : ''}`}
      aria-label="Title text"
      spellCheck={false}
      value={title.text}
      rows={title.text.split('\n').length}
      style={{
        left: x,
        top: y,
        transform: `translate(-50%, -50%) rotate(${box?.rotation ?? 0}deg)`,
        fontFamily: familiesOf(style.font, style.uppercase ? title.text.toUpperCase() : title.text),
        fontWeight: fontDef(style.font).weight,
        fontSize: size,
        lineHeight: `${size * (title.lineHeight ?? 1.2)}px`,
        letterSpacing: (title.letterSpacing ?? 0) * size,
        textTransform: title.uppercase ? 'uppercase' : 'none',
        textAlign: title.align ?? 'center',
        width: wrapped ? maxWidth * scale + 16 : undefined,
        color,
        caretColor: color,
        background: splitColor(plate).hex + 'eb',
      }}
      onChange={(e) =>
        useEditor.getState().apply(
          'Edit text',
          (d) => {
            const t = d.titles.find((t) => t.id === id);
            if (t) t.text = e.target.value;
          },
          'text:' + id,
        )
      }
      onBlur={(e) => {
        // the window losing the keyboard is not the user leaving the text
        if (document.activeElement !== e.currentTarget) finish();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        const key = e.key.toLowerCase();
        // the editor's own history, so that undo also takes back a title added by mistake
        if (hasMod(e) && !e.altKey && (key === 'z' || key === 'y')) {
          e.preventDefault();
          const { undo, redo } = useEditor.getState();
          if (key === 'y' || e.shiftKey) redo();
          else undo();
        } else if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          // back to the picture, so that the arrow keys nudge the title
          const stage = e.currentTarget.closest<HTMLElement>('.preview-stage');
          e.currentTarget.blur();
          stage?.focus({ preventScroll: true });
        }
      }}
    />
  );
}

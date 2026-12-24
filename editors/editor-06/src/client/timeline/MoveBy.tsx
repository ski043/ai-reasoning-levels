import { useEffect, useState } from 'react';
import { nudgeSelection } from '../edit/actions';
import { edgeTime, findItem } from '../edit/ops';
import { getPrimaryItem, getProject, setUi, useEditor } from '../state/store';
import { clamp, formatSpan, ignoresShortcuts, readTime, TextField } from '../ui';
import { takeKeyboard } from './elements';
import { currentLayout } from './layout';
import { isDragging } from './session';
import { HEAD, RULER, view } from './view';
import css from './Timeline.module.css';

/** What a typed time would move: the selected edge or cut, or else the selected items. */
export const canMoveBy = (): boolean => { const { edge, ids } = useEditor.getState().selection; return !!edge || ids.length > 0; };

let open: (text: string) => void = () => {};
export const askMoveBy = (): void => open('+');

/** ms in which the first digit has to follow the sign. */
const SOON = 1500;
/**
 * "+2" moves what is selected by two seconds, "+12f" by twelve frames. The signs alone zoom, and digits alone open
 * panels; so when a digit follows a sign the zoom is taken back and the time begins.
 */
function watchTyping(): () => void {
  let sign: { text: string; at: number; zoom: number; left: number } | null = null;
  const onKey = (e: KeyboardEvent) => {
    if (/^(Shift|Alt|Meta|Control|CapsLock)$/.test(e.key)) return;
    const before = sign;
    sign = null;
    if (e.metaKey || e.ctrlKey || e.altKey || isDragging() || !canMoveBy() || ignoresShortcuts(e)) return;
    if (e.key === '+' || e.key === '-') { if (!e.repeat) sign = { text: e.key, at: performance.now(), zoom: view.pps, left: view.left }; return; }
    if (!before || !/^\d$/.test(e.key) || performance.now() - before.at > SOON) return;
    e.preventDefault();
    e.stopPropagation();
    setUi({ zoom: before.zoom });
    view.scrollTo(before.left);
    open(before.text + e.key);
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}

const WIDTH = 176;
/** Above what is going to move, in pixels from the corner of the tracks. */
function place(): { left: number; top: number } {
  const p = getProject()!, { edge } = useEditor.getState().selection, x = edge ? findItem(p, edge.id) : getPrimaryItem();
  const t = (edge ? edgeTime(p, edge) : x?.start) ?? 0, row = currentLayout()?.rows.find((r) => r.key === x?.track);
  return { left: HEAD + clamp(view.xOf(t) - WIDTH / 2, 4, Math.max(4, view.width - WIDTH - 4)), top: RULER + clamp((row?.top ?? 0) - view.top - 34, 4, Math.max(4, view.height - 32)) };
}

/** A small field for the time, next to the edge or item. What it means so far stands behind it, with the unit. */
export function MoveBy() {
  const [text, setText] = useState<string | null>(null), [at, setAt] = useState({ left: 0, top: 0 });
  useEffect(() => {
    open = (next) => { setAt(place()); setText(next); };
    const stop = watchTyping();
    return () => { open = () => {}; stop(); };
  }, []);
  if (text === null) return null;
  const { fps } = getProject()!, frames = readTime(text, fps)?.frames ?? null;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key !== 'Enter' && e.key !== 'Escape') || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter' && frames === null) return;
    if (e.key === 'Enter' && frames) nudgeSelection(frames);
    setText(null);
    takeKeyboard();
  };
  return (
    <div className={css.moveBy} style={{ ...at, width: WIDTH }}>
      <TextField
        label="Move by: seconds, or 12f for frames" prefix="Move by" suffix={frames === null ? 's or f' : formatSpan(frames, fps)} data-holds-escape
        value={text} invalid={frames === null && /\d/.test(text)} onChange={setText} onKeyDown={onKeyDown} onBlur={() => setText(null)}
        autoFocus onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
      />
    </div>
  );
}

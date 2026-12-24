import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref } from 'react';
import { frameToTime } from '@shared/timing';
import { playRange, seekTo } from '../edit/actions';
import { player } from '../engine/player';
import { setRange, useEditor } from '../state/store';
import { cx, formatDuration, openMenu, startDrag, VirtualList, type MenuEntry, type VirtualHandle } from '../ui';
import type { Analysis } from './analysis';
import { cutsFor, type Pause, type WordSpan } from './cut';
import type { HeardWord } from './heard';
import { layText, rowOf, textOf, wordAt, wordBeside, wordNow, type TextRow } from './lines';
import { pauseLength } from './words';
import css from './TranscriptText.module.css';

const ROW = 22;
/** Pixels around the length of a pause in the text. */
const MARK = 14;

/** `anchor`: where it began. `head`: the end that moves, and the word with the cursor. */
export interface TextSelection { anchor: number; head: number; /** Chosen on purpose, not only the place of the cursor. */ wide: boolean }
export const spanOfSelection = (s: TextSelection): WordSpan => ({ from: Math.min(s.anchor, s.head), to: Math.max(s.anchor, s.head) });

export interface TextHandle { show(word: number): void; focus(): void }
export interface TranscriptTextProps {
  data: Analysis;
  fps: number;
  selection: TextSelection | null;
  onSelect(next: TextSelection | null): void;
  onCut(span: WordSpan, copy?: boolean): void;
  onPause(pause: Pause, e: MouseEvent): void;
  /** Places that were searched for, and the one that is looked at. */
  hits: readonly WordSpan[];
  hit: number;
  ref?: Ref<TextHandle>;
}

/** The text of the video: click to go there, choose words to cut them out. */
export function TranscriptText({ data, fps, selection, onSelect, onCut, onPause, hits, hit, ref }: TranscriptTextProps) {
  const { words, fillers, tries } = data, box = useRef<HTMLDivElement>(null), list = useRef<VirtualHandle>(null);
  const pauseAt = useMemo(() => new Map(data.pauses.map((x) => [x.at, x])), [data.pauses]);
  const rows = useRows(box, words, pauseAt), marks = useMarks(words.length, fillers, tries, hits, hit);
  const live = useRef(rows);
  live.current = rows;

  const show = useCallback((word: number, below = 0) => {
    const at = rowOf(live.current, word), last = live.current.length - 1;
    if (below) list.current?.scrollToIndex(Math.min(last, at + below));
    list.current?.scrollToIndex(live.current[at - 1]?.kind === 'time' ? at - 1 : at);
    list.current?.scrollToIndex(at);
  }, []);
  useImperativeHandle(ref, () => ({ show: (word) => show(word, 3), focus: () => box.current?.focus({ preventScroll: true }) }), [show]);
  const said = useFollow(box, words, fps, show);
  useRangeOfSelection(data, selection);

  const span = selection && spanOfSelection(selection);
  const choose = (anchor: number, head: number, wide: boolean) => { onSelect({ anchor, head, wide }); show(head); };
  const moveTo = (word: number, extend: boolean) => {
    const to = Math.max(0, Math.min(words.length - 1, word));
    if (extend) { choose(selection?.anchor ?? to, to, true); return; }
    choose(to, to, false);
    seekTo(words[to].start);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const now = selection?.head ?? Math.max(0, wordNow(words, player.state.frame / fps)), mod = e.metaKey || e.ctrlKey;
    const page = Math.max(1, Math.floor((box.current?.clientHeight ?? ROW) / ROW) - 2), leap = (n: number, by: 1 | -1) => { let at = now; for (let i = 0; i < n; i++) at = wordBeside(rows, at, by); return at; };
    const line = rows[rowOf(rows, now)];
    const act: Record<string, (() => void) | false> = {
      ArrowLeft: () => moveTo(now - (selection ? 1 : 0), e.shiftKey), ArrowRight: () => moveTo(now + (selection ? 1 : 0), e.shiftKey),
      ArrowUp: () => moveTo(leap(1, -1), e.shiftKey), ArrowDown: () => moveTo(leap(1, 1), e.shiftKey),
      PageUp: () => moveTo(leap(page, -1), e.shiftKey), PageDown: () => moveTo(leap(page, 1), e.shiftKey),
      Home: () => moveTo(mod || line.kind === 'time' ? 0 : line.from, e.shiftKey), End: () => moveTo(mod || line.kind === 'time' ? words.length - 1 : line.to - 1, e.shiftKey),
      Backspace: !!span && !mod && (() => onCut(span)), Delete: !!span && !mod && (() => onCut(span)),
      a: mod && (() => onSelect({ anchor: 0, head: words.length - 1, wide: true })),
      Escape: !!selection && (() => onSelect(null)),
      Enter: !!selection?.wide && playRange,
    };
    const run = (e.altKey || (mod && /^Arrow|^Page/.test(e.key))) ? false : act[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  const onCopy = (e: ClipboardEvent) => {
    if (!span) return;
    e.preventDefault();
    e.stopPropagation();
    e.clipboardData.setData('text/plain', textOf(words, span.from, span.to));
    if (e.type === 'cut') onCut(span);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const pause = (e.target as Element).closest<HTMLElement>('[data-pause]'), at = pointedWord(e, live.current);
    if (e.button !== 0 || pause || at === null) return;
    if (e.shiftKey) { choose(selection?.anchor ?? at, at, true); return; }
    let anchor = at, reached = at;
    onSelect({ anchor: at, head: at, wide: e.detail > 1 });
    seekTo(words[at].start);
    const crawl = scrollAtEdges(box.current!, (x, y) => reach(x, y));
    const reach = (x: number, y: number) => {
      const next = pointedWord({ clientX: x, clientY: y, target: document.elementFromPoint(x, y) }, live.current, box.current!);
      if (next === null || next === reached) return;
      reached = next;
      onSelect({ anchor, head: next, wide: true });
    };
    startDrag(e, { threshold: 3, cursor: 'text', onMove: (m) => { reach(m.clientX, m.clientY); crawl.at(m.clientX, m.clientY); }, onEnd: crawl.stop, onCancel: () => { crawl.stop(); anchor = at; onSelect({ anchor: at, head: at, wide: false }); } });
  };
  const onContextMenu = (e: MouseEvent) => {
    const at = pointedWord(e, rows);
    if (at === null) return;
    const inside = span && at >= span.from && at <= span.to, picked = inside ? span : { from: at, to: at };
    if (!inside) { onSelect({ anchor: at, head: at, wide: false }); seekTo(words[at].start); }
    const one = picked.from === picked.to, items: MenuEntry[] = [
      { label: one ? 'Cut this word' : 'Cut these words', shortcut: 'Backspace', danger: true, onSelect: () => onCut(picked) },
      { label: 'Copy the text', shortcut: 'Mod+C', onSelect: () => { void navigator.clipboard?.writeText(textOf(words, picked.from, picked.to)); } },
      inside && selection?.wide && { label: 'Play this part', shortcut: 'Enter', onSelect: playRange },
    ];
    openMenu(e, items, 'Words');
  };

  return (
    <div
      ref={box} className={css.text} tabIndex={0} role="application" aria-label="Transcript" aria-describedby="transcript-keys"
      onKeyDown={onKeyDown} onCopy={onCopy} onCut={onCopy} onPointerDown={onPointerDown} onContextMenu={onContextMenu}
    >
      <style ref={said} />
      <p id="transcript-keys" className={css.unseen}>Arrow keys move from word to word, with Shift they choose words, Delete cuts them out of the video.</p>
      <p className={css.unseen} role="status">{span ? (selection!.wide ? `${span.to - span.from + 1} words chosen, up to ${words[selection!.head]?.text}` : words[selection!.head]?.text) : ''}</p>
      <VirtualList
        ref={list} label="Text" className={css.scroller} items={rows} keyOf={keyOf} itemHeight={ROW}
        render={(row) => (row.kind === 'time'
          ? <Time time={words[row.at]?.start ?? 0} />
          : <Line key={row.from} words={words} from={row.from} to={row.to} pauses={pauseAt} marks={marks} onPause={onPause}
              a={span ? Math.max(span.from, row.from) : -1} b={span ? Math.min(span.to, row.to - 1) : -2} wide={!!selection?.wide} />)}
      />
    </div>
  );
}

const keyOf = (r: TextRow) => (r.kind === 'time' ? `t${r.at}` : `l${r.from}`);

const Time = memo(function Time({ time }: { time: number }) { return <span className={css.time}>{formatDuration(time)}</span>; });

interface LineProps { words: readonly HeardWord[]; from: number; to: number; pauses: ReadonlyMap<number, Pause>; marks: Marks; onPause(pause: Pause, e: MouseEvent): void; /** Chosen words in this line. */ a: number; b: number; wide: boolean }
const Line = memo(function Line({ words, from, to, pauses, marks, onPause, a, b, wide }: LineProps) {
  const out = [];
  for (let i = from; i < Math.min(to, words.length); i++) {
    const pause = pauses.get(i), mark = marks[i], chosen = i >= a && i <= b;
    if (pause) out.push(
      <button key={`p${i}`} type="button" tabIndex={-1} data-pause={i} className={cx(css.pause, chosen && i > a && wide && css.chosen)} aria-label={`Pause of ${pauseLength(pause.length)}`} title="Pause. Click to shorten it." onClick={(e) => onPause(pause, e)}>{pauseLength(pause.length)}</button>,
    );
    out.push(<span key={i} data-w={i} className={cx(css.word, !!(mark & FILLER) && css.filler, !!(mark & TRY) && css.again, !!(mark & HIT) && css.hit, !!(mark & HERE) && css.here, chosen && (wide ? css.chosen : css.cursor))}>{words[i].text}{i < to - 1 ? ' ' : ''}</span>);
  }
  return <p className={css.line} data-from={from}>{out}</p>;
});

// ---------------------------------------------------------------- marks, lines

const FILLER = 1, TRY = 2, HIT = 4, HERE = 8;
type Marks = Uint8Array;
function useMarks(count: number, fillers: Analysis['fillers'], tries: Analysis['tries'], hits: readonly WordSpan[], hit: number): Marks {
  return useMemo(() => {
    const out = new Uint8Array(count), set = (s: WordSpan | undefined, bit: number) => { if (s) for (let i = s.from; i <= s.to; i++) out[i] |= bit; };
    for (const f of fillers) if (f.sound) set(f, FILLER);
    for (const t of tries) if (t.sure) set(t, TRY);
    for (const h of hits) set(h, HIT);
    set(hits[hit], HERE);
    return out;
  }, [count, fillers, tries, hits, hit]);
}

/** The words in lines that fit the panel. Only a change of the words, the width or the font lays them out anew. */
function useRows(box: { current: HTMLDivElement | null }, words: readonly HeardWord[], pauses: ReadonlyMap<number, Pause>): TextRow[] {
  const [width, setWidth] = useState(0), [font, setFont] = useState('');
  useLayoutEffect(() => {
    const el = box.current!, measure = () => { const s = getComputedStyle(el), side = parseFloat(getComputedStyle(el).getPropertyValue('--side')); setWidth(Math.floor(el.clientWidth - 2 * side - 12)); setFont(`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    let gone = false;
    // Before the font is there, words have other widths.
    void document.fonts.ready.then(() => { if (!gone) { widths.clear(); setFont((f) => `${f} `); } });
    return () => { gone = true; watch.disconnect(); };
  }, [box]);
  return useMemo(() => (width > 0 ? layText(words, pauses, { width, mark: MARK, text: (s) => widthOf(s, font.trim()) }) : []), [words, pauses, width, font]);
}
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;
function widthOf(text: string, font: string): number {
  const key = `${font}|${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d')!;
    if (pen.font !== font) pen.font = font;
    w = pen.measureText(text).width;
    widths.set(key, w);
  }
  return w;
}

// ---------------------------------------------------------------- pointer

/** The word under or nearest to the pointer. */
function pointedWord(e: { clientX: number; clientY: number; target: EventTarget | Element | null }, rows: readonly TextRow[], box?: HTMLElement): number | null {
  const own = (e.target as Element | null)?.closest?.<HTMLElement>('[data-w]');
  if (own && (!box || box.contains(own))) return Number(own.dataset.w);
  const lines = [...(box ?? (e.target as Element).closest('[role="application"]'))?.querySelectorAll<HTMLElement>('[data-from]') ?? []];
  const line = lines.find((l) => { const r = l.getBoundingClientRect(); return e.clientY >= r.top && e.clientY < r.bottom; });
  if (!line) return null;
  const row = rows[rowOf(rows, Number(line.dataset.from))];
  return row?.kind === 'line' ? wordAt(row, e.clientX - line.getBoundingClientRect().left) : null;
}

/** Scrolls on while the pointer is held above or below the text. */
function scrollAtEdges(box: HTMLElement, reach: (x: number, y: number) => void): { at(x: number, y: number): void; stop(): void } {
  const scroller = box.querySelector<HTMLElement>('[role="list"]')!.parentElement!;
  let raf = 0, by = 0, place = { x: 0, y: 0 };
  const step = () => {
    if (!by) { raf = 0; return; }
    scroller.scrollTop += by;
    const r = scroller.getBoundingClientRect();
    reach(place.x, Math.min(r.bottom - 4, Math.max(r.top + 4, place.y)));
    raf = requestAnimationFrame(step);
  };
  return {
    at(x, y) {
      const r = scroller.getBoundingClientRect();
      place = { x, y };
      by = Math.max(-24, Math.min(24, (y < r.top ? y - r.top : y > r.bottom ? y - r.bottom : 0) / 3));
      if (by && !raf) raf = requestAnimationFrame(step);
    },
    stop() { by = 0; cancelAnimationFrame(raf); },
  };
}

// ---------------------------------------------------------------- player and timeline

/** People who scroll themselves are left alone for so long. */
const PATIENCE = 4000;
/** A word stays marked for a moment after it is said, so that the mark does not flicker. */
const HOLD = 0.25;
/** Marks the word that is being said. A style sheet of one rule does that without drawing the text again. */
function useFollow(box: { current: HTMLDivElement | null }, words: readonly HeardWord[], fps: number, show: (word: number, below?: number) => void) {
  const sheet = useRef<HTMLStyleElement>(null), touched = useRef(-Infinity);
  useEffect(() => {
    const touch = () => { touched.current = performance.now(); }, el = box.current!;
    el.addEventListener('wheel', touch, { passive: true });
    return () => el.removeEventListener('wheel', touch);
  }, [box]);
  useEffect(() => {
    let now = -2, playing = false;
    const mark = () => {
      const time = frameToTime(player.state.frame + 0.5, fps), at = wordNow(words, time), word = at >= 0 && time < words[at].end + HOLD ? at : -1;
      if (word === now && playing === player.state.playing) return;
      now = word;
      playing = player.state.playing;
      sheet.current!.textContent = word < 0 ? '' : `[data-w="${word}"] { ${playing ? 'color: var(--on-signal); background: var(--signal)' : 'box-shadow: inset 0 -2px 0 var(--signal)'}; }`;
      if (word >= 0 && playing && performance.now() - touched.current > PATIENCE) show(word, 3);
    };
    mark();
    return player.subscribe(mark);
  }, [words, fps, show]);
  return sheet;
}

/** Chosen words are the range on the timeline: exactly what would be cut. */
function useRangeOfSelection(data: Analysis, selection: TextSelection | null): void {
  const own = useRef<{ start: number; end: number } | null>(null);
  useEffect(() => {
    const place = selection?.wide ? data.place() : null, cut = place && selection ? cutsFor(place, [spanOfSelection(selection)])[0] : null;
    if (cut) { setRange({ start: cut.start, end: cut.end }); own.current = useEditor.getState().range; } else letGo();
  }, [data, selection]);
  const letGo = () => { if (own.current && useEditor.getState().range === own.current) setRange(null); own.current = null; };
  useEffect(() => letGo, []);
}

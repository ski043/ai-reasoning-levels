import { Captions, ChevronDown, ChevronUp, Download, Ellipsis, FileUp, Languages, LoaderCircle, Plus, Scissors, Search, Sparkles, Trash2, X } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { api } from '../../api.ts';
import { overlayOpen } from '../../shortcuts.ts';
import { dismissCaptions, footageEnd } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipEnd } from '../../../../shared/timeline.ts';
import type { Caption, ProjectData } from '../../../../shared/types.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { openMenu } from '../common/Menu.tsx';
import { Modal } from '../common/Modal.tsx';
import { Segmented, Select, Toggle } from '../common/fields.tsx';
import { Slider, secs } from '../common/Slider.tsx';
import { rangesLength, normalizeRanges, swallowSlivers } from '../cut.ts';
import { clock, plural } from '../format.ts';
import { DEL, hasMod } from '../platform.ts';
import { loadPref, savePref } from '../prefs.ts';
import { downloadBlob, importSrtFile, safeFileName, toSrt } from '../srt.ts';
import { pickFiles } from '../upload.ts';
import { CAPTION_PRESETS } from './captionPresets.ts';
import {
  FILLERS, LANGUAGES, addCaptionAt, allWords, autoCaption, cancelCaptions, cutFromVideo, findFillers, mergeWithNext,
  retype, speechSources, useCaptionJob, wordPauses, wordRanges,
} from './captions.ts';
import { findPhrase, speechTokens, tokenRanges } from './transcript.ts';
import type { Token } from './transcript.ts';
import { CaptionThumb } from './CaptionThumb.tsx';
import { useHover } from './TitleThumb.tsx';
import { liftLowTitles } from './titlePlace.ts';

let systemInfo: Promise<{ captions: boolean }> | null = null;
function useCaptionSupport(): boolean | null {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    systemInfo ??= api.system();
    systemInfo.then((s) => setOk(s.captions)).catch(() => {
      systemInfo = null;
      setOk(false);
    });
  }, []);
  return ok;
}

/** runs automatic captions, asking first when there are captions to replace */
async function makeCaptions(has: boolean): Promise<void> {
  if (has && !(await confirmDialog({ title: 'Make new captions?', message: 'The captions you have now, and your corrections to them, are replaced.', confirm: 'Replace captions' }))) return;
  await autoCaption(loadPref('captionLanguage', 'auto'));
}

/** how captions are made automatically; once there are some, this moves into the menu */
function Generate({ has }: { has: boolean }) {
  const support = useCaptionSupport();
  const job = useCaptionJob();
  const [language, setLanguage] = useState(() => loadPref('captionLanguage', 'auto'));
  const listenable = useEditor((s) => !!s.project && speechSources(s.project, s.media).length > 0);

  if (job.running) {
    return (
      <div className="caption-generate">
        <p className="job-line">
          <LoaderCircle size={14} className="spin" /> <span>{job.stage}</span>
        </p>
        <progress max={1} value={job.progress} />
        <button className="btn" onClick={cancelCaptions}>
          Stop
        </button>
      </div>
    );
  }
  if (has) return null;
  if (support === false) {
    return (
      <div className="notice">
        <strong>Automatic captions are not available here</strong>
        <p>The offline speech model is not installed on this computer. Running ./setup.sh with an internet connection once downloads it.</p>
        <p>You can still write captions by hand or import an .srt file.</p>
      </div>
    );
  }
  return (
    <div className="caption-generate">
      <Select label="Spoken language" value={language} options={LANGUAGES} onChange={(v) => (setLanguage(v), savePref('captionLanguage', v))} />
      <button className="btn large wide-button primary" disabled={!listenable || support === null} onClick={() => void makeCaptions(false)}>
        <Sparkles size={15} /> Caption automatically
      </button>
      {!listenable && <p className="hint">Add a video with sound, or record a voice-over, and it can be captioned.</p>}
      {listenable && <p className="hint">Listens to your video on this computer. Nothing is uploaded to the internet.</p>}
    </div>
  );
}

function StyleCard({ id, name, style }: (typeof CAPTION_PRESETS)[number]) {
  const { hover, bind } = useHover();
  const on = useEditor((s) => {
    const c = s.project?.captionStyle;
    return c ? c.font === style.font && c.mode === style.mode && c.highlight === style.highlight && !!c.box === !!style.box : id === 'highlight';
  });
  return (
    <button className={`preset-card${on ? ' on' : ''}`} onClick={() =>
      useEditor.getState().apply('Caption style', (d) => {
        d.captionStyle = structuredClone(style);
        liftLowTitles(d);
      })
    } {...bind}>
      <div className="preset-thumb caption">
        <CaptionThumb style={style} playing={hover} />
      </div>
      <span className="preset-name">{name}</span>
    </button>
  );
}

function Row({ caption, active, selected, write, onWriting }: { caption: Caption; active: boolean; selected: boolean; write: boolean; onWriting(): void }) {
  const [text, setText] = useState<string | null>(null);
  const ref = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const playing = useEditor((s) => s.playing);
  // a caption just added by hand is ready to be typed over
  useEffect(() => {
    if (!write) return;
    input.current?.focus();
    input.current?.select();
    ref.current?.scrollIntoView({ block: 'nearest' });
    onWriting();
  }, [write]);
  useEffect(() => {
    if (active && playing) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [active, playing]);
  const go = () => {
    const s = useEditor.getState();
    s.select([caption.id]);
    s.seek(caption.start);
  };
  const drop = (d: ProjectData) => {
    dismissCaptions(d, [caption.id]);
    d.captions = d.captions!.filter((c) => c.id !== caption.id);
  };
  const remove = () => useEditor.getState().apply('Delete caption', drop);
  return (
    <li ref={ref} className={`${active ? 'active' : ''}${selected ? ' selected' : ''}`}>
      <button className="caption-time" onClick={go} data-tip="Go to this caption">
        {clock(caption.start)}
      </button>
      <textarea
        ref={input}
        rows={1}
        aria-label={`Caption at ${clock(caption.start)}`}
        value={text ?? caption.text}
        onFocus={go}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text !== null && text.trim() !== caption.text) {
            useEditor.getState().apply('Edit caption', (d) => {
              const c = d.captions?.find((c) => c.id === caption.id);
              if (!c) return;
              if (!text.trim()) drop(d);
              else retype(c, text.trim().replace(/\s+/g, ' '));
            });
          }
          setText(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
      />
      <button
        className="btn ghost icon small"
        aria-label="Caption actions"
        onClick={(e) =>
          openMenu(
            e.currentTarget,
            [
              { label: 'Join with the next one', onClick: () => mergeWithNext(caption.id) },
              { label: 'Delete', danger: true, onClick: remove },
            ],
            'right',
          )
        }
      >
        <Ellipsis size={13} />
      </button>
    </li>
  );
}

function List({ captions, write, onWriting }: { captions: Caption[]; write: string | null; onWriting(): void }) {
  const active = useEditor((s) => captions.find((c) => s.playhead >= c.start - 1e-4 && s.playhead < c.end - 1e-4)?.id ?? null);
  const selection = useEditor((s) => s.selection);
  return (
    <ol className="caption-list">
      {captions.map((c) => (
        <Row key={c.id} caption={c} active={c.id === active} selected={selection.includes(c.id)} write={c.id === write} onWriting={onWriting} />
      ))}
    </ol>
  );
}

interface ParagraphProps {
  tokens: Token[];
  from: number;
  to: number;
  /** selected tokens, current word and current match; -1 when not in this paragraph */
  selFrom: number;
  selTo: number;
  current: number;
  hits: Set<number>;
  hitFrom: number;
  hitTo: number;
  onDown(i: number, e: ReactPointerEvent): void;
  onEnter(i: number, e: ReactPointerEvent): void;
}

const Paragraph = memo(function Paragraph(p: ParagraphProps) {
  const items = [];
  for (let i = p.from; i <= p.to; i++) {
    const t = p.tokens[i];
    const chosen = i >= p.selFrom && i <= p.selTo;
    const pause = t.word === undefined;
    const length = t.end - t.start;
    const cls = [
      pause ? 'pause' : '', chosen ? 'chosen' : '', i === p.current ? 'current' : '',
      p.hits.has(i) ? 'hit' : '', i >= p.hitFrom && i <= p.hitTo ? 'on' : '',
    ].filter(Boolean).join(' ');
    items.push(
      <span
        key={i}
        data-t={i}
        role="option"
        aria-selected={chosen}
        aria-label={pause ? `Pause of ${length.toFixed(1)} seconds` : undefined}
        className={cls}
        onPointerDown={(e) => p.onDown(i, e)}
        onPointerEnter={(e) => p.onEnter(i, e)}
      >
        {pause ? `[${length.toFixed(1)} s]` : t.text}
      </span>,
      ' ',
    );
  }
  return (
    <p>
      <small>{clock(p.tokens[p.from].start)}</small>
      {items}
    </p>
  );
});

function Transcript({ captions, onCleanup }: { captions: Caption[]; onCleanup(): void }) {
  const words = useMemo(() => allWords(captions), [captions]);
  const videoEnd = useEditor((s) => (s.project ? s.project.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0) || footageEnd(s.project) : 0));
  const tokens = useMemo(() => speechTokens(words, videoEnd), [words, videoEnd]);
  const current = useEditor((s) => tokens.findIndex((t) => s.playhead >= t.start - 1e-4 && s.playhead < t.end - 1e-4));
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const dragging = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => findPhrase(tokens, query), [tokens, query]);
  const hits = useMemo(() => {
    const set = new Set<number>();
    for (const [a, b] of matches) for (let i = a; i <= b; i++) if (tokens[i].word !== undefined) set.add(i);
    return set;
  }, [matches, tokens]);
  const match = matches[Math.min(at, matches.length - 1)];

  // paragraphs at longer pauses
  const paragraphs = useMemo(() => {
    const out: { from: number; to: number }[] = [];
    let prev: Token | null = null;
    tokens.forEach((t, i) => {
      const gap = prev && t.word !== undefined ? t.start - prev.end : 0;
      if (!out.length || (prev && t.word !== undefined && (gap > 1.2 || (/[.!?]$/.test(prev.text) && gap > 0.4)))) out.push({ from: i, to: i });
      else out[out.length - 1].to = i;
      if (t.word !== undefined) prev = t;
    });
    return out;
  }, [tokens]);

  useEffect(() => setSel(null), [tokens]);
  useEffect(() => {
    const up = () => (dragging.current = false);
    addEventListener('pointerup', up);
    return () => removeEventListener('pointerup', up);
  }, []);
  const show = (i: number) => box.current?.querySelector(`[data-t="${i}"]`)?.scrollIntoView({ block: 'nearest' });
  useEffect(() => {
    if (current >= 0 && !dragging.current) show(current);
  }, [current]);
  // typing shows the first find at or after the playhead
  useEffect(() => {
    const time = useEditor.getState().playhead;
    const next = matches.findIndex(([a]) => tokens[a].end > time);
    setAt(Math.max(0, next));
    if (matches.length) show(matches[Math.max(0, next)][0]);
  }, [matches]);

  // Cmd+F (Ctrl+F) searches the transcript instead of the page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hasMod(e) || e.altKey || e.key.toLowerCase() !== 'f' || overlayOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      field.current?.focus();
      field.current?.select();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, []);

  const handlers = useRef({ down: (_i: number, _e: ReactPointerEvent) => {}, enter: (_i: number, _e: ReactPointerEvent) => {} });
  handlers.current = {
    down: (i, e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      box.current?.focus({ preventScroll: true });
      dragging.current = true;
      setSel(e.shiftKey && sel ? { a: sel.a, b: i } : { a: i, b: i });
      if (!e.shiftKey) useEditor.getState().seek(tokens[i].start);
    },
    enter: (i, e) => {
      if (dragging.current && e.buttons & 1) setSel((s) => (s ? { a: s.a, b: i } : s));
    },
  };
  const stable = useMemo(
    () => ({
      down: (i: number, e: ReactPointerEvent) => handlers.current.down(i, e),
      enter: (i: number, e: ReactPointerEvent) => handlers.current.enter(i, e),
    }),
    [],
  );

  if (!words.length) return <p className="empty-note">Editing by text needs captions with word timing. Use automatic captions to get them.</p>;

  const lo = sel ? Math.min(sel.a, sel.b) : -1;
  const hi = sel ? Math.max(sel.a, sel.b) : -1;
  const chosen = new Set<number>();
  for (let i = Math.max(0, lo); sel && i <= hi && i < tokens.length; i++) chosen.add(i);
  const chosenWords = [...chosen].filter((i) => tokens[i].word !== undefined).length;
  const chosenPauses = chosen.size - chosenWords;
  const project = useEditor.getState().project!;
  let ranges: ReturnType<typeof tokenRanges> = [];
  if (chosen.size) {
    const going = new Set([...chosen].map((i) => tokens[i].word));
    const kept = words.filter((_, i) => !going.has(i));
    ranges = normalizeRanges(project, swallowSlivers(project, tokenRanges(tokens, words, chosen, project.fps), kept), kept);
  }

  const cut = () => {
    if (!ranges.length) return;
    cutFromVideo(ranges, !chosenPauses ? 'Cut words' : !chosenWords ? (chosenPauses > 1 ? 'Cut pauses' : 'Cut pause') : 'Cut words and pauses');
    setSel(null);
  };
  const step = (by: number) => {
    if (!matches.length) return;
    // the first Enter goes to the find that is shown, later ones move on
    const onIt = !!match && sel?.a === match[0] && sel?.b === match[1];
    const next = (Math.min(at, matches.length - 1) + (onIt ? by : 0) + matches.length) % matches.length;
    const [a, b] = matches[next];
    setAt(next);
    setSel({ a, b });
    useEditor.getState().seek(tokens[a].start);
    show(a);
  };

  return (
    <>
      <div className="transcript-find">
        <div className="search">
          <Search size={13} />
          <input
            ref={field}
            type="search"
            aria-label="Find in transcript"
            placeholder="Find in transcript"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') step(e.shiftKey ? -1 : 1);
              else if (e.key === 'Escape') {
                setQuery('');
                box.current?.focus({ preventScroll: true });
              } else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          {query && (
            <>
              <span className="transcript-count" aria-live="polite">
                {matches.length ? `${Math.min(at, matches.length - 1) + 1} of ${matches.length}` : 'No match'}
              </span>
              <button aria-label="Clear the search" onClick={() => setQuery('')}>
                <X size={12} />
              </button>
            </>
          )}
        </div>
        <button className="btn ghost icon small" aria-label="Previous match" data-tip="Previous match" data-keys="Shift Enter" disabled={!matches.length} onClick={() => step(-1)}>
          <ChevronUp size={14} />
        </button>
        <button className="btn ghost icon small" aria-label="Next match" data-tip="Next match" data-keys="Enter" disabled={!matches.length} onClick={() => step(1)}>
          <ChevronDown size={14} />
        </button>
        <button className="btn ghost icon small" aria-label="Remove filler words" data-tip="Remove filler words and long pauses" onClick={onCleanup}>
          <Scissors size={13} />
        </button>
      </div>
      <div
        ref={box}
        className="transcript"
        tabIndex={0}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Transcript"
        onKeyDown={(e) => {
          if (e.key === 'Delete' || e.key === 'Backspace') cut();
          else if (e.key === 'Escape') setSel(null);
          else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            const by = e.key === 'ArrowLeft' ? -1 : 1;
            const b = Math.max(0, Math.min(tokens.length - 1, (sel?.b ?? Math.max(0, current)) + by));
            setSel({ a: e.shiftKey && sel ? sel.a : b, b });
            useEditor.getState().seek(tokens[b].start);
            show(b);
          } else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {paragraphs.map((p) => {
          const clip = (a: number, b: number): [number, number] => (b < p.from || a > p.to || a < 0 ? [-1, -1] : [Math.max(a, p.from), Math.min(b, p.to)]);
          const [selFrom, selTo] = clip(lo, hi);
          const [hitFrom, hitTo] = match ? clip(match[0], match[1]) : [-1, -1];
          return (
            <Paragraph
              key={p.from}
              tokens={tokens}
              from={p.from}
              to={p.to}
              selFrom={selFrom}
              selTo={selTo}
              current={current >= p.from && current <= p.to ? current : -1}
              hits={hits}
              hitFrom={hitFrom}
              hitTo={hitTo}
              onDown={stable.down}
              onEnter={stable.enter}
            />
          );
        })}
      </div>
      <div className="transcript-bar">
        {chosen.size ? (
          <>
            <span>
              {[chosenWords && plural(chosenWords, 'word'), chosenPauses && plural(chosenPauses, 'pause')].filter(Boolean).join(', ')} · {rangesLength(ranges).toFixed(1)} s
            </span>
            <button className="btn destructive" onClick={cut} disabled={!ranges.length} data-keys={DEL} data-tip="Remove this and the matching video">
              <Scissors size={13} /> Cut from video
            </button>
          </>
        ) : (
          <p className="hint">Select words or pauses and cut them: the video is cut at the same places.</p>
        )}
      </div>
    </>
  );
}

function Cleanup({ captions, onClose }: { captions: Caption[]; onClose(): void }) {
  const words = useMemo(() => allWords(captions), [captions]);
  const project = useEditor((s) => s.project)!;
  const [enabled, setEnabled] = useState(() => new Set(FILLERS.filter((f) => f.on).map((f) => f.id)));
  const [pauses, setPauses] = useState(false);
  const [longer, setLonger] = useState(0.8);
  const fillers = findFillers(words, enabled);
  const spoken = words.filter((_, i) => !fillers.has(i));
  const ranges = normalizeRanges(project, swallowSlivers(project, [...wordRanges(words, fillers, project.fps), ...(pauses ? wordPauses(words, longer) : [])], spoken), spoken);
  const counts = new Map<string, number>();
  for (const i of fillers) {
    const w = words[i].text.toLowerCase().replace(/[^\p{L}' ]/gu, '');
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return (
    <Modal
      title="Clean up speech"
      onClose={onClose}
      width={460}
      footer={
        <>
          <span className="dim grow">{ranges.length ? `${plural(ranges.length, 'cut')}, ${rangesLength(ranges).toFixed(1)} s shorter` : 'Nothing to remove'}</span>
          <button className="btn large" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn large primary"
            disabled={!ranges.length}
            data-autofocus
            onClick={() => {
              cutFromVideo(ranges, 'Clean up speech');
              onClose();
            }}
          >
            Cut them out
          </button>
        </>
      }
    >
      {!words.length ? (
        <p>This needs captions with word timing. Caption the video automatically first.</p>
      ) : (
        <>
          <h3 className="caps">Filler words</h3>
          <div className="check-list">
            {FILLERS.map((f) => (
              <label key={f.id}>
                <input
                  type="checkbox"
                  checked={enabled.has(f.id)}
                  onChange={(e) => {
                    const next = new Set(enabled);
                    e.target.checked ? next.add(f.id) : next.delete(f.id);
                    setEnabled(next);
                  }}
                />
                {f.label}
                <small>{findFillers(words, new Set([f.id])).size}</small>
              </label>
            ))}
          </div>
          {counts.size > 0 && (
            <p className="dim">
              Found: {[...counts].map(([w, n]) => `${w} ×${n}`).join(', ')}
            </p>
          )}
          <h3 className="caps">Pauses</h3>
          <Toggle label="Also shorten long pauses" checked={pauses} onChange={setPauses} />
          {pauses && <Slider label="Longer than" value={longer} min={0.3} max={3} step={0.1} def={0.8} onChange={setLonger} {...secs} />}
        </>
      )}
    </Modal>
  );
}

export function CaptionsTab() {
  const captions = useEditor((s) => s.project?.captions);
  const name = useEditor((s) => s.project?.name ?? 'video');
  const support = useCaptionSupport();
  const running = useCaptionJob((s) => s.running);
  const listenable = useEditor((s) => !!s.project && speechSources(s.project, s.media).length > 0);
  const [view, setView] = useState<'lines' | 'text' | 'style'>(() => loadPref('captionView', 'lines'));
  const [cleanup, setCleanup] = useState(false);
  /** the caption added by hand that is about to be typed */
  const [write, setWrite] = useState<string | null>(null);
  const sorted = useMemo(() => [...(captions ?? [])].sort((a, b) => a.start - b.start), [captions]);
  const has = sorted.length > 0;

  const importSrt = async () => {
    const [file] = await pickFiles('.srt,application/x-subrip', false);
    if (file) await importSrtFile(file);
  };
  const clear = async () => {
    if (!(await confirmDialog({ title: 'Delete all captions?', message: `${plural(sorted.length, 'caption')} will be removed. You can undo this.`, confirm: 'Delete all', danger: true }))) return;
    useEditor.getState().apply('Delete all captions', (d) => void (d.captions = []));
  };
  const chooseLanguage = (button: HTMLElement) => {
    const now = loadPref('captionLanguage', 'auto');
    openMenu(
      button,
      [{ heading: 'Spoken language' }, ...LANGUAGES.map((l) => ({ label: l.label, checked: l.value === now, onClick: () => savePref('captionLanguage', l.value) }))],
      'right',
    );
  };
  const more = (button: HTMLElement) => {
    const language = LANGUAGES.find((l) => l.value === loadPref('captionLanguage', 'auto'))?.label ?? 'Detect the language';
    const unavailable = support === false;
    openMenu(
      button,
      [
        ...(has
          ? [
              {
                label: 'Caption new footage only',
                icon: <Plus size={14} />,
                hint: unavailable ? 'not available here' : 'keeps your corrections',
                disabled: unavailable || running || !listenable,
                onClick: () => void autoCaption(loadPref('captionLanguage', 'auto'), { onlyNew: true }),
              },
              {
                label: 'Caption everything again…',
                icon: <Sparkles size={14} />,
                hint: unavailable ? 'not available here' : undefined,
                disabled: unavailable || running || !listenable,
                onClick: () => void makeCaptions(true),
              },
              { label: `Language: ${language === 'Detect the language' ? 'detect' : language}`, icon: <Languages size={14} />, disabled: unavailable, onClick: () => chooseLanguage(button) },
              { label: 'Remove filler words…', icon: <Scissors size={14} />, onClick: () => setCleanup(true) },
              'sep' as const,
            ]
          : []),
        { label: 'Import .srt file…', icon: <FileUp size={14} />, onClick: () => void importSrt() },
        { label: 'Download as .srt', icon: <Download size={14} />, disabled: !has, onClick: () => downloadBlob(`${safeFileName(name)}.srt`, new Blob([toSrt(sorted)], { type: 'text/plain' })) },
        'sep',
        { label: 'Delete all captions', icon: <Trash2 size={14} />, danger: true, disabled: !has, onClick: () => void clear() },
      ],
      'right',
    );
  };
  const fill = view === 'text' && has;

  return (
    <>
      <header className="panel-head">
        <h2>Captions</h2>
        <button
          className="btn"
          onClick={() => {
            const id = addCaptionAt(useEditor.getState().playhead);
            if (!id) return;
            setView('lines');
            setWrite(id);
          }}
          data-tip="Write a caption at the playhead"
        >
          <Plus size={14} /> Add
        </button>
        <button className="btn icon" aria-label="More caption options" data-tip="Caption again, filler words, files" onClick={(e) => more(e.currentTarget)}>
          <Ellipsis size={14} />
        </button>
      </header>
      <div className="panel-tools">
        <Segmented
          className="wide"
          label="Captions view"
          value={view}
          onChange={(v) => (setView(v), savePref('captionView', v))}
          options={[
            { value: 'lines', label: 'Lines', tip: 'Edit the caption lines' },
            { value: 'text', label: 'Edit by text', tip: 'Cut the video by cutting words' },
            { value: 'style', label: 'Style', tip: 'How captions look' },
          ]}
        />
      </div>
      <div className={`panel-scroll${fill ? ' transcript-view' : ''}`}>
        {view === 'style' ? (
          <>
            <Generate has={has} />
            <div className="preset-grid">
              {CAPTION_PRESETS.map((p) => (
                <StyleCard key={p.id} {...p} />
              ))}
            </div>
            <p className="hint">The style applies to all captions. Select a caption for fine settings, or drag it on the picture to move it.</p>
          </>
        ) : (
          <>
            <Generate has={has} />
            {view === 'text' ? (
              <Transcript captions={sorted} onCleanup={() => setCleanup(true)} />
            ) : has ? (
              <List captions={sorted} write={write} onWriting={() => setWrite(null)} />
            ) : (
              <div className="empty-note center">
                <Captions size={26} />
                <span>No captions yet.</span>
                <button className="btn" onClick={() => void importSrt()}>
                  <FileUp size={13} /> Import .srt
                </button>
              </div>
            )}
          </>
        )}
      </div>
      {cleanup && <Cleanup captions={sorted} onClose={() => setCleanup(false)} />}
    </>
  );
}

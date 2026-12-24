import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Captions, ChevronDown, ChevronUp, Copy, Eraser, FileText, MoreHorizontal, Play, RotateCcw, ScissorsLineDashed, Search, Timer, Trash2, X } from 'lucide-react';
import { joinWords } from '../../../shared/text/languages.ts';
import { heardOf } from '../../../shared/timeline/clip.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { cursor, player } from '../engine/index.ts';
import * as ops from '../edit/ops.ts';
import { fillers, joinParts, paragraphs, partOf, pauses, scriptOf, type ScriptWord } from '../edit/script.ts';
import { useStore } from '../lib/store.ts';
import { cx, saveText } from '../lib/util.ts';
import { goTo, SOFTEN, softenCuts } from '../state/actions.ts';
import { doc, edit, mode, openDialog, toast, useEditorShallow } from '../state/editor.ts';
import { hear, listen, remember, setLanguage, speech, stopListening, unheard } from '../state/speech.ts';
import { LanguageSelect } from '../dialogs/Transcribe.tsx';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton, Progress, SearchField } from '../ui/kit.tsx';

/** The video as a text. Deleting words here cuts them out of the video. */

const LONG_PAUSE = 0.8;
const KEEP = 0.35;
const lasting = (seconds: number): string => (seconds < 60 ? `${seconds.toFixed(1)} seconds` : formatDuration(seconds, 0));
const plain = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function ScriptPanel() {
  const s = useEditorShallow((x) => ({ clips: x.doc.clips, overlays: x.doc.overlays, audio: x.doc.audio, tracks: x.doc.tracks, media: x.media, name: x.doc.name }));
  const { known, busy, language } = useStore(speech, (x) => x);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const words = useMemo(() => scriptOf(doc(), (id) => s.media.get(id), (id) => known.get(id)?.words), [s.clips, s.overlays, s.audio, s.tracks, s.media, known]);
  const groups = useMemo(() => paragraphs(words), [words]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const left = useMemo(() => unheard(known), [s.clips, s.overlays, s.audio, s.tracks, s.media, known]);
  const spoken = useMemo(() => [...known.values()].find((h) => h.words.length)?.language ?? null, [known]);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [find, setFind] = useState<string | null>(null);
  const [hit, setHit] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => setRange(null), [words]);

  // What was heard before is there at once, also for clips that were just added.
  const files = [...new Set([...s.clips, ...(s.overlays ?? []), ...s.audio].map((c) => heardOf(c).mediaId))].sort().join();
  useEffect(() => {
    const stop = new AbortController();
    void hear({ language, look: true, signal: stop.signal }).then(remember, () => undefined);
    return () => stop.abort();
  }, [files, language]);

  // The word that is spoken right now, without drawing the whole text again.
  useEffect(() => {
    let shown: Element | null = null;
    const mark = (t: number) => {
      let [a, b] = [0, words.length];
      // The playhead stands on a frame, which may begin a little before the word.
      while (a < b) { const m = (a + b) >> 1; if (words[m].s <= t + 0.6 / doc().fps) a = m + 1; else b = m; }
      const at = a - 1;
      const next = at >= 0 && t < words[at].e + 0.4 ? root.current?.querySelector(`[data-i="${at}"]`) ?? null : null;
      if (next === shown) return;
      shown?.classList.remove('now');
      next?.classList.add('now');
      shown = next;
      if (next && player.state.get().playing) next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    mark(cursor.value);
    const off = cursor.listen(mark);
    return () => { off(); shown?.classList.remove('now'); };
  }, [words]);

  const extra = useMemo(() => fillers(words, spoken), [words, spoken]);
  const long = useMemo(() => pauses(words, LONG_PAUSE, KEEP), [words]);
  const cut = (label: string, parts: { from: number; to: number }[], done?: string) => {
    if (parts.length === 0) return;
    const all = joinParts(parts);
    const through = new Set(words.map((w) => w.clip));
    if (!edit(label, (p) => ops.removeRanges(p, all, mode(), through), { select: [] })) return;
    goTo(all[0].from);
    if (done) toast(`${done} The video is ${lasting(all.reduce((sum, r) => sum + r.to - r.from, 0))} shorter.`, 'good', { label: SOFTEN, run: () => softenCuts() });
  };
  const chosen = range && ([Math.min(...range), Math.max(...range)] as const);
  const remove = () => { if (chosen) cut(chosen[0] === chosen[1] ? `Cut out “${words[chosen[0]].w}”` : `Cut out ${chosen[1] - chosen[0] + 1} words`, [partOf(words, chosen[0], chosen[1])]); };
  const text = (from: number, to: number) => joinWords(words.slice(from, to).map((w) => w.w));
  const whole = () => groups.map((g) => text(g.from, g.to)).join('\n\n');

  const hits = useMemo(() => {
    const parts = (find ?? '').split(/\s+/).map(plain).filter(Boolean);
    if (parts.length === 0) return [];
    return words.flatMap((_, i) => (parts.every((x, k) => { const w = words[i + k] && plain(words[i + k].w); return w !== undefined && (k === parts.length - 1 ? w.startsWith(x) : w === x); }) ? [i] : []));
  }, [find, words]);
  const show = (n: number) => {
    if (hits.length === 0) return;
    const k = (n + hits.length) % hits.length;
    const length = (find ?? '').trim().split(/\s+/).length;
    setHit(k);
    setRange([hits[k], Math.min(words.length - 1, hits[k] + length - 1)]);
    goTo(words[hits[k]].s);
    root.current?.querySelector(`[data-i="${hits[k]}"]`)?.scrollIntoView({ block: 'center' });
  };

  const drag = useRef<number | null>(null);
  const wordAt = (x: number, y: number): number | null => { const el = document.elementFromPoint(x, y)?.closest('[data-i]') as HTMLElement | null; return el && root.current?.contains(el) ? Number(el.dataset.i) : null; };
  const keys = (e: React.KeyboardEvent) => {
    if ((e.target as Element).closest('input, select, button')) return;
    const own = () => { e.preventDefault(); e.stopPropagation(); };
    if ((e.key === 'Backspace' || e.key === 'Delete') && range) { own(); remove(); } else if (e.key === 'Escape' && range) { own(); setRange(null); } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && range) {
      own();
      const to = Math.max(0, Math.min(words.length - 1, range[1] + (e.key === 'ArrowLeft' ? -1 : 1)));
      setRange(e.shiftKey ? [range[0], to] : [to, to]);
      if (!e.shiftKey) goTo(words[to].s);
      root.current?.querySelector(`[data-i="${to}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'c' && chosen) { own(); void navigator.clipboard?.writeText(text(chosen[0], chosen[1] + 1)); } else if ((e.metaKey || e.ctrlKey) && e.key === 'a' && words.length) { own(); setRange([0, words.length - 1]); } else if ((e.metaKey || e.ctrlKey) && e.key === 'f') { own(); setFind(''); }
  };
  const start = () => void listen().catch((error: Error) => { if (error.name !== 'AbortError') toast(error.message, 'bad'); });

  return (
    <>
      <div className="head">
        <h2>Script</h2>
        {words.length > 0 && (
          <>
            <IconButton label="Search in the script" on={find !== null} onClick={() => setFind(find === null ? '' : null)}><Search size={15} /></IconButton>
            <IconButton label="More" onClick={(e) => openMenu(anchorOf(e.currentTarget), [
              { label: 'Write captions…', icon: <Captions size={14} />, run: () => openDialog({ kind: 'transcribe' }) },
              '-',
              { label: 'Copy the text', icon: <Copy size={14} />, run: () => void navigator.clipboard?.writeText(whole()).then(() => toast('The text was copied.', 'good')) },
              { label: 'Save as text file', icon: <FileText size={14} />, run: () => saveText(whole(), `${s.name}.txt`, 'text/plain') },
              '-',
              { label: 'Listen again in another language…', icon: <RotateCcw size={14} />, run: () => { setLanguage(language === 'auto' ? spoken ?? 'en' : 'auto'); } },
            ], 'end')}><MoreHorizontal size={15} /></IconButton>
          </>
        )}
      </div>
      {find !== null && words.length > 0 && (
        <div className="tools" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); show(hit + (e.shiftKey ? -1 : range ? 1 : 0)); } if (e.key === 'Escape') { e.stopPropagation(); setFind(null); } }}>
          <SearchField value={find} onChange={(v) => { setFind(v); setHit(0); setRange(null); }} placeholder="Search for something you said" />
          {find.trim() && <div className="found"><span className="quiet grow">{hits.length === 0 ? 'Nobody says that.' : `${hits.length} ${hits.length === 1 ? 'place' : 'places'}`}</span><IconButton small label="Previous place" disabled={!hits.length} onClick={() => show(hit - 1)}><ChevronUp size={14} /></IconButton><IconButton small label="Next place" disabled={!hits.length} onClick={() => show(range ? hit + 1 : hit)}><ChevronDown size={14} /></IconButton></div>}
        </div>
      )}
      {busy && <div className="hearing slim"><strong>{busy.ready === 0 ? 'Listening…' : `Listening… ${Math.round(busy.ready * 100)} %`}</strong><IconButton small label="Stop listening" onClick={stopListening}><X size={13} /></IconButton><Progress value={busy.ready} />{busy.text && <p className="quiet">… {busy.text}</p>}</div>}
      {!busy && words.length > 0 && left > 1.5 && <div className="hearing slim"><span className="grow">{lasting(left)} of sound are not in the script yet.</span><Button small onClick={start}>Listen to it</Button></div>}
      {words.length === 0 ? (
        <div className="scroll">
          {!busy && (
            <div className="empty">
              <ScissorsLineDashed size={24} />
              <strong>Cut your video like a text</strong>
              {left > 0.5 || s.clips.length === 0
                ? <span>Everything you say is written down here. Delete words, and they are cut out of the video.</span>
                : <span>Nobody speaks in this video, or it is too quiet.</span>}
              <LanguageSelect value={language} onChange={setLanguage} />
              <Button kind="main" disabled={left <= 0.5} onClick={start}>Write the script</Button>
              {s.clips.length === 0 && <span>Put a video on the timeline first.</span>}
            </div>
          )}
        </div>
      ) : (
        <div ref={root} className="scroll script" tabIndex={0} role="textbox" aria-multiline="true" aria-readonly="true" aria-label="Script" onKeyDown={keys}
          onPointerDown={(e) => {
            const i = wordAt(e.clientX, e.clientY);
            if (e.button !== 0 || i === null) { if (!(e.target as Element).closest('button')) setRange(null); return; }
            drag.current = i;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (e.shiftKey && range) setRange([range[0], i]);
            else { setRange([i, i]); goTo(words[i].s); }
          }}
          onPointerMove={(e) => { if (drag.current === null) return; const i = wordAt(e.clientX, e.clientY); if (i !== null && i !== range?.[1]) setRange((r) => [r?.[0] ?? i, i]); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          {groups.map((g) => (
            <Paragraph key={g.from} words={words} from={g.from} to={g.to} a={chosen ? Math.max(g.from, chosen[0]) : -1} b={chosen ? Math.min(g.to - 1, chosen[1]) : -2} extra={extra}
              onPause={(i) => { const pause = pauses(words, 0.45, KEEP).find((x) => x.after === i); if (pause) cut('Shorten pause', [pause]); }} />
          ))}
        </div>
      )}
      {words.length > 0 && (chosen ? (
        <div className="foot line">
          <span className="quiet grow">{chosen[1] - chosen[0] + 1} {chosen[0] === chosen[1] ? 'word' : 'words'}, {lasting(words[chosen[1]].e - words[chosen[0]].s)}</span>
          <Button small onClick={() => { goTo(words[chosen[0]].s); void player.play(); }}><Play size={13} />Play</Button>
          <Button small kind="danger" onClick={remove} data-keys="⌫"><Trash2 size={13} />Cut out</Button>
        </div>
      ) : (extra.length > 0 || long.length > 0) && (
        <div className="foot line">
          {extra.length > 0 && <Button small wide data-tip="Cuts out sounds like “um” and words said twice" onClick={() => cut('Cut out filler words', extra.map((i) => partOf(words, i, i)), `${extra.length} filler ${extra.length === 1 ? 'word was' : 'words were'} cut out.`)}><Eraser size={13} />{extra.length} filler {extra.length === 1 ? 'word' : 'words'}</Button>}
          {long.length > 0 && <Button small wide data-tip={`Shortens every pause of more than ${LONG_PAUSE} seconds`} onClick={() => cut('Shorten pauses', long, `${long.length} ${long.length === 1 ? 'pause was' : 'pauses were'} shortened.`)}><Timer size={13} />{long.length} long {long.length === 1 ? 'pause' : 'pauses'}</Button>}
        </div>
      ))}
    </>
  );
}

const Paragraph = memo(function Paragraph({ words, from, to, a, b, extra, onPause }: { words: readonly ScriptWord[]; from: number; to: number; a: number; b: number; extra: readonly number[]; onPause: (i: number) => void }) {
  const spare = new Set(extra.filter((i) => i >= from && i < to));
  const list: React.ReactNode[] = [];
  for (let i = from; i < to; i++) {
    const w = words[i];
    list.push(<span key={i} data-i={i} className={cx(i >= a && i <= b && 'on', i === a && 'first', i === b && 'last', spare.has(i) && 'spare', w.p < 0.35 && 'unsure') || undefined}>{w.w}</span>);
    const next = words[i + 1];
    const gap = next ? next.s - w.e : 0;
    if (gap > 0.55) list.push(<button key={`p${i}`} type="button" className="pause mono" data-tip="Shorten this pause" aria-label={`Shorten a pause of ${gap.toFixed(1)} seconds`} onClick={() => onPause(i)}>{gap.toFixed(1)}</button>);
    list.push(' ');
  }
  return (
    <div className="para">
      <button type="button" className="mono" onClick={() => goTo(words[from].s)} data-tip="Go there">{formatDuration(words[from].s, 0)}</button>
      <p>{list}</p>
    </div>
  );
});

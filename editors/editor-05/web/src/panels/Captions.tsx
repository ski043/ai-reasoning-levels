import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, BookmarkPlus, Captions as CaptionsIcon, ChevronDown, Eye, EyeOff, FileText, Plus, Search, Sparkles, Trash2 } from 'lucide-react';
import type { CaptionStyle, Cue } from '../../../shared/model/types.ts';
import { formatTimecode } from '../../../shared/timeline/time.ts';
import { cursor } from '../engine/index.ts';
import { designScale } from '../edit/format.ts';
import { joinCues, parseSubtitles, retext, splitCue, toPlain, toSrt, toVtt, withCues } from '../edit/captions.ts';
import { cx, saveText } from '../lib/util.ts';
import { newId } from '../lib/id.ts';
import { addCue, CAPTION_STYLE, goTo, startStyle } from '../state/actions.ts';
import { keysOf } from '../state/commands.ts';
import { doc, edit, openDialog, select, store, toast, useEditor, useEditorShallow } from '../state/editor.ts';
import { chooseFiles } from '../state/library.ts';
import { saveCaptionStyle, useCaptionStyle } from '../state/saved.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton, SearchField, Segmented } from '../ui/kit.tsx';
import { savedMenu, useSaved } from './saved.tsx';
import { Group, sceneClip, SceneCard, sceneProject } from './scene.tsx';

const base = CAPTION_STYLE;
const plain = { stroke: undefined, shadow: undefined, box: undefined, glow: undefined, gradient: undefined, highlight: undefined, upper: undefined, tracking: undefined, leading: undefined, italic: undefined };
const INK = '#141517';

export const CAPTION_LOOKS: readonly { id: string; label: string; style: Partial<CaptionStyle> }[] = [
  { id: 'classic', label: 'Classic', style: { ...base } },
  { id: 'dark', label: 'Dark box', style: { font: 'Inter', weight: 600, size: 0.05, color: '#ffffff', box: { color: '#000000', opacity: 0.72, padX: 0.35, padY: 0.16, radius: 0.18 } } },
  { id: 'yellow', label: 'Yellow', style: { font: 'Inter', weight: 700, size: 0.055, color: '#ffe14d', stroke: { color: '#000000', width: 0.07 } } },
  { id: 'pop', label: 'Pop', style: { font: 'Montserrat', weight: 900, upper: true, size: 0.07, color: '#ffffff', stroke: { color: '#000000', width: 0.09 }, highlight: { mode: 'pop', color: '#ffe14d' }, boxWidth: 0.7 } },
  { id: 'karaoke', label: 'Karaoke', style: { font: 'Poppins', weight: 800, size: 0.06, color: '#ffffff', shadow: { color: '#000000', x: 0, y: 0.05, blur: 0.25, opacity: 0.8 }, highlight: { mode: 'color', color: '#3ddc84' } } },
  { id: 'chip', label: 'Word box', style: { font: 'Outfit', weight: 800, size: 0.062, color: '#ffffff', stroke: { color: '#000000', width: 0.05 }, highlight: { mode: 'box', color: '#8d4bf0' }, boxWidth: 0.72 } },
  { id: 'reveal', label: 'Word by word', style: { font: 'Inter', weight: 800, size: 0.06, color: '#ffffff', shadow: { color: '#000000', x: 0, y: 0.05, blur: 0.2, opacity: 0.75 }, highlight: { mode: 'reveal', color: '#ffffff' } } },
  { id: 'paper', label: 'Paper', style: { font: 'Archivo', weight: 700, size: 0.052, color: INK, box: { color: '#ffffff', opacity: 1, padX: 0.26, padY: 0.02, radius: 0.12, perLine: true }, leading: 1.36 } },
  { id: 'comic', label: 'Comic', style: { font: 'Bangers', weight: 400, size: 0.078, color: '#ffffff', stroke: { color: '#111111', width: 0.08 }, highlight: { mode: 'pop', color: '#ff7a1a' }, boxWidth: 0.7 } },
  { id: 'film', label: 'Film', style: { font: 'Lora', weight: 500, italic: true, size: 0.05, color: '#fff4d6', shadow: { color: '#000000', x: 0, y: 0.04, blur: 0.2, opacity: 0.9 } } },
];

const styled = (look: Partial<CaptionStyle>, now: CaptionStyle, k: number): CaptionStyle => {
  const next: CaptionStyle = { ...now, ...plain, boxWidth: base.boxWidth, ...structuredClone(look), x: now.x, y: now.y };
  next.size = (look.size ?? base.size) * k;
  for (const key of Object.keys(next) as (keyof CaptionStyle)[]) if (next[key] === undefined) delete next[key];
  return next;
};

export async function importSubtitles(files?: readonly File[]): Promise<void> {
  const [file] = files ?? (await chooseFiles('.srt,.vtt,text/vtt', false));
  if (!file) return;
  const found = parseSubtitles(await file.text());
  if (found.length === 0) { toast('There are no captions in this file.', 'bad'); return; }
  const place = () => edit('Import captions', (p) => withCues(p, startStyle(), () => found.map((c) => ({ ...c, id: newId('q') }))));
  if ((doc().captions?.cues.length ?? 0) === 0) { place(); return; }
  openDialog({ kind: 'confirm', title: 'Replace the captions?', text: `This project already has captions. They are replaced by the ${found.length} from “${file.name}”.`, action: 'Replace', run: place });
}

const exportAs = (kind: 'srt' | 'vtt' | 'txt'): void => {
  const cues = doc().captions?.cues ?? [];
  saveText(kind === 'srt' ? toSrt(cues) : kind === 'vtt' ? toVtt(cues) : toPlain(cues), `${doc().name}.${kind}`, kind === 'vtt' ? 'text/vtt' : 'text/plain');
};

export function CaptionsPanel() {
  const s = useEditorShallow((x) => ({ captions: x.doc.captions, fps: x.doc.fps, wide: x.doc.width / x.doc.height, clips: x.doc.clips.length > 0, listens: !!x.speech }));
  const [tab, setTab] = useState<'text' | 'style'>('text');
  const [find, setFind] = useState<string | null>(null);
  const cues = s.captions?.cues ?? [];
  const list = useMemo(() => { const f = find?.trim().toLowerCase(); return f ? cues.filter((c) => c.text.toLowerCase().includes(f)) : cues; }, [cues, find]);
  const [replace, setReplace] = useState('');
  const current = useCurrent(cues);

  return (
    <>
      <div className="head">
        <h2>Captions</h2>
        {cues.length > 0 && (
          <>
            <IconButton label="Search and replace" on={find !== null} onClick={() => setFind(find === null ? '' : null)}><Search size={15} /></IconButton>
            <IconButton label={s.captions?.hidden ? 'Show in the video' : 'Hide in the video'} on={s.captions?.hidden} onClick={() => edit(s.captions?.hidden ? 'Show captions' : 'Hide captions', (p) => ({ ...p, captions: { ...p.captions!, hidden: !p.captions!.hidden || undefined } }))}>{s.captions?.hidden ? <EyeOff size={15} /> : <Eye size={15} />}</IconButton>
          </>
        )}
        <Button small onClick={(e) => openMenu(anchorOf(e.currentTarget), [
          { label: 'Import SRT or VTT…', icon: <FileText size={14} />, run: () => void importSubtitles() },
          ...(s.listens ? [{ label: 'Listen and write captions…', icon: <Sparkles size={14} />, run: () => openDialog({ kind: 'transcribe' }) }] : []),
          '-',
          { label: 'Save as SRT', icon: <ArrowDownToLine size={14} />, off: cues.length === 0, run: () => exportAs('srt') },
          { label: 'Save as VTT', off: cues.length === 0, run: () => exportAs('vtt') },
          { label: 'Save as text', off: cues.length === 0, run: () => exportAs('txt') },
          '-',
          { label: 'Delete all captions', icon: <Trash2 size={14} />, bad: true, off: cues.length === 0, run: () => edit('Delete all captions', (p) => ({ ...p, captions: p.captions && { ...p.captions, cues: [] } }), { select: [] }) },
        ], 'end')}>File<ChevronDown size={13} /></Button>
      </div>
      {cues.length > 0 && (
        <div className="tools">
          <Segmented label="Captions" value={tab} onChange={setTab} options={[{ id: 'text', label: `Text (${cues.length})` }, { id: 'style', label: 'Style' }]} />
          {find !== null && tab === 'text' && (
            <>
              <SearchField value={find} onChange={setFind} placeholder="Search in captions" />
              {find && (
                <div className="twocol">
                  <input className="field" value={replace} placeholder="Replace with" aria-label="Replace with" onChange={(e) => setReplace(e.target.value)} />
                  <Button small disabled={list.length === 0} onClick={() => {
                    const pattern = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
                    edit('Replace in captions', (p) => withCues(p, base, (all) => all.map((c) => { const t = c.text.replace(pattern, () => replace); return t === c.text ? c : retext(c, t); })));
                  }}>Replace all</Button>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {cues.length === 0 ? (
        <div className="scroll">
          <div className="empty">
            <CaptionsIcon size={24} />
            <strong>No captions yet</strong>
            <span>Many people watch without sound. Captions keep them watching.</span>
            {s.listens && <Button kind="main" disabled={!s.clips} onClick={() => openDialog({ kind: 'transcribe' })}><Sparkles size={14} />Write them from the speech</Button>}
            <Button kind={s.listens ? undefined : 'main'} onClick={() => addCue()} data-keys={keysOf('caption')}><Plus size={14} />Add one at the playhead</Button>
            <Button onClick={() => void importSubtitles()}><FileText size={14} />Import SRT or VTT</Button>
          </div>
        </div>
      ) : tab === 'style' ? <Styles /> : (
        <CueList cues={list} fps={s.fps} current={current} />
      )}
      {cues.length > 0 && tab === 'text' && <div className="foot"><Button small wide onClick={() => addCue()}><Plus size={14} />Add at the playhead</Button></div>}
    </>
  );
}

function useCurrent(cues: readonly Cue[]): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const find = (t: number) => setId(cues.find((c) => c.start <= t + 1e-3 && c.end > t + 1e-3)?.id ?? null);
    find(cursor.value);
    return cursor.listen(find);
  }, [cues]);
  return id;
}

function CueList({ cues, fps, current }: { cues: readonly Cue[]; fps: number; current: string | null }) {
  const root = useRef<HTMLDivElement>(null);
  const selection = useEditor((s) => s.selection);
  // The list follows the playhead, unless somebody is typing.
  useEffect(() => {
    if (!current || root.current?.contains(document.activeElement)) return;
    root.current?.querySelector(`[data-cue="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [current]);
  return <div ref={root} className="scroll cues">{cues.map((c) => <CueRow key={c.id} cue={c} fps={fps} now={c.id === current} chosen={selection.has(c.id)} />)}{cues.length === 0 && <div className="empty">No caption matches.</div>}</div>;
}

const change = (label: string, key: string | undefined, to: (cues: Cue[]) => Cue[], chosen?: string[]) => edit(label, (p) => withCues(p, base, to), { key, select: chosen });
const focusCue = (id: string, at: 'start' | 'end') => setTimeout(() => {
  const field = document.querySelector<HTMLTextAreaElement>(`[data-cue="${CSS.escape(id)}"] textarea`);
  field?.focus();
  const n = at === 'end' ? field?.value.length ?? 0 : 0;
  field?.setSelectionRange(n, n);
}, 30);

/** Not every browser fits a text field to its text by itself. */
const fitsItself = CSS.supports('field-sizing', 'content');

const CueRow = memo(function CueRow({ cue, fps, now, chosen }: { cue: Cue; fps: number; now: boolean; chosen: boolean }) {
  const go = () => { select([cue.id]); const t = cursor.value; if (t < cue.start || t >= cue.end) goTo(cue.start); };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const field = e.currentTarget;
    const at = field.selectionStart;
    const all = doc().captions?.cues ?? [];
    const i = all.findIndex((c) => c.id === cue.id);
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const halves = splitCue(cue, at);
      if (halves) { change('Split caption', undefined, (list) => list.flatMap((c) => (c.id === cue.id ? halves : [c])), [halves[1].id]); focusCue(halves[1].id, 'start'); } else if (all[i + 1]) focusCue(all[i + 1].id, 'end');
    } else if (e.key === 'Backspace' && at === 0 && field.selectionEnd === 0 && i > 0) {
      e.preventDefault();
      const before = all[i - 1];
      const length = before.text.trimEnd().length;
      change('Join captions', undefined, (list) => list.filter((c) => c.id !== cue.id).map((c) => (c.id === before.id ? joinCues(before, cue) : c)), [before.id]);
      setTimeout(() => { const f = document.querySelector<HTMLTextAreaElement>(`[data-cue="${CSS.escape(before.id)}"] textarea`); f?.focus(); f?.setSelectionRange(length + 1, length + 1); }, 30);
    } else if (e.key === 'Escape') field.blur();
    else if (e.key === 'ArrowDown' && at === cue.text.length && all[i + 1]) { e.preventDefault(); focusCue(all[i + 1].id, 'start'); } else if (e.key === 'ArrowUp' && at === 0 && i > 0) { e.preventDefault(); focusCue(all[i - 1].id, 'end'); }
  };
  const field = useRef<HTMLTextAreaElement>(null);
  const asked = useEditor((s) => s.typing === cue.id);
  useLayoutEffect(() => {
    if (!asked) return;
    store.set({ typing: null });
    field.current!.focus();
    field.current!.select();
  }, [asked]);
  useLayoutEffect(() => {
    if (fitsItself) return;
    const { style } = field.current!;
    style.height = 'auto';
    style.height = `${field.current!.scrollHeight}px`;
  }, [cue.text]);
  return (
    <div className={cx('cue', now && 'now', chosen && 'on')} data-cue={cue.id} onClick={(e) => { if (e.target === e.currentTarget) go(); }}>
      <button type="button" className="mono" onClick={go} data-tip="Go to this caption">{formatTimecode(cue.start, fps, false)}</button>
      <textarea ref={field} value={cue.text} rows={Math.max(1, cue.text.split('\n').length)} spellCheck aria-label={`Caption at ${formatTimecode(cue.start, fps, false)}`} onFocus={go} onKeyDown={keys} onChange={(e) => { const text = e.target.value; change('Type caption', `cue:${cue.id}`, (list) => list.map((c) => (c.id === cue.id ? retext(c, text) : c))); }} />
      <IconButton small className="del" label="Delete caption" onClick={() => change('Delete caption', undefined, (list) => list.filter((c) => c.id !== cue.id), [])}><Trash2 size={13} /></IconButton>
    </div>
  );
});

function Styles() {
  const s = useEditorShallow((x) => ({ style: x.doc.captions!.style, ratio: x.doc.width / x.doc.height }));
  const saved = useSaved('caption');
  const scene = (style: CaptionStyle) => () => sceneProject({ clips: [sceneClip('@a', { out: 2, color: { exposure: -0.2 } })], captions: { cues: [{ id: 'q', start: 0, end: 2, text: 'This is how it looks' }], style: { ...style, x: 0.5, y: 0.5, boxWidth: 0.9 } } });
  const apply = (look: Partial<CaptionStyle>) => edit('Caption style', (p) => ({ ...p, captions: { ...p.captions!, style: styled(look, p.captions!.style, designScale(p)) } }));
  const same = (look: Partial<CaptionStyle>) => s.style.font === look.font && s.style.color === look.color && JSON.stringify(s.style.box ?? null) === JSON.stringify(look.box ?? null) && s.style.highlight?.mode === look.highlight?.mode;
  return (
    <div className="scroll">
      <Group title="Your styles" extra={<Button small kind="plain" data-tip="Keep how the captions look and where they are for all of your projects" onClick={saveCaptionStyle}><BookmarkPlus size={13} />Save this style</Button>}>
        {saved.length > 0 && (
          <div className="cards wide">
            {saved.map((l) => {
              const style = l.project.captions!.style;
              const use = () => useCaptionStyle(l);
              // On the small card everything is shown about twice as large.
              return <SceneCard key={l.id} name={`cap:${l.id}`} label={l.name} on={same(style)} plus={false} at={1.2} seconds={style.highlight ? 2 : 0} onUse={use} menu={() => savedMenu(l, use)} make={scene({ ...style, size: (style.size / designScale(l.project)) * 1.9 })} />;
            })}
          </div>
        )}
      </Group>
      <Group title="Ready-made">
        <div className="cards wide">
          {CAPTION_LOOKS.map((l) => <SceneCard key={l.id} name={`cap:${l.id}`} label={l.label} on={same(l.style)} plus={false} at={1.2} seconds={l.style.highlight ? 2 : 0} onUse={() => apply(l.style)} make={scene(styled(l.style, { ...base }, 1.9))} />)}
        </div>
      </Group>
      <p className="note">Select a caption to change font, size and colours on the right. All captions share one style. Drag them in the picture to move them.</p>
    </div>
  );
}

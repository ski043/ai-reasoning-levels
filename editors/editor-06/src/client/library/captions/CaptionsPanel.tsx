import { AudioLines, Captions, CaseSensitive, Clock, Download, EllipsisVertical, FileUp, Keyboard, MoveHorizontal, Plus, Replace, ScrollText, Trash2, WholeWord } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Project, Title } from '@shared/types';
import { playhead } from '../../edit/actions';
import * as ops from '../../edit/ops';
import { player } from '../../engine/player';
import { heardMedia } from '../../speech/heard';
import { ListeningStrip } from '../../speech/ListeningStrip';
import { useSpeechAvailable } from '../../speech/state';
import { useListening } from '../../speech/tracks';
import { cancelWriting, tryAgain, useWriting, type Writing } from '../../speech/writing';
import { usePlayer, useProject } from '../../state/hooks';
import { commit, getMedia, getProject, select, useEditor } from '../../state/store';
import { Button, IconButton, Menu, Panel, pressWithoutFocus, SearchField, Segmented, TextField, toast, VirtualList, type VirtualHandle } from '../../ui';
import { useRemembered, useScrollMemory } from '../common/remember';
import { NothingFound } from '../common/Shelves';
import { CaptionRow, joined } from './CaptionRow';
import { CaptionStyles } from './CaptionStyles';
import { countMatches, pattern, replaceAll, type Find } from './edit';
import { exportCaptions, importCaptions } from './files';
import { ScriptDialog } from './ScriptDialog';
import { ShiftDialog } from './ShiftDialog';
import { SpeechDialog } from './SpeechDialog';
import { focusCaption, openCaptionDialog, typeAlong, useCaptionState } from './state';
import { TypeAlong } from './TypeAlong';
import css from './CaptionsPanel.module.css';

type View = 'words' | 'look';
const VIEWS = [{ value: 'words', label: 'Words' }, { value: 'look', label: 'Look' }] as const;
const ROW = 53;

/** The caption under the playhead. */
function captionAt(list: readonly Title[], time: number): Title | undefined {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].start <= time + 1e-6) lo = mid + 1; else hi = mid; }
  const c = list[lo - 1];
  return c && time < c.end - 1e-6 ? c : undefined;
}

export function CaptionsPanel() {
  const p = useProject(), captions = useMemo(() => (p ? ops.captionsOf(p) : []), [p]);
  const [view, setView] = useRemembered<View>('captions.view', 'words'), { dialog, along } = useCaptionState();
  const writing = useWriting(p?.id);
  useEffect(() => () => { typeAlong(false); }, []);
  return (
    <Panel
      title="Captions"
      scroll={false}
      actions={<>
        <IconButton icon={Plus} label="Add caption at playhead" onClick={addHere} />
        <CaptionMenu captions={captions} />
      </>}
      bar={captions.length > 0 && !along && <Segmented wide label="What to show" value={view} onChange={setView} options={VIEWS} />}
    >
      <div className={css.body}>
        {writing && p && <WritingStrip project={p} writing={writing} />}
        <div className={css.view}>
          {along ? <TypeAlong captions={captions} />
            : !captions.length ? <Start writing={!!writing} />
            : view === 'look' ? <CaptionStyles project={p!} captions={captions} />
            : <Words captions={captions} fps={p!.fps} />}
        </div>
      </div>
      {dialog === 'speech' && <SpeechDialog captions={captions} onClose={() => openCaptionDialog(null)} />}
      {(dialog === 'script' || dialog === 'again') && <ScriptDialog again={dialog === 'again'} captions={captions} onClose={() => openCaptionDialog(null)} />}
      {dialog === 'shift' && <ShiftDialog captions={captions} onClose={() => openCaptionDialog(null)} />}
    </Panel>
  );
}

function WritingStrip({ project: p, writing }: { project: Project; writing: Writing }) {
  const list = heardMedia(p, writing.tracks, getMedia).join(), files = useMemo(() => list.split(',').filter(Boolean), [list]), listening = useListening(files);
  return <ListeningStrip listening={listening} onCancel={() => void cancelWriting(p.id)} onRetry={() => void tryAgain(listening?.failed ?? [], writing.language)} />;
}

const LENGTH = 2;
/** A new empty caption, ready to be written. */
function addHere(): void {
  const p = getProject();
  if (!p) return;
  const time = playhead(), here = captionAt(ops.captionsOf(p), time);
  if (here) { focusCaption(here.id, here.text.length); return; }
  if (!commit('Add caption', (now, ctx) => ops.addCaptions(now, ctx, [{ start: time, end: time + LENGTH, text: 'New caption' }]))) return;
  const { ids } = useEditor.getState().selection;
  if (ids[0]) focusCaption(ids[0], 'New caption'.length);
}

function FileButton({ children }: { children(open: () => void): React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return <>{children(() => input.current?.click())}<input ref={input} type="file" accept=".srt,.vtt" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importCaptions(f); }} /></>;
}

function CaptionMenu({ captions }: { captions: readonly Title[] }) {
  const none = !captions.length, hears = useSpeechAvailable();
  return (
    <FileButton>{(open) => (
      <Menu align="end" trigger={<IconButton icon={EllipsisVertical} label="More for captions" />} items={[
        hears && { label: none ? 'Write captions from speech' : 'Write again from speech', icon: AudioLines, onSelect: () => openCaptionDialog('speech') },
        { label: 'Time a script to the speech', icon: ScrollText, onSelect: () => openCaptionDialog('script') },
        { label: 'Type while it plays', icon: Keyboard, onSelect: () => typeAlong(true) },
        { label: 'Import .srt or .vtt', icon: FileUp, onSelect: open },
        'separator',
        { kind: 'sub', label: 'Export', icon: Download, disabled: none, items: [
          { label: 'Subtitles for YouTube', detail: '.srt', onSelect: () => exportCaptions('srt') },
          { label: 'Subtitles for websites', detail: '.vtt', onSelect: () => exportCaptions('vtt') },
          { label: 'Text without times', detail: '.txt', onSelect: () => exportCaptions('txt') },
        ] },
        { label: 'Shift in time', icon: MoveHorizontal, disabled: none, onSelect: () => openCaptionDialog('shift') },
        { label: 'Time all to the speech again', icon: Clock, disabled: none, onSelect: () => openCaptionDialog('again') },
        'separator',
        { label: 'Delete all captions', icon: Trash2, danger: true, disabled: none, onSelect: () => { commit('Delete all captions', (p, ctx) => ops.removeCaptions(p, ctx)); } },
      ]} />
    )}</FileButton>
  );
}

function Start({ writing }: { writing: boolean }) {
  const hears = useSpeechAvailable();
  return (
    <div className={css.start}>
      <Captions size={20} className={css.icon} aria-hidden />
      <p className={css.title}>{writing ? 'Your captions appear here' : 'Give your video captions'}</p>
      {hears && !writing && <div className={css.first}>
        <p>Rushes listens to your video and writes down what is said, word by word.</p>
        <Button variant="primary" size="l" wide icon={AudioLines} onClick={() => openCaptionDialog('speech')}>Write captions from speech</Button>
      </div>}
      {hears && !writing && <p className={css.or}>Other ways</p>}
      {!writing && <>
        <button type="button" className={css.way} onMouseDown={pressWithoutFocus} onClick={() => openCaptionDialog('script')}><ScrollText size={16} aria-hidden /><span><b>Paste a script</b>Rushes finds out when each sentence is said</span></button>
        <button type="button" className={css.way} onMouseDown={pressWithoutFocus} onClick={() => typeAlong(true)}><Keyboard size={16} aria-hidden /><span><b>Type while it plays</b>Enter ends a caption where the playhead is</span></button>
        <FileButton>{(open) => <button type="button" className={css.way} onMouseDown={pressWithoutFocus} onClick={open}><FileUp size={16} aria-hidden /><span><b>Import a file</b>Subtitles as .srt or .vtt</span></button>}</FileButton>
      </>}
      {!hears && <p className={css.note}>Rushes does not turn speech into text by itself. It needs your words and takes care of the timing.</p>}
    </div>
  );
}

function Words({ captions, fps }: { captions: Title[]; fps: number }) {
  const [find, setFind] = useRemembered<Find>('captions.find', { text: '', matchCase: false, wholeWords: false }), [replaces, setReplaces] = useRemembered('captions.replaces', false), [by, setBy] = useState('');
  const shown = useMemo(() => { const re = pattern({ ...find, text: find.text.trim() }); return re ? captions.filter((c) => new RegExp(re.source, re.flags.replace('g', '')).test(c.text)) : captions; }, [captions, find]);
  const hits = useMemo(() => countMatches(captions, { ...find, text: find.text.trim() }), [captions, find]);
  const active = usePlayer((s) => captionAt(shown, s.frame / fps)?.id ?? null), list = useRef<VirtualHandle>(null), box = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null);
  const primary = useEditor((s) => s.selection.primary), chosen = useEditor((s) => s.selection.ids).filter((id) => captions.some((c) => c.id === id));
  useScrollMemory(box, 'captions');
  const show = (id: string | null) => { const at = shown.findIndex((c) => c.id === id); if (at >= 0) list.current?.scrollToIndex(at); };
  // Follows the video, but never pulls the list away from somebody who is writing.
  useEffect(() => { if (player.state.playing && !box.current?.contains(document.activeElement)) show(active); }, [active]);
  useEffect(() => { show(primary); }, [primary]);
  const replace = () => {
    const wanted = { ...find, text: find.text.trim() };
    if (commit(`Replace ${wanted.text}`, (p, ctx) => replaceAll(p, ctx, wanted, by))) toast({ title: hits === 1 ? 'Replaced 1 place' : `Replaced ${hits} places` });
  };
  /** Whoever opens it writes at once, and without the cursor in a field the letters would be shortcuts. */
  const toggleReplace = (e: MouseEvent<HTMLButtonElement>) => {
    setReplaces(!replaces);
    if (replaces) e.currentTarget.focus(); else { search.current?.focus(); search.current?.select(); }
  };
  const pick = useMemo(() => (id: string, e: MouseEvent) => {
    const { primary: from } = useEditor.getState().selection, a = captions.findIndex((c) => c.id === from), b = captions.findIndex((c) => c.id === id);
    if (e.shiftKey && a >= 0) select(captions.slice(Math.min(a, b), Math.max(a, b) + 1).map((c) => c.id), { linked: false, primary: from! });
    else select([id], { linked: false, mode: e.metaKey || e.ctrlKey ? 'toggle' : 'replace' });
  }, [captions]);
  return (
    <div className={css.words}>
      <div className={css.find}>
        <div className={css.line}>
          <SearchField ref={search} value={find.text} onChange={(text) => setFind({ ...find, text })} placeholder="Search captions" />
          <IconButton icon={Replace} label="Find and replace" pressed={replaces} onClick={toggleReplace} />
        </div>
        {replaces && <>
          <div className={css.line}>
            <TextField size="m" label="Replace with" placeholder="Replace with" value={by} onChange={setBy} onKeyDown={(e) => { if (e.key === 'Enter' && hits) { e.preventDefault(); replace(); } }} />
            <IconButton icon={CaseSensitive} label="Mind capital letters" pressed={find.matchCase} onClick={() => setFind({ ...find, matchCase: !find.matchCase })} />
            <IconButton icon={WholeWord} label="Whole words only" pressed={find.wholeWords} onClick={() => setFind({ ...find, wholeWords: !find.wholeWords })} />
          </div>
          <Button wide disabled={!hits} onClick={replace}>{hits ? `Replace ${hits} ${hits === 1 ? 'place' : 'places'}` : find.text.trim() ? 'Nothing found' : 'Type what to look for'}</Button>
        </>}
      </div>
      <div ref={box} className={css.list}>
        <VirtualList
          ref={list} label="Captions" className={css.scroller} items={shown} keyOf={(c) => c.id} itemHeight={ROW}
          render={(c) => <CaptionRow caption={c} fps={fps} active={c.id === active} select={pick} />}
          empty={<NothingFound query={find.text} noun="caption" onClear={() => setFind({ ...find, text: '' })} />}
        />
      </div>
      <footer className={css.footer}>
        <span className={css.count}>{chosen.length > 1 ? `${chosen.length} selected` : `${captions.length} ${captions.length === 1 ? 'caption' : 'captions'}`}</span>
        {chosen.length > 1 && <>
          <Button size="s" variant="quiet" onClick={() => { commit('Join captions', (p, ctx) => joined(p, ctx, chosen)); }}>Join</Button>
          <Button size="s" variant="quiet" onClick={() => { commit('Delete captions', (p, ctx) => ops.deleteItems(p, ctx, chosen, { ripple: false })); }}>Delete</Button>
        </>}
      </footer>
    </div>
  );
}

import { AudioLines, ChevronDown, ChevronUp, EllipsisVertical, Ear } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { create } from 'zustand';
import { NAMES } from '../app/words';
import { playRange } from '../edit/actions';
import { runCommand } from '../edit/commands';
import { player } from '../engine/player';
import { useRemembered } from '../library/common/remember';
import { messageOf } from '../state/api';
import { getMedia, notify, setRange, undo } from '../state/store';
import { Button, EmptyState, IconButton, Menu, openMenu, Panel, SearchField, toast } from '../ui';
import { useAnalysis, type Analysis } from './analysis';
import { Cleanup, type CleanupKind } from './Cleanup';
import { cutsFor, pauseCuts, type Pause, type Span, type WordSpan } from './cut';
import { cutOut } from './cutting';
import type { HeardWord } from './heard';
import { findText, textOf } from './lines';
import { ListeningStrip } from './ListeningStrip';
import { SpeechChoices } from './SpeechChoices';
import { listenTo, look, useSpeech } from './state';
import { spanOfSelection, TranscriptText, type TextHandle, type TextSelection } from './TranscriptText';
import { speechLanguage, useListening, useSpeechPlace, type SpeechPlace } from './tracks';
import { count, pauseLength } from './words';
import { stop, tryAgain } from './writing';
import css from './TranscriptPanel.module.css';

type View = 'text' | CleanupKind;
/** The text, or one of the lists of what could go. */
const useView = create<{ view: View }>()(() => ({ view: 'text' }));
export const showInTranscript = (view: View): void => useView.setState({ view });

const NOTHING: readonly WordSpan[] = [];

/** The video as a text: what is said on the timeline. Cutting words out of it cuts them out of the video. */
export function TranscriptPanel() {
  const place = useSpeechPlace(), { project: p, files, tracks } = place, listening = useListening(files), known = useSpeech((s) => s.known), language = speechLanguage.use();
  const data = useAnalysis(place), { words } = data, view = useView((s) => s.view);
  const unheard = files.filter((id) => known[id] === null), asked = files.some((id) => known[id]), looking = files.some((id) => !(id in known));
  const listen = () => { void start(unheard, language); };
  const body = (): ReactNode => {
    if (!place.sources.length) return <EmptyState icon={Ear} title="Nobody speaks yet" detail="Put a video or a recording with speech on the timeline. Its words appear here." />;
    if (!asked) return looking ? null : <Start place={place} language={language} onStart={listen} />;
    if (!words.length) return listening?.files.length ? <EmptyState title="The first words appear here in a moment" /> : listening ? null : <EmptyState icon={Ear} title="No speech was found" detail="Check whether the right track is chosen." action={<Button onClick={() => void again(files, language)}>Listen again</Button>} />;
    return view === 'text'
      ? <Text place={place} data={data} onView={showInTranscript} />
      : <Cleanup key={view} kind={view} data={data} onBack={() => showInTranscript('text')} onCut={(label, done, cuts) => { if (cutOut(label, cuts, tracks)) { showInTranscript('text'); toast({ title: done, action: { label: 'Undo', onClick: undo } }); } }} />;
  };
  return (
    <Panel title="Transcript" scroll={false} actions={asked && <More place={place} data={data} language={language} onView={showInTranscript} />}>
      <div className={css.body}>
        {listening && <ListeningStrip listening={listening} onCancel={() => void stop([...listening.files, ...listening.failed])} onRetry={() => void tryAgain(listening.failed, language)} />}
        {asked && unheard.length > 0 && !listening && (
          <p className={css.unheard}><span>{unheard.length === 1 ? `${getMedia(unheard[0])?.name ?? 'One file'} is not in the text yet` : `${unheard.length} files are not in the text yet`}</span><Button size="s" onClick={listen}>Listen</Button></p>
        )}
        <div className={css.view} key={p?.id}>{body()}</div>
      </div>
    </Panel>
  );
}

async function start(files: readonly string[], language: string): Promise<void> {
  try { for (const id of files) await listenTo(id, language); } catch (e) { notify({ kind: 'error', key: 'speech', text: messageOf(e) }); void look(files); }
}
async function again(files: readonly string[], language: string): Promise<void> {
  try { for (const id of files) await listenTo(id, language, true); } catch (e) { notify({ kind: 'error', key: 'speech', text: messageOf(e) }); }
}

function Start({ place, language, onStart }: { place: SpeechPlace; language: string; onStart(): void }) {
  return (
    <div className={css.start}>
      <p className={css.lead}>Cut your video like a text</p>
      <p className={css.explain}>Rushes listens to your video and shows what is said. Choose words and press Delete, and they are gone from the video too.</p>
      <SpeechChoices place={place} language={language} onLanguage={(code) => speechLanguage.set(code)} />
      <Button variant="primary" size="l" wide icon={AudioLines} disabled={!place.files.length} onClick={onStart}>Show what is said</Button>
    </div>
  );
}

function More({ place, data, language, onView }: { place: SpeechPlace; data: Analysis; language: string; onView(v: CleanupKind): void }) {
  const { sources, tracks, setTracks, files } = place, { words } = data;
  return (
    <Menu align="end" trigger={<IconButton icon={EllipsisVertical} label="More for the transcript" />} items={[
      ...(sources.length > 1 ? [
        { kind: 'heading' as const, label: 'Where somebody speaks' },
        ...sources.map((s) => ({ kind: 'check' as const, label: s.label, checked: tracks.includes(s.track), onSelect: () => setTracks(tracks.includes(s.track) ? tracks.filter((t) => t !== s.track) : [...tracks, s.track]) })),
        'separator' as const,
      ] : []),
      { label: NAMES.pauses, disabled: !words.length, onSelect: () => onView('pauses') },
      { label: 'Remove filler words', disabled: !words.length, onSelect: () => onView('fillers') },
      { label: 'Remove first tries', disabled: !data.tries.length, onSelect: () => onView('tries') },
      'separator',
      { label: 'Write captions from speech', onSelect: () => runCommand('write-captions') },
      { label: 'Copy the whole text', disabled: !words.length, onSelect: () => { void copyAll(words); } },
      'separator',
      { label: 'Listen to everything again', onSelect: () => { void again(files, language); } },
    ]} />
  );
}
async function copyAll(words: readonly HeardWord[]): Promise<void> {
  try { await navigator.clipboard.writeText(textOf(words, 0, words.length - 1)); toast({ title: 'The text is copied' }); } catch { notify({ kind: 'error', text: 'The browser did not allow to copy.' }); }
}

function Text({ place, data, onView }: { place: SpeechPlace; data: Analysis; onView(v: CleanupKind): void }) {
  const { words, pauses, fillers, tries } = data, { tracks } = place, fps = place.project?.fps ?? 30, text = useRef<TextHandle>(null);
  const [query, setQuery] = useRemembered('transcript.find', ''), /** null: no place of this search was shown on request yet. */ [at, setAt] = useState<number | null>(null), [selection, setSelection] = useState<TextSelection | null>(null);
  const hits = useMemo(() => (query.trim() ? findText(words, query) : NOTHING), [words, query]), hit = Math.min(at ?? 0, hits.length - 1);
  useKeptSelection(words, selection, setSelection);
  const go = (by: 1 | -1) => {
    if (!hits.length) return;
    const to = at === null && by > 0 ? 0 : (hit + by + hits.length) % hits.length;
    setAt(to);
    setSelection({ anchor: hits[to].from, head: hits[to].to, wide: hits[to].to > hits[to].from });
    text.current?.show(hits[to].from);
    player.seek(Math.round(words[hits[to].from].start * fps));
  };
  const onFindKey = (e: KeyboardEvent) => { if (e.key !== 'Enter' || !hits.length) return; e.preventDefault(); go(e.shiftKey ? -1 : 1); };
  useEffect(() => { setAt(null); if (hits.length) text.current?.show(hits[0].from); }, [query]);

  const cut = useCallback((span: WordSpan) => {
    const place = data.place();
    if (!place) return;
    const n = span.to - span.from + 1, name = n === 1 ? words[span.from].text.replace(/[\p{P}]+$/u, '') : count(n, 'word');
    if (!cutOut(n === 1 ? `Cut “${name}”` : `Cut ${name}`, cutsFor(place, [span]), tracks)) return;
    setRange(null);
    // The cursor stays where the text goes on.
    setSelection({ anchor: span.from, head: span.from, wide: false });
  }, [data, tracks, words]);
  const cutPause = (label: string, cuts: Span[]) => { cutOut(label, cuts, tracks); };
  const onPause = (x: Pause, e: MouseEvent) => {
    const place = data.place();
    if (!place) return;
    openMenu(e, [
      { label: 'Play around it', onSelect: () => { player.seek(Math.round(Math.max(0, x.start - 1) * fps)); player.play(); } },
      'separator',
      x.length > 0.5 && { label: 'Shorten to 0.3 s', onSelect: () => cutPause('Shorten pause', pauseCuts(place, [x], 0.3)) },
      { label: 'Remove the pause', onSelect: () => cutPause('Remove pause', pauseCuts(place, [x], 0.1)) },
      { label: 'Remove all long pauses', onSelect: () => onView('pauses') },
    ], `Pause of ${pauseLength(x.length)}`);
  };
  const sounds = fillers.filter((f) => f.sound).length, span = selection?.wide ? spanOfSelection(selection) : null;
  return (
    <div className={css.text}>
      <div className={css.find}>
        <SearchField value={query} onChange={setQuery} placeholder="Search what is said" onKeyDown={onFindKey} />
        {query.trim() !== '' && <>
          <span className={css.hits} role="status">{hits.length ? `${hit + 1} of ${hits.length}` : 'None'}</span>
          <IconButton icon={ChevronUp} label="Previous place" disabled={!hits.length} onClick={() => go(-1)} />
          <IconButton icon={ChevronDown} label="Next place" disabled={!hits.length} onClick={() => go(1)} />
        </>}
      </div>
      <div className={css.tools} role="group" aria-label="Clean up">
        <Button size="s" onClick={() => onView('pauses')}>Pauses</Button>
        <Button size="s" onClick={() => onView('fillers')}>{sounds ? `Filler words ${sounds}` : 'Filler words'}</Button>
        {tries.length > 0 && <Button size="s" onClick={() => onView('tries')}>{`Said twice ${tries.length}`}</Button>}
      </div>
      <div className={css.flow}><TranscriptText ref={text} data={data} fps={fps} selection={selection} onSelect={setSelection} onCut={cut} onPause={onPause} hits={hits} hit={hit} /></div>
      <footer className={css.foot}>
        <span className={css.count}>{span ? `${count(span.to - span.from + 1, 'word')} chosen` : `${count(words.length, 'word')}${pauses.length ? `, ${count(pauses.length, 'pause')}` : ''}`}</span>
        {span && <><Button size="s" variant="quiet" onClick={playRange}>Play</Button><Button size="s" onClick={() => cut(span)}>Cut out</Button></>}
      </footer>
    </div>
  );
}

/** After somebody has changed the video elsewhere the chosen words may be others: then nothing is chosen any more. */
function useKeptSelection(words: readonly HeardWord[], selection: TextSelection | null, set: (s: TextSelection | null) => void): void {
  const before = useRef(words);
  useEffect(() => {
    const was = before.current;
    before.current = words;
    if (was === words || !selection) return;
    const last = Math.max(selection.anchor, selection.head);
    if (last >= words.length) { set(words.length ? { anchor: words.length - 1, head: words.length - 1, wide: false } : null); return; }
    if (selection.wide && [selection.anchor, selection.head].some((i) => was[i]?.text !== words[i].text || was[i]?.start !== words[i].start)) set(null);
  }, [words]);
}

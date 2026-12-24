// Automatic captions, subtitle files and cutting by transcript.
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.ts';
import { edit, mediaById, state, toast, useStore } from '../store.ts';
import { makeCaptions, parseSrt, removeRanges, timelineWords, toSrt, ref, type Word } from '../ops.ts';
import { onTime, player, seek } from '../engine/player.ts';
import { DEFAULT_CAPTION_STYLE } from '../../../shared/text.ts';
import { FONTS } from '../../../shared/fonts.ts';
import { formatTime } from '../../../shared/timeline.ts';
import { ColorInput, Row, Section, Select, Slider } from './widgets.tsx';
import type { CaptionStyle } from '../../../shared/types.ts';

const LANGUAGES = ['english', 'german', 'spanish', 'french', 'italian', 'portuguese', 'dutch', 'polish', 'turkish', 'russian', 'japanese', 'korean', 'chinese', 'hindi', 'arabic'];
const FILLERS = /^(um+|uh+|uhm+|erm+|hmm+|mhm+|ah+|eh+|ähm*|öhm*)[,.!?…]*$/i;

/** Words per media file, kept while the page is open. */
const cache = new Map<string, Word[]>();

function speechMedia(): string[] {
  const p = state.project!;
  const ids = new Set<string>();
  for (const c of [...p.clips, ...p.audio, ...(p.overlays ?? [])] as any[]) {
    if (c.mediaId && !c.muted && mediaById(c.mediaId)?.hasAudio) ids.add(c.mediaId);
  }
  // Long music beds are not speech; skip sounds that are turned down to duck.
  for (const a of p.audio) if ((a.duck ?? 0) > 0) ids.delete(a.mediaId);
  return [...ids];
}

async function listen(language: string, progress: (s: string) => void): Promise<void> {
  const ids = speechMedia();
  if (!ids.length) throw new Error('There is no sound on the timeline to listen to');
  for (let i = 0; i < ids.length; i++) {
    let t = await api.transcribe(ids[i], language);
    while (t.status === 'running') {
      progress(`Listening to ${mediaById(ids[i])?.name} (${i + 1} of ${ids.length})…`);
      await new Promise((r) => setTimeout(r, 1000));
      t = await api.transcript(ids[i]);
    }
    if (t.status !== 'done') throw new Error(t.error ?? 'Speech could not be recognised');
    cache.set(ids[i], t.words);
  }
}

function Transcript({ words }: { words: (Word & { clip: string })[] }) {
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);
  const [now, setNow] = useState(player.time);
  useEffect(() => onTime(() => setNow(Math.round(player.time * 10) / 10)), []);
  const a = from === null ? -1 : Math.min(from, to ?? from);
  const b = from === null ? -1 : Math.max(from, to ?? from);
  const clear = () => { setFrom(null); setTo(null); };
  const cut = (indices: [number, number][], label: string) => {
    // Sound is cut along with the video only where the removed words come from it; music stays whole.
    const voice = new Set<string>();
    for (const [i, j] of indices) for (const w of words.slice(i, j + 1)) if (w.clip.startsWith('audio:')) voice.add(w.clip.slice(6));
    const ranges = indices.map(([i, j]) => rangeOf(i, j));
    edit(label, (p) => removeRanges(p, ranges, voice));
    clear();
  };
  const rangeOf = (i: number, j: number): [number, number] => {
    const prev = words[i - 1];
    const next = words[j + 1];
    // Cut halfway into the pauses around the words.
    // Do not leave a sliver of a few frames at the very beginning.
    const start = prev ? Math.max(prev.e, words[i].s - 0.15) : words[i].s < 0.4 ? 0 : words[i].s - 0.15;
    const end = next ? Math.min(next.s, words[j].e + 0.15) : words[j].e + 0.15;
    return [Math.min(start, words[i].s), Math.max(end, words[j].e)];
  };
  // While words are selected, Delete means those words, not what is selected on the timeline.
  useEffect(() => {
    if (a < 0) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select') || state.dialog) return;
      if (e.key === 'Escape') clear();
      else if (e.key === 'Delete' || e.key === 'Backspace') cut([[a, b]], 'Cut words');
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Capture runs before the editor's own shortcuts.
    window.addEventListener('keydown', onKey, true);
    // A click anywhere else hands the key back to the timeline.
    const onDown = (e: Event) => { if (!(e.target as HTMLElement).closest('.transcript-section')) clear(); };
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  });
  const fillers = words.map((w, i) => (FILLERS.test(w.t) ? i : -1)).filter((i) => i >= 0);
  return (
    <div class="transcript-section">
    <Section title="Edit by transcript">
      <p class="hint">Click a word to jump to it. Shift-click another to select a passage, then delete it — the video is cut to match.</p>
      <div class="transcript" data-testid="transcript">
        {words.map((w, i) => (
          <>
            {i > 0 && w.s - words[i - 1].e > 1 && <span class="pause">· {(w.s - words[i - 1].e).toFixed(1)}s ·</span>}
            <button type="button" class={`word ${i >= a && i <= b ? 'sel' : ''} ${now >= w.s && now < w.e ? 'now' : ''} ${FILLERS.test(w.t) ? 'filler' : ''}`}
              onClick={(e) => { if (e.shiftKey && from !== null) setTo(i); else { setFrom(i); setTo(null); seek(w.s + 0.001); } }}>{w.t}</button>
          </>
        ))}
      </div>
      <div class="buttons">
        <button type="button" class="btn danger" disabled={a < 0} onClick={() => cut([[a, b]], 'Cut words')}>Delete selected words</button>
        <button type="button" class="btn" disabled={!fillers.length} onClick={() => cut(fillers.map((i) => [i, i]), 'Remove filler words')}>Remove {fillers.length} filler word{fillers.length === 1 ? '' : 's'}</button>
      </div>
    </Section>
    </div>
  );
}

export function Captions() {
  const s = useStore();
  const p = s.project;
  const [busy, setBusy] = useState('');
  const [language, setLanguage] = useState(localStorage.getItem('cutline.language') || (navigator.language.startsWith('de') ? 'german' : 'english'));
  const [speech, setSpeech] = useState(true);
  const [, setVersion] = useState(0);
  useEffect(() => { api.features().then((f) => setSpeech(f.speech)).catch(() => {}); }, []);
  if (!p) return null;
  const captions = [...(p.captions ?? [])].sort((a, b) => a.start - b.start);
  const style = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle };
  const words = timelineWords(p, cache, mediaById);

  const run = async (make: boolean) => {
    setBusy('Starting…');
    localStorage.setItem('cutline.language', language);
    const project = state.project?.id;
    try {
      await listen(language, setBusy);
      if (state.project?.id !== project) return;
      setVersion((v) => v + 1);
      if (make) {
        const found = timelineWords(state.project!, cache, mediaById);
        if (!found.length) toast('No speech was found');
        else {
          const portrait = state.project!.height > state.project!.width;
          edit('Automatic captions', (p) => { p.captions = makeCaptions(found, portrait ? 18 : 38); });
          seek(found[0].s + 0.01);
        }
      }
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy('');
    }
  };
  const setStyle = (change: Partial<CaptionStyle>, key: string) => edit('Caption style', (p) => { p.captionStyle = { ...DEFAULT_CAPTION_STYLE, ...p.captionStyle, ...change }; }, 'cs-' + key);
  const importSrt = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.srt,.vtt';
    input.onchange = async () => {
      const list = parseSrt(await input.files![0].text());
      if (!list.length) return toast('No subtitles found in that file', 'error');
      edit('Import subtitles', (p) => { p.captions = list; });
    };
    input.click();
  };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toSrt(captions)], { type: 'text/plain' }));
    a.download = `${p.name}.srt`;
    a.click();
  };
  const add = () => {
    const at = Math.round(player.time * p.fps) / p.fps;
    edit('Add caption', (p) => (p.captions ??= []).push({ id: Math.random().toString(36).slice(2), start: at, end: at + 2, text: 'New caption' }));
  };

  return (
    <>
      <Section title="Automatic captions">
        <Row label="Spoken language"><Select value={language} options={LANGUAGES.map((l) => [l, l[0].toUpperCase() + l.slice(1)] as [string, string])} onChange={setLanguage} /></Row>
        <button type="button" class="btn primary wide" data-testid="auto-captions" disabled={!!busy || !speech} onClick={() => void run(true)}>{captions.length ? 'Create captions again' : 'Create captions'}</button>
        <button type="button" class="btn wide" disabled={!!busy || !speech} onClick={() => void run(false)}>Transcribe only (to cut by text)</button>
        {busy && <p class="busy">{busy}</p>}
        {!speech && <p class="hint">The speech model is not installed. Run ./setup.sh with an internet connection to add it.</p>}
        <p class="hint">Runs on this computer; nothing is sent anywhere.</p>
      </Section>
      {words.length > 0 && <Transcript words={words} />}
      {captions.length > 0 && (
        <Section title="Style">
          <Row label="Animation"><Select value={style.mode!} options={[['highlight', 'Highlight spoken word'], ['word', 'One word at a time'], ['line', 'Plain']]} onChange={(mode) => setStyle({ mode }, 'mode')} /></Row>
          <Row label="Font"><Select value={style.font!} options={FONTS.map((f) => [f.id, f.label] as [string, string])} onChange={(font) => setStyle({ font }, 'font')} /></Row>
          <Slider label="Size" value={style.size!} min={0.02} max={0.14} step={0.002} format={(v) => String(Math.round(v * 1000))} onChange={(size) => setStyle({ size }, 'size')} />
          <Slider label="Height" value={style.y!} min={0.08} max={0.94} onChange={(y) => setStyle({ y }, 'y')} />
          <Slider label="Outline" value={style.strokeWidth ?? 0} min={0} max={0.2} step={0.005} format={(v) => String(Math.round(v * 100))} onChange={(strokeWidth) => setStyle({ strokeWidth }, 'sw')} />
          <Row label="Text"><ColorInput label="Caption colour" value={style.color!} onChange={(color) => setStyle({ color }, 'c')} /></Row>
          <Row label="Highlight"><ColorInput label="Highlight colour" value={style.highlight!} onChange={(highlight) => setStyle({ highlight }, 'h')} /></Row>
          <Row label="Background"><Select value={style.bg ?? ''} options={[['', 'None'], ['#000000', 'Black box'], ['#ffffff', 'White box']]} onChange={(bg) => setStyle({ bg: bg || null }, 'bg')} /></Row>
        </Section>
      )}
      <Section title={`Captions (${captions.length})`} closed={words.length > 0}>
        <div class="buttons">
          <button type="button" class="btn" onClick={add}>Add one</button>
          <button type="button" class="btn" onClick={importSrt}>Import SRT</button>
          <button type="button" class="btn" disabled={!captions.length} onClick={download}>Save SRT</button>
          <button type="button" class="btn danger" disabled={!captions.length} onClick={() => edit('Remove captions', (p) => { p.captions = []; })}>Remove all</button>
        </div>
        <div class="caption-list">
          {captions.map((c) => (
            <div class={`caption-row ${s.selection.has(ref('caption', c.id)) ? 'sel' : ''}`} key={c.id}>
              <button type="button" class="time" onClick={() => { seek(c.start + 0.001); state.selection = new Set([ref('caption', c.id)]); }}>{formatTime(c.start, p.fps, false)}</button>
              <input aria-label="Caption text" value={c.text} onInput={(e) => { const text = e.currentTarget.value; edit('Edit caption', (p) => { const x = p.captions!.find((y) => y.id === c.id); if (x) x.text = text; }, 'cap-' + c.id); }} />
              <button type="button" class="x" title="Delete caption" aria-label="Delete caption" onClick={() => edit('Delete caption', (p) => { p.captions = p.captions!.filter((y) => y.id !== c.id); })}>×</button>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}



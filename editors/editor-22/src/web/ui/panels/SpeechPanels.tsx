// Auto captions and editing by transcript.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Captions, FileDown, FileUp, Scissors, Trash2, Wand2, AudioLines, Eraser } from 'lucide-react';
import type { Title } from '../../../shared/model.ts';
import { CAPTION_PRESETS } from '../../../shared/presets.ts';
import { drawTitle, type Ctx, type Surface } from '../../../shared/text.ts';
import { cutRanges, newId } from '../../../shared/ops.ts';
import { formatClock } from '../../../shared/time.ts';
import { edit, get, mediaLookup, setModal, setPrefs, toast, useStore } from '../../store.ts';
import { doUndo, setTitleText } from '../../actions.ts';
import {
  captionsOf, captionTitle, captionTrack, groupWords, isFiller, loadTranscripts, parseSrt, restyle, speechClips, spreadWords, timelineWords,
  toSrt, transcribe, type Word,
} from '../../speech.ts';
import { playback } from '../../engine/preview.ts';
import { transport } from '../../engine/transport.ts';
import { Button, Select } from '../controls.tsx';

const LANGUAGES = [
  ['auto', 'Detect automatically'], ['en', 'English'], ['de', 'German'], ['es', 'Spanish'], ['fr', 'French'], ['it', 'Italian'],
  ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['tr', 'Turkish'], ['ru', 'Russian'], ['uk', 'Ukrainian'],
  ['sv', 'Swedish'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'],
] as const;

function LanguageSelect() {
  const language = useStore((s) => s.prefs.captionLanguage);
  return <Select inline label="Spoken language" value={language} options={LANGUAGES.map(([value, label]) => ({ value: value as string, label }))} onChange={(v) => setPrefs({ captionLanguage: v })} />;
}

/** The transcripts for everything that speaks, plus a way to create them. */
function useTranscripts() {
  const data = useStore((s) => s.data)!;
  const media = useStore((s) => s.media);
  const language = useStore((s) => s.prefs.captionLanguage);
  const [version, setVersion] = useState(0);
  const [progress, setProgress] = useState<{ value: number; name: string } | null>(null);
  const ids = [...new Set(speechClips(data, media).map((c) => c.mediaId))];
  const key = ids.join() + language;

  useEffect(() => {
    void loadTranscripts(ids, language).then((changed) => changed && setVersion((v) => v + 1));
  }, [key]);

  const run = async (): Promise<boolean> => {
    if (!ids.length) {
      toast('Put a video or recording with speech on the timeline first.');
      return false;
    }
    setProgress({ value: 0, name: '' });
    try {
      await transcribe(ids, language, (value, id) => setProgress({ value, name: get().media[id]?.name ?? '' }));
      setVersion((v) => v + 1);
      return true;
    } catch (err) {
      toast((err as Error).message, 'error');
      return false;
    } finally {
      setProgress(null);
    }
  };

  const words = useMemo(() => timelineWords(data, media, language), [data, media, language, version]);
  return { ids, words, progress, run };
}

function Progress({ progress }: { progress: { value: number; name: string } }) {
  return (
    <div className="upload" data-testid="transcribing">
      <span className="name">Listening{progress.name ? ` to ${progress.name}` : ''}…</span>
      <span className="meta">{Math.round(progress.value * 100)}%</span>
      <div className="progress">
        <i style={{ width: `${Math.max(3, progress.value * 100)}%` }} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- captions

function replaceCaptions(titles: Title[], label: string): void {
  edit(label, (p) => {
    p.titles = [...p.titles.filter((t) => !t.caption), ...titles];
  }, { selection: [] });
}

function makeCaptions(words: Word[], presetId: string): void {
  const d = get().data!;
  const preset = CAPTION_PRESETS.find((p) => p.id === presetId) ?? CAPTION_PRESETS[0];
  const track = captionTrack(d);
  const titles = groupWords(words, preset.maxWords).map((cue) => captionTitle(cue, preset.id, track, d.fps));
  if (!titles.length) {
    toast('No speech was found.');
    return;
  }
  replaceCaptions(titles, 'Captions');
  toast(`Added ${titles.length} captions. Edit any of them below or on the picture.`, 'ok');
}

function StyleTile({ id, name, on }: { id: string; name: string; on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const surface = useRef<Surface | null>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const preset = CAPTION_PRESETS.find((p) => p.id === id)!;
    const title: Title = {
      id,
      text: 'say it loud',
      start: 0,
      end: 2,
      x: 0.5,
      y: 0.5,
      size: 0.17,
      color: '#ffffff',
      ...preset.style,
      words: [
        { t: 0, d: 0.5, text: 'say' },
        { t: 0.5, d: 0.5, text: 'it' },
        { t: 1, d: 0.8, text: 'loud' },
      ],
      caption: true,
    };
    title.x = 0.5;
    title.y = 0.5;
    title.size = 0.17;
    const draw = () => {
      if (!surface.current) {
        const scratch = document.createElement('canvas');
        scratch.width = canvas.width;
        scratch.height = canvas.height;
        surface.current = { canvas: scratch, ctx: scratch.getContext('2d') as unknown as Ctx };
      }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      drawTitle(ctx as unknown as Ctx, title, 0.7, 2, canvas.width, canvas.height, () => surface.current!);
    };
    draw();
    void document.fonts.ready.then(draw);
    const later = window.setTimeout(draw, 600);
    return () => clearTimeout(later);
  }, [id]);
  return (
    <button
      type="button"
      className={`tile ${on ? 'on' : ''}`}
      data-testid={`caption-style-${id}`}
      onClick={() => {
        setPrefs({ captionStyle: id });
        const d = get().data!;
        if (captionsOf(d).length) replaceCaptions(captionsOf(d).map((t) => restyle(t, id)), 'Caption style');
      }}
    >
      <div className="art">
        <canvas ref={ref} width={320} height={180} />
      </div>
      <span>{name}</span>
    </button>
  );
}

function CaptionRow({ title, now }: { title: Title; now: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (now && transport.playing) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [now]);
  return (
    <div ref={ref} className={`caption-row ${now ? 'on' : ''}`}>
      <button type="button" className="time" onClick={() => transport.seek(title.start + 0.02)}>
        {formatClock(title.start)}
      </button>
      <textarea aria-label={`Caption at ${formatClock(title.start)}`} rows={1} value={title.text} onFocus={() => !transport.playing && transport.seek(title.start + 0.02)} onChange={(e) => setTitleText(title.id, e.target.value)} />
      <button type="button" className="reset" aria-label="Delete caption" onClick={() => edit('Delete caption', (p) => void (p.titles = p.titles.filter((t) => t.id !== title.id)))}>
        <Trash2 size={12} />
      </button>
    </div>
  );
}

function downloadSrt(captions: Title[], name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toSrt(captions)], { type: 'application/x-subrip' }));
  a.download = `${name}.srt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function importSrt(presetId: string): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.srt,.vtt';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const cues = parseSrt(await file.text());
    if (!cues.length) {
      toast('No captions found in this file.', 'error');
      return;
    }
    const d = get().data!;
    const preset = CAPTION_PRESETS.find((p) => p.id === presetId) ?? CAPTION_PRESETS[0];
    const track = captionTrack(d);
    replaceCaptions(
      cues.map((c) =>
        restyle({ id: newId('t'), text: c.text, start: c.start, end: c.end, track, caption: true, words: spreadWords(c.text, c.end - c.start), x: 0, y: 0, size: 0, color: '' }, preset.id),
      ),
      'Import captions',
    );
  };
  input.click();
}

export function CaptionsPanel() {
  const data = useStore((s) => s.data)!;
  const style = useStore((s) => s.prefs.captionStyle);
  const { words, progress, run } = useTranscripts();
  const captions = captionsOf(data);
  const [now, setNow] = useState<string | null>(null);
  const captionsRef = useRef(captions);
  captionsRef.current = captions;

  useEffect(() => playback.onTime((t) => setNow(captionsRef.current.find((c) => t >= c.start - 0.01 && t < c.end)?.id ?? null)), []);

  return (
    <>
      <div className="panel-header">
        <h3>Captions</h3>
      </div>
      <div className="panel-body">
        <LanguageSelect />
        <Button
          variant="primary"
          icon={Wand2}
          wide
          disabled={!!progress}
          onClick={() =>
            void run().then((ok) => {
              if (ok) makeCaptions(timelineWords(get().data!, get().media, get().prefs.captionLanguage), get().prefs.captionStyle);
            })
          }
        >
          {captions.length ? 'Generate again' : 'Generate captions'}
        </Button>
        {progress && <Progress progress={progress} />}
        {!progress && !words.length && !captions.length && <p className="panel-note">Speech in your video is turned into captions on this computer. Nothing is uploaded anywhere else.</p>}
        <div className="group-title">Style</div>
        <div className="tile-grid">
          {CAPTION_PRESETS.map((p) => (
            <StyleTile key={p.id} id={p.id} name={p.name} on={style === p.id} />
          ))}
        </div>
        <div className="button-row">
          <Button icon={FileUp} onClick={() => importSrt(style)}>
            Import .srt
          </Button>
          <Button icon={FileDown} disabled={!captions.length} onClick={() => downloadSrt(captions, data.name)}>
            Export .srt
          </Button>
        </div>
        {captions.length > 0 && (
          <>
            <div className="group-title">{captions.length} captions</div>
            <div className="list">
              {captions.map((c) => (
                <CaptionRow key={c.id} title={c} now={c.id === now} />
              ))}
            </div>
            <Button variant="danger" icon={Trash2} onClick={() => replaceCaptions([], 'Remove captions')}>
              Remove all captions
            </Button>
          </>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- transcript

/** Cuts the given words (with the little silence around them) out of the edit. */
function cutWords(words: Word[], chosen: Set<number>, label: string): void {
  const ranges: [number, number][] = [];
  for (let i = 0; i < words.length; i++) {
    if (!chosen.has(i)) continue;
    let j = i;
    while (chosen.has(j + 1)) j++;
    // Keep a breath of silence on either side.
    const before = words[i - 1];
    const after = words[j + 1];
    const from = before ? Math.max(before.end, words[i].start - 0.08) : Math.max(0, words[i].start - 0.08);
    const to = after ? Math.min(after.start, words[j].end + 0.08) : words[j].end + 0.08;
    ranges.push([from, to]);
    i = j;
  }
  if (!ranges.length) return;
  let removed = 0;
  edit(label, (p) => {
    removed = cutRanges(p, ranges, mediaLookup);
  }, { selection: [] });
  toast(`Cut ${removed.toFixed(1)} seconds from the video.`, 'ok', { label: 'Undo', run: doUndo });
}

export function TranscriptPanel() {
  const { ids, words, progress, run } = useTranscripts();
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const anchor = useRef(0);
  const [now, setNow] = useState(-1);
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const fillers = words.map((w, i) => (isFiller(w.text) ? i : -1)).filter((i) => i >= 0);

  useEffect(() => setChosen(new Set()), [words]);
  useEffect(
    () =>
      playback.onTime((t) => {
        const list = wordsRef.current;
        let found = -1;
        for (let i = 0; i < list.length; i++) {
          if (list[i].start <= t + 0.01) found = i;
          else break;
        }
        setNow(found >= 0 && t < list[found].end + 0.2 ? found : -1);
      }),
    [],
  );

  const click = (e: React.MouseEvent, i: number) => {
    if (e.shiftKey) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)];
      setChosen(new Set(Array.from({ length: b - a + 1 }, (_, k) => a + k)));
      return;
    }
    anchor.current = i;
    setChosen(new Set([i]));
    transport.seek(words[i].start + 0.01);
  };

  return (
    <>
      <div className="panel-header">
        <h3>Edit by transcript</h3>
      </div>
      <div
        className="panel-body"
        tabIndex={-1}
        onKeyDown={(e) => {
          if ((e.key === 'Delete' || e.key === 'Backspace') && chosen.size) {
            e.preventDefault();
            e.stopPropagation();
            cutWords(words, chosen, 'Cut words');
          }
        }}
      >
        <LanguageSelect />
        <Button variant={words.length ? 'secondary' : 'primary'} icon={Captions} disabled={!!progress || !ids.length} onClick={() => void run()} wide>
          {words.length ? 'Transcribe new clips' : 'Transcribe'}
        </Button>
        <Button icon={AudioLines} onClick={() => setModal({ type: 'silence' })} wide>
          Remove silences…
        </Button>
        {progress && <Progress progress={progress} />}
        {!words.length && !progress && <p className="panel-note">{ids.length ? 'Transcribe to edit your video like a document: select words and delete them.' : 'Put a video or recording with speech on the timeline first.'}</p>}
        {words.length > 0 && (
          <>
            <p className="panel-note">Click a word to jump to it, shift-click to select a passage, then delete it. The video is cut to match.</p>
            <div className="transcript" data-testid="transcript">
              {words.map((w, i) => {
                const pause = i > 0 ? w.start - words[i - 1].end : 0;
                return (
                  <span key={i}>
                    {pause > 1.2 && <br />}
                    <span className={`word ${chosen.has(i) ? 'sel' : ''} ${now === i ? 'now' : ''} ${isFiller(w.text) ? 'filler' : ''}`} role="button" tabIndex={0} onClick={(e) => click(e, i)}>
                      {w.text}
                    </span>{' '}
                  </span>
                );
              })}
            </div>
            <div className="transcript-bar">
              <Button variant="primary" icon={Scissors} disabled={!chosen.size} onClick={() => cutWords(words, chosen, 'Cut words')}>
                Cut {chosen.size || ''} {chosen.size === 1 ? 'word' : 'words'}
              </Button>
              <Button icon={Eraser} disabled={!fillers.length} onClick={() => cutWords(words, new Set(fillers), 'Remove filler words')}>
                Remove {fillers.length} {fillers.length === 1 ? 'filler' : 'fillers'}
              </Button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

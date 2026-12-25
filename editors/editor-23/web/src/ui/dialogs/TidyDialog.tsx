// "Tidy up": cut long pauses and filler words from the whole video, with a preview of
// exactly what goes, in one undo step.
import { LoaderCircle, Mic, Scissors } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { create } from 'zustand';
import { api } from '../../api.ts';
import { isLockedKey, spokenWords } from '../../state/ops.ts';
import type { MediaById } from '../../state/ops.ts';
import { player, useEditor } from '../../state/store.ts';
import { clipDuration, clipEnd, projectDuration, speedOf } from '../../../../shared/timeline.ts';
import { RMS_WINDOW } from '../../../../shared/types.ts';
import type { AudioAnalysis, CaptionWord, Project, TimedSound } from '../../../../shared/types.ts';
import { Modal } from '../common/Modal.tsx';
import { Select, Toggle } from '../common/fields.tsx';
import { Slider, secs } from '../common/Slider.tsx';
import { cutRanges, normalizeRanges, rangesLength, swallowQuiet } from '../cut.ts';
import type { Range } from '../cut.ts';
import { clock, plural, timecode } from '../format.ts';
import { analysisOf } from '../inspector/Silence.tsx';
import { FILLERS, LANGUAGES, allWords, findFillers, wordRanges } from '../library/captions.ts';
import { mapSpeech, spokenClips } from '../library/captionText.ts';
import { loadPref, savePref } from '../prefs.ts';

interface TidyState {
  open: boolean;
  /** what would be cut right now, shown on the timeline behind the dialog */
  preview: Range[];
}
export const useTidy = create<TidyState>()(() => ({ open: false, preview: [] }));

export function openTidy(): void {
  const { project, toast } = useEditor.getState();
  if (!project) return;
  if (!project.clips.length) return toast('Add a video to the main track first.');
  if (isLockedKey(project, 'main')) return toast('The main track is locked. Unlock it in the timeline first.');
  player.pause();
  useTidy.setState({ open: true, preview: [] });
}

const close = () => useTidy.setState({ open: false, preview: [] });

// ---------------------------------------------------------------- what is heard

/** the file and source-time offset an item's sound comes from */
const soundOf = (c: TimedSound) => (c.soundFrom ? { id: c.soundFrom.mediaId, offset: c.soundFrom.offset } : { id: c.mediaId, offset: 0 });

/** everything speech can come from: video clips and recorded voice, not music or effects */
function speechItems(p: Project, media: MediaById): TimedSound[] {
  const audible = (c: TimedSound) => !c.muted && c.volume > 0 && (!!c.soundFrom || !!media[c.mediaId]?.hasAudio);
  const hidden = (key: string) => !!p.tracks?.[key]?.muted;
  return [
    ...(hidden('main') ? [] : spokenClips(p.clips, media)),
    ...spokenClips((p.overlays ?? []).filter((c) => !hidden(`overlay-${c.track}`)), media),
    ...p.audio.filter((a) => a.role === 'voice' && !hidden(`audio-${a.track ?? 0}`) && audible(a)),
  ];
}

interface Envelope {
  /** loudest level per 20 ms of the video; -1 where nothing could speak */
  level: Float32Array;
  step: number;
}

function envelope(items: TimedSound[], analyses: Record<string, AudioAnalysis>, length: number): Envelope {
  const step = RMS_WINDOW;
  const level = new Float32Array(Math.ceil(length / step)).fill(-1);
  for (const c of items) {
    const { id, offset } = soundOf(c);
    const rms = analyses[id]?.rms;
    if (!rms) continue;
    const speed = speedOf(c);
    const first = Math.max(0, Math.round(c.start / step));
    const last = Math.min(level.length, Math.round(clipEnd(c) / step));
    for (let i = first; i < last; i++) {
      // the loudest window of the source that plays during this step
      const from = Math.floor((c.in + offset + (i * step - c.start) * speed) / step + 1e-6);
      let v = 0;
      for (let w = from; w < from + Math.max(1, Math.round(speed)); w++) v = Math.max(v, rms[w] ?? 0);
      level[i] = Math.max(level[i], v * Math.min(1, c.volume));
    }
  }
  return { level, step };
}

/** nothing to hear between a and b; the edges are left out, where the next word may begin */
function silentBetween({ level, step }: Envelope, db: number, a: number, b: number): boolean {
  const threshold = 10 ** (db / 20);
  const first = Math.ceil(a / step - 1e-6), last = Math.floor(b / step + 1e-6);
  const margin = last - first > 4 ? 1 : 0;
  for (let i = first + margin; i < last - margin; i++) if (!(level[i] >= 0 && level[i] < threshold)) return false;
  return true;
}

interface Settings {
  db: number;
  pause: number;
  pad: number;
}
const DEFAULTS: Settings = { db: -38, pause: 0.5, pad: 0.1 };

function pauses({ level, step }: Envelope, s: Settings, length: number): Range[] {
  const threshold = 10 ** (s.db / 20);
  const out: Range[] = [];
  let from = -1;
  for (let i = 0; i <= level.length; i++) {
    const quiet = i < level.length && level[i] >= 0 && level[i] < threshold;
    if (quiet && from < 0) from = i;
    if (quiet || from < 0) continue;
    let a = from * step, b = Math.min(length, i * step);
    from = -1;
    if (b - a < s.pause - 1e-9) continue;
    if (a > 1e-3) a += s.pad;
    if (b < length - 1e-3) b -= s.pad;
    if (b - a > 0.08) out.push({ start: a, end: b });
  }
  return out;
}

interface Cut extends Range {
  key: string;
  label: string;
  kind: 'pause' | 'word';
}

// ---------------------------------------------------------------- dialog

export function TidyDialog() {
  const open = useTidy((s) => s.open);
  return open ? <Dialog /> : null;
}

type Heard = ReturnType<typeof mapSpeech>;

/** transcribes the speech of the video without adding captions */
async function listen(language: string, onProgress: (p: number) => void, cancelled: () => boolean): Promise<Heard | null> {
  const { project, media } = useEditor.getState();
  if (!project) return null;
  const sources = speechItems(project, media);
  // a synced clip is listened to in the microphone's file, at its own times
  const asPlayed = sources.map((c) => (c.soundFrom ? { ...c, mediaId: c.soundFrom.mediaId, in: c.in + c.soundFrom.offset, out: c.out + c.soundFrom.offset } : c));
  const ids = [...new Set(asPlayed.map((c) => c.mediaId))];
  const transcripts: Record<string, { text: string; start: number; end: number }[]> = {};
  for (const [i, id] of ids.entries()) {
    let job = await api.transcribe(id, language === 'auto' ? undefined : language);
    while (job.status === 'queued' || job.status === 'running') {
      if (cancelled()) return null;
      onProgress((i + job.progress) / ids.length);
      await new Promise((r) => setTimeout(r, 700));
      job = await api.getJob(job.id);
    }
    if (job.status === 'failed') throw new Error(job.error ?? 'The speech could not be transcribed.');
    transcripts[id] = job.words ?? [];
  }
  return cancelled() ? null : mapSpeech(asPlayed, transcripts);
}

/** words listened to in this visit, kept until what is heard changes */
let heard: ({ stamp: string } & Heard) | null = null;
const stampOf = (p: Project, media: MediaById) => JSON.stringify([p.id, speechItems(p, media).map((c) => [c.id, c.start, c.in, c.out, c.speed, soundOf(c)])]);

function Dialog() {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  const [settings, setSettings] = useState<Settings>(() => ({ ...DEFAULTS, ...loadPref('silence', DEFAULTS) }));
  const [cutPauses, setCutPauses] = useState(() => loadPref('tidy-pauses', true));
  const [cutWords, setCutWords] = useState(() => loadPref('tidy-fillers', true));
  const [fillers, setFillers] = useState<string[]>(() => loadPref('tidy-filler-kinds', FILLERS.filter((f) => f.on).map((f) => f.id)));
  const [language, setLanguage] = useState(() => loadPref('tidy-language', 'auto'));
  const [analyses, setAnalyses] = useState<Record<string, AudioAnalysis>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [own, setOwn] = useState<Heard | null>(() => (heard?.stamp === stampOf(project, media) ? heard : null));
  const [progress, setProgress] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  const items = useMemo(() => speechItems(project, media), [project, media]);
  const ids = [...new Set(items.map((c) => soundOf(c).id))];
  const length = projectDuration(project);

  useEffect(() => {
    for (const id of ids) {
      analysisOf(id)
        .then((a) => alive.current && setAnalyses((all) => (all[id] ? all : { ...all, [id]: a })))
        .catch((e) => alive.current && setFailed((e as Error).message));
    }
  }, [ids.join()]);

  const measured = ids.every((id) => analyses[id]);
  const env = useMemo(() => envelope(items, analyses, length), [items, analyses, length]);

  // words come from the captions when there are some, else from listening now
  const captionWords = spokenWords(project).length > 0;
  const words = useMemo(() => {
    const list = captionWords ? allWords(project.captions) : (own?.words ?? []).map((w, index) => ({ ...w, caption: '', index }));
    return list;
  }, [project, own, captionWords]);

  const pauseCuts: Cut[] = useMemo(
    () => (cutPauses && measured ? pauses(env, settings, length).map((r) => ({ ...r, key: `p:${r.start.toFixed(2)}`, kind: 'pause' as const, label: 'Pause' })) : []),
    [env, settings, length, cutPauses, measured],
  );
  const found = useMemo(() => findFillers(words, new Set(fillers)), [words, fillers]);
  const wordCuts: Cut[] = useMemo(() => {
    if (!cutWords || !found.size) return [];
    // not where someone on another sound track is saying something else: that would go too
    const free = (r: Range) => !own?.over.some((o) => o.start < r.end - 0.05 && o.end > r.start + 0.05);
    return wordRanges(words, found).filter(free).map((r) => ({
      ...r,
      key: `w:${r.start.toFixed(2)}`,
      kind: 'word' as const,
      label: `“${words.filter((w, i) => found.has(i) && w.start >= r.start - 0.01 && w.end <= r.end + 0.01).map((w) => w.text.replace(/[.,!?]+$/, '')).join(' ')}”`,
    }));
  }, [words, found, cutWords, own]);

  const all = [...pauseCuts, ...wordCuts].sort((a, b) => a.start - b.start);
  const chosen = all.filter((c) => !skipped.has(c.key));
  // the words that stay, so that none of them is swallowed as a leftover
  const kept = words.filter((_, i) => !(cutWords && found.has(i)));
  // the cuts as they will be made: without flashes of silent footage left between them
  const wanted = chosen.length ? normalizeRanges(project, chosen, kept) : [];
  const cuts = measured && wanted.length
    ? normalizeRanges(project, swallowQuiet(project, wanted, kept, (a, b) => silentBetween(env, settings.db, a, b)), kept)
    : wanted;
  const removed = rangesLength(cuts);

  const signature = cuts.map((r) => `${r.start.toFixed(3)}-${r.end.toFixed(3)}`).join();
  useEffect(() => {
    useTidy.setState({ preview: cuts });
  }, [signature]);

  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    savePref('silence', next);
  };

  const run = async () => {
    savePref('tidy-language', language);
    setProgress(0);
    setFailed(null);
    try {
      const stamp = stampOf(project, media);
      const result = await listen(language, (p) => alive.current && setProgress(p), () => !alive.current);
      if (!result || !alive.current) return;
      heard = { stamp, ...result };
      setOwn(result);
      if (!result.words.length) setFailed('No speech was found.');
    } catch (e) {
      if (alive.current) setFailed((e as Error).message);
    } finally {
      if (alive.current) setProgress(null);
    }
  };

  const apply = () => {
    const state = useEditor.getState();
    state.apply('Tidy up', (d) => cutRanges(d, state.media, cuts, kept));
    state.select([]);
    state.toast(`Cut ${removed.toFixed(1)} s out of the video in ${plural(cuts.length, 'place')}. Undo brings it all back.`, 'success');
    heard = null;
    close();
  };

  return (
    <Modal
      title="Tidy up"
      onClose={close}
      width={640}
      className="tidy"
      footer={
        <>
          <span className="tidy-sum" aria-live="polite">
            {cuts.length ? `${plural(cuts.length, 'cut')}, ${removed.toFixed(1)} s shorter: ${clock(length)} becomes ${clock(length - removed)}` : 'Nothing to cut'}
          </span>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" data-autofocus disabled={!cuts.length} onClick={apply}>
            <Scissors size={13} /> Cut {cuts.length ? plural(cuts.length, 'place') : ''}
          </button>
        </>
      }
    >
      <div className="tidy-options">
        <section>
          <Toggle label="Cut long pauses" checked={cutPauses} onChange={(v) => (setCutPauses(v), savePref('tidy-pauses', v))} />
          {cutPauses && (
            <>
              <Slider label="Quieter than" value={settings.db} min={-60} max={-20} step={1} def={DEFAULTS.db} onChange={(db) => change({ db })} format={(v) => `${v} dB`} parse={(s) => (Number.isFinite(parseFloat(s)) ? parseFloat(s) : null)} />
              <Slider label="Longer than" value={settings.pause} min={0.2} max={3} step={0.05} def={DEFAULTS.pause} onChange={(pause) => change({ pause })} {...secs} />
              <Slider label="Keep around" value={settings.pad} min={0} max={0.5} step={0.01} def={DEFAULTS.pad} onChange={(pad) => change({ pad })} {...secs} />
            </>
          )}
        </section>
        <section>
          <Toggle label="Cut filler words" checked={cutWords} onChange={(v) => (setCutWords(v), savePref('tidy-fillers', v))} />
          {cutWords && (
            <>
              {!words.length && (
                <>
                  <p className="hint">The words are needed first. This takes a moment and does not add captions.</p>
                  <div className="tidy-listen">
                    <Select<string> label="Spoken language" value={language} onChange={setLanguage} options={LANGUAGES} />
                    <button className="btn" disabled={progress !== null} onClick={() => void run()}>
                      {progress === null ? <Mic size={13} /> : <LoaderCircle size={13} className="spin" />}
                      {progress === null ? 'Listen for filler words' : `Listening… ${Math.round(progress * 100)}%`}
                    </button>
                  </div>
                </>
              )}
              {words.length > 0 && (
                <div className="tidy-fillers">
                  {FILLERS.map((f) => {
                    const count = findFillers(words, new Set([f.id])).size;
                    return (
                      <label key={f.id} className={count ? '' : 'none'}>
                        <input
                          type="checkbox"
                          checked={fillers.includes(f.id)}
                          onChange={(e) => {
                            const next = e.target.checked ? [...fillers, f.id] : fillers.filter((x) => x !== f.id);
                            setFillers(next);
                            savePref('tidy-filler-kinds', next);
                          }}
                        />
                        {f.label} <small>{count}</small>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      </div>
      {failed && <p className="tidy-error" role="alert">{failed}</p>}
      {!measured && !failed && (
        <p className="hint"><LoaderCircle size={13} className="spin" /> Listening to the sound…</p>
      )}
      {!items.length && <p className="hint">No clip on the timeline has sound to listen to.</p>}
      <Preview env={env} cuts={cuts} length={length} threshold={cutPauses ? 10 ** (settings.db / 20) : null} />
      {all.length > 0 && (
        <ul className="tidy-list" aria-label="What will be cut">
          {all.map((c) => (
            <li key={c.key}>
              <input
                type="checkbox"
                aria-label={`Cut ${c.label} at ${timecode(c.start, project.fps)}`}
                checked={!skipped.has(c.key)}
                onChange={(e) => {
                  const next = new Set(skipped);
                  if (e.target.checked) next.delete(c.key);
                  else next.add(c.key);
                  setSkipped(next);
                }}
              />
              <button type="button" onClick={() => useEditor.getState().seek(Math.max(0, c.start - 0.5))} data-tip="Show this spot in the preview">
                <time>{timecode(c.start, project.fps)}</time>
                <span>{c.label}</span>
                <small>{(c.end - c.start).toFixed(2)} s</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** the loudness of the whole video, with what will be cut in red; click to look there */
function Preview({ env, cuts, length, threshold }: { env: Envelope; cuts: Range[]; length: number; threshold: number | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playhead = useEditor((s) => s.playhead);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const k = window.devicePixelRatio || 1;
    const w = c.clientWidth || 600, h = c.clientHeight || 72;
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    const g = c.getContext('2d')!;
    g.scale(k, k);
    const x = (t: number) => (t / length) * w;
    g.fillStyle = 'rgba(255,77,94,.3)';
    for (const r of cuts) g.fillRect(x(r.start), 0, Math.max(1, x(r.end) - x(r.start)), h);
    // the scale fits the loudest speech, so that quiet recordings can be read too
    const loud = [...env.level].filter((v) => v > 0).sort((a, b) => a - b);
    const top = Math.max(0.02, loud[Math.floor(loud.length * 0.99)] ?? 1);
    const per = env.level.length / w;
    for (let px = 0; px < w; px++) {
      let v = -1;
      for (let i = Math.floor(px * per); i < Math.max(Math.floor(px * per) + 1, (px + 1) * per); i++) v = Math.max(v, env.level[i] ?? -1);
      if (v < 0) continue;
      const bar = Math.max(1, Math.min(1, Math.sqrt(v / top)) * (h - 6));
      const gone = cuts.some((r) => x(r.start) <= px && x(r.end) >= px + 1);
      g.fillStyle = gone ? '#ff4d5e' : '#8d93a5';
      g.fillRect(px, h - bar, 1, bar);
    }
    if (threshold !== null) {
      g.fillStyle = 'rgba(255,255,255,.35)';
      g.fillRect(0, h - Math.min(1, Math.sqrt(threshold / top)) * (h - 6), w, 1);
    }
    g.fillStyle = '#fff';
    g.fillRect(Math.round(x(playhead)), 0, 1, h);
  }, [env, cuts, length, threshold, playhead]);
  const seek = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    useEditor.getState().seek(((e.clientX - box.left) / box.width) * length);
  };
  return <canvas ref={canvas} className="tidy-preview" role="img" aria-label={`${plural(cuts.length, 'cut')} shown on the loudness of the video`} onPointerDown={seek} />;
}

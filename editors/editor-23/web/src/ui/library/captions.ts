// Turning speech into captions on the timeline.
import { create } from 'zustand';
import { ApiError, api } from '../../api.ts';
import { loadPref, savePref } from '../prefs.ts';
import { footageEnd, uid } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipDuration } from '../../../../shared/timeline.ts';
import type { Caption, CaptionWord, ProjectData, TimedSound } from '../../../../shared/types.ts';
import type { MediaById } from '../../state/ops.ts';
import { cutRanges, normalizeRanges, rangesLength } from '../cut.ts';
import type { Range } from '../cut.ts';
import { plural } from '../format.ts';
import { captionsForNew, groupWords, mapWords, soundIdOf, spokenClips, withoutDismissed } from './captionText.ts';
import type { Transcripts } from './captionText.ts';
import { liftLowTitles } from './titlePlace.ts';
import { FILLERS, findFillers, retype, runRanges } from './transcript.ts';

export { groupWords, mapWords };
export { FILLERS, findFillers, retype };

export const LANGUAGES: { value: string; label: string }[] = [
  { value: 'auto', label: 'Detect the language' },
  { value: 'en', label: 'English' },
  { value: 'de', label: 'German' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'it', label: 'Italian' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'nl', label: 'Dutch' },
  { value: 'pl', label: 'Polish' },
  { value: 'sv', label: 'Swedish' },
  { value: 'tr', label: 'Turkish' },
  { value: 'ru', label: 'Russian' },
  { value: 'uk', label: 'Ukrainian' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'zh', label: 'Chinese' },
  { value: 'ar', label: 'Arabic' },
];

interface JobState {
  running: boolean;
  progress: number;
  stage: string;
}
export const useCaptionJob = create<JobState>()(() => ({ running: false, progress: 0, stage: '' }));

/** the sounds that carry speech: the main track, and voice recordings */
export function speechSources(p: ProjectData, media: MediaById): TimedSound[] {
  const audible = (c: TimedSound) => !!media[soundIdOf(c)]?.hasAudio && !c.muted && c.volume > 0;
  const main = p.tracks?.main?.muted ? [] : spokenClips(p.clips, media);
  const voices = p.audio.filter((a) => a.role === 'voice' && audible(a) && !p.tracks?.[`audio-${a.track ?? 0}`]?.muted);
  return [...main, ...voices];
}

let token = 0;
/** the video the running job captions */
let runningFor: string | null = null;

/**
 * What was asked for and not finished, per video, so that a reload or a look at another video
 * does not lose minutes of listening: the server keeps working, and the answer is fetched later.
 */
interface Wanted {
  language: string;
  onlyNew: boolean;
  /** there were captions when it was asked for */
  had: boolean;
  at: number;
}
const allWanted = () => loadPref<Record<string, Wanted>>('captionsWanted', {});
function want(projectId: string, wanted: Wanted | null): void {
  const all = allWanted();
  if (wanted) all[projectId] = wanted;
  else delete all[projectId];
  savePref('captionsWanted', all);
}

function stop(): void {
  token++;
  runningFor = null;
  useCaptionJob.setState({ running: false, progress: 0, stage: '' });
}

export function cancelCaptions(): void {
  if (runningFor) want(runningFor, null);
  stop();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** no answer, or a server that is just starting again */
const passing = (e: unknown): e is ApiError => e instanceof ApiError && (e.status === 0 || e.status >= 500);

/** asks again until there is an answer; only a definite "no" ends it */
async function patiently<T>(ask: () => Promise<T>, wanted: () => boolean): Promise<T> {
  for (let misses = 0; ; ) {
    try {
      return await ask();
    } catch (e) {
      if (!passing(e) || !wanted() || ++misses > (e.status === 503 ? 3 : 90)) throw e;
      useCaptionJob.setState({ stage: 'Waiting for the server…' });
      await sleep(Math.min(300 * 2 ** misses, 5000));
    }
  }
}

/** the words of one file, or null when the job was given up meanwhile */
async function transcribeFile(id: string, language: string | undefined, wanted: () => boolean, report: (progress: number) => void): Promise<Transcripts[string] | null> {
  const name = useEditor.getState().media[id]?.name ?? 'file';
  let job = await patiently(() => api.transcribe(id, language), wanted);
  let restarts = 0;
  while (job.status === 'queued' || job.status === 'running') {
    if (!wanted()) return null;
    useCaptionJob.setState({ stage: `Listening to ${name}` });
    report(job.progress);
    await sleep(700);
    const asked = job.id;
    try {
      job = await patiently(() => api.getJob(asked), wanted);
    } catch (e) {
      // a server that was restarted does not know the job any more: ask for it again
      if (!(e instanceof ApiError && e.status === 404) || ++restarts > 3) throw e;
      job = await patiently(() => api.transcribe(id, language), wanted);
    }
  }
  if (!wanted()) return null;
  if (job.status === 'failed') throw new Error(job.error ?? `${name} could not be transcribed`);
  return job.words ?? [];
}

/** puts captions for the words in place: all of them, or only where there are none yet */
function place(projectId: string, transcripts: Transcripts, onlyNew: boolean): void {
  const { project, media, apply, toast } = useEditor.getState();
  if (!project || project.id !== projectId) return;
  const sources = speechSources(project, media);
  if (!mapWords(sources, transcripts).length) return toast('No speech was found.');
  // lines deleted by hand stay deleted unless everything is captioned again
  const words = mapWords(sources, onlyNew ? withoutDismissed(transcripts, project.captionsDismissed) : transcripts);
  const aspect = project.width / project.height;
  const added = onlyNew ? captionsForNew(project.captions ?? [], words, aspect, sources) : groupWords(words, aspect, sources);
  if (!added.length) return toast('Everything that is said has captions already.');
  apply(onlyNew ? 'Caption new footage' : 'Auto captions', (d) => {
    d.captions = onlyNew ? [...(d.captions ?? []), ...added].sort((a, b) => a.start - b.start) : added;
    if (!onlyNew) delete d.captionsDismissed;
    liftLowTitles(d);
  });
  toast(`Added ${plural(added.length, 'caption')}.`, 'success');
}

async function run(projectId: string, wanted: Wanted): Promise<void> {
  const editor = useEditor.getState();
  const p = editor.project!;
  const ids = [...new Set(speechSources(p, editor.media).map(soundIdOf))];
  const mine = ++token;
  const current = () => mine === token;
  runningFor = projectId;
  want(projectId, wanted);
  const transcripts: Transcripts = {};
  useCaptionJob.setState({ running: true, progress: 0, stage: 'Starting…' });
  try {
    for (const [i, id] of ids.entries()) {
      const words = await transcribeFile(id, wanted.language === 'auto' ? undefined : wanted.language, current, (progress) =>
        useCaptionJob.setState({ progress: (i + progress) / ids.length }),
      );
      if (!words) return;
      transcripts[id] = words;
    }
    if (!current() || useEditor.getState().project?.id !== projectId) return;
    want(projectId, null);
    place(projectId, transcripts, wanted.onlyNew);
  } catch (e) {
    if (!current()) return;
    // with the server out of reach it is tried again when the editor is next opened
    if (!passing(e)) want(projectId, null);
    useEditor.getState().toast(e instanceof Error ? e.message : 'Captions could not be made.', 'error');
  } finally {
    if (current()) stop();
  }
}

/** one window at a time captions a video: two would write over each other */
function alone(projectId: string, task: () => Promise<void>, busy: () => void): Promise<void> {
  if (!navigator.locks) return task();
  return navigator.locks.request(`reelsmith-captions-${projectId}`, { ifAvailable: true }, (lock) => (lock ? task() : busy()));
}

/** captions from what is said; with `onlyNew`, existing captions and their corrections stay */
export async function autoCaption(language: string, { onlyNew = false } = {}): Promise<void> {
  const { project: p, media, toast } = useEditor.getState();
  if (!p || useCaptionJob.getState().running) return;
  if (!speechSources(p, media).length) return toast('There is no sound to listen to. Add a video or a voice-over first.');
  await alone(
    p.id,
    () => run(p.id, { language, onlyNew, had: !!p.captions?.length, at: Date.now() }),
    () => toast('Captions for this video are already being made in another window.'),
  );
}

/** after a reload, or back in a video whose captions were still being made */
function resume(): void {
  const { project: p, media, toast } = useEditor.getState();
  if (!p || useCaptionJob.getState().running) return;
  const wanted = allWanted()[p.id];
  if (!wanted) return;
  if (Date.now() - wanted.at > 24 * 3600_000 || (!wanted.had && p.captions?.length)) return want(p.id, null);
  if (!speechSources(p, media).length) return; // the files are not listed yet
  void alone(
    p.id,
    () => {
      toast('Carrying on with the captions that were being made.');
      return run(p.id, wanted);
    },
    () => {},
  );
}

useEditor.subscribe((s, before) => {
  if (s.project?.id === before.project?.id && s.media === before.media) return;
  // another video was opened: this one is finished when its video is open again
  if (runningFor && s.project?.id !== runningFor) stop();
  resume();
});

// ---------------------------------------------------------------- transcript edits

export interface Word extends CaptionWord {
  caption: string;
  index: number;
}

export function allWords(captions: Caption[] | undefined): Word[] {
  const out: Word[] = [];
  for (const c of captions ?? []) c.words?.forEach((w, index) => out.push({ ...w, caption: c.id, index }));
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Ranges to remove for runs of words, taking a little of the surrounding pause along, on the
 * frame grid of the open video.
 */
export function wordRanges(words: Word[], chosen: Set<number>, fps = useEditor.getState().project?.fps): Range[] {
  return runRanges(words, chosen, fps);
}

export function cutFromVideo(ranges: Range[], label: string): void {
  const { project, media, apply, toast } = useEditor.getState();
  if (!project) return;
  if (project.tracks?.main?.locked) return toast('The main track is locked.');
  const cuts = normalizeRanges(project, ranges);
  if (!cuts.length) return;
  apply(label, (d) => cutRanges(d, media, cuts));
  toast(`Cut ${rangesLength(cuts).toFixed(1)} s out of the video.`, 'success');
}

/** pauses between spoken words that are longer than `longer` seconds */
export function wordPauses(words: Word[], longer: number, keep = 0.15): Range[] {
  const out: Range[] = [];
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    if (gap > longer) out.push({ start: words[i - 1].end + keep, end: words[i].start - keep });
  }
  return out.filter((r) => r.end - r.start > 0.05);
}

/** a caption written by hand at `time`; returns its id, or null where there is no room for one */
export function addCaptionAt(time: number): string | null {
  const { apply, select, project, toast } = useEditor.getState();
  if (!project) return null;
  const captions = project.captions ?? [];
  const covering = captions.find((c) => time >= c.start && time < c.end - 0.05);
  let start = covering ? covering.end : time;
  // a caption written by hand does not make the video longer either
  const length = footageEnd(project);
  if (length > 0 && start > length - 0.5) {
    const before = captions.reduce((m, c) => (c.start < length ? Math.max(m, c.end) : m), 0);
    start = Math.max(0, before, length - 1.5);
    if (length - start < 0.3) {
      toast('There is no room for a caption at the end. Move the playhead back.');
      return null;
    }
  }
  const next = captions.filter((c) => c.start > start + 0.05).sort((a, b) => a.start - b.start)[0];
  let end = Math.min(start + 2, next?.start ?? Infinity, length > 0 ? length : Infinity);
  end = Math.max(end, start + 0.3);
  const caption: Caption = { id: uid('s'), start, end, text: 'New caption' };
  apply('Add caption', (d) => {
    d.captions = [...(d.captions ?? []), caption].sort((a, b) => a.start - b.start);
  });
  select([caption.id]);
  return caption.id;
}

export function mergeWithNext(id: string): void {
  useEditor.getState().apply('Merge captions', (d) => {
    const list = [...(d.captions ?? [])].sort((a, b) => a.start - b.start);
    const i = list.findIndex((c) => c.id === id);
    if (i < 0 || i + 1 >= list.length) return;
    const a = list[i], b = list[i + 1];
    a.end = Math.max(a.end, b.end);
    a.text = `${a.text} ${b.text}`.trim();
    a.words = a.words && b.words ? [...a.words, ...b.words] : undefined;
    list.splice(i + 1, 1);
    d.captions = list;
  });
}

export const clipSeconds = (c: TimedSound) => clipDuration(c);

// "Write captions from speech": waits for the transcripts, then puts the captions on the timeline. The wish is kept in
// the browser, so it survives a closed panel, another project and a reload.
import { frameToTime, projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import * as ops from '../edit/ops';
import { runCommand } from '../edit/commands';
import { settleNewCaptions, shapeHere } from '../library/captions/fit';
import { messageOf } from '../state/api';
import { commit, getMedia, getProject, moment, notify, useEditor, type Moment } from '../state/store';
import { stored, toast } from '../ui';
import { captionCues, settleEnds, type CaptionShape } from './compose';
import type { Span } from './cut';
import { heardMedia, heardWords, type HeardWord } from './heard';
import { forget, isRunning, listenTo, look, useSpeech } from './state';

export interface Writing {
  tracks: string[];
  language: string;
  shape: CaptionShape;
  /** What becomes of captions that are there: they go, or only the places without one get new ones. */
  replace: boolean;
  /** Only this part of the video. */
  range: Span | null;
  /** Files that are heard only because of this. */
  started: string[];
}

const writings = stored<Record<string, Writing>>('speech.writing', {});
export const useWriting = (projectId: string | undefined): Writing | null => writings.use()[projectId ?? ''] ?? null;
const drop = (projectId: string) => writings.set(({ [projectId]: _, ...rest }) => rest);

/** When the captions of the open page were asked for. After a reload nobody knows, and much may have been done since. */
const asked = new Map<string, Moment>();
/** Starts writing. Files that were heard before are quick. */
export async function writeCaptions(wish: Omit<Writing, 'started'>): Promise<void> {
  const p = getProject();
  if (!p) return;
  asked.set(p.id, moment());
  const started: string[] = [];
  try {
    for (const id of heardMedia(p, wish.tracks, getMedia)) if (await listenTo(id, wish.language)) started.push(id);
    writings.set((all) => ({ ...all, [p.id]: { ...wish, started } }));
    step();
  } catch (e) {
    await stop(started);
    notify({ kind: 'error', key: 'speech', text: `The captions were not written. ${messageOf(e)}` });
  }
}

/** Gives up on the captions, and on listening to files that nobody else needs. */
export async function cancelWriting(projectId: string): Promise<void> {
  const job = writings.get()[projectId];
  drop(projectId);
  if (job) await stop(job.started);
}
/** Stops listening to files that are not done yet. */
export async function stop(mediaIds: readonly string[]): Promise<void> {
  const { known } = useSpeech.getState();
  try { await Promise.all(mediaIds.filter((id) => isRunning(known[id]) || known[id]?.status === 'failed').map(forget)); } catch (e) { notify({ kind: 'error', key: 'speech', text: messageOf(e) }); }
}
export async function tryAgain(mediaIds: readonly string[], language: string): Promise<void> {
  try { for (const id of mediaIds) await listenTo(id, language); } catch (e) { notify({ kind: 'error', key: 'speech', text: messageOf(e) }); }
}

let busy = false;
/** Goes on with the captions of the open project as far as the transcripts allow. */
function step(): void {
  const { mediaLoaded, gesture } = useEditor.getState(), { known, words, info } = useSpeech.getState(), p = getProject(), job = p && writings.get()[p.id];
  if (busy || !p || !job || !mediaLoaded || gesture || !info) return;
  if (!info.available) { drop(p.id); return; }
  const files = heardMedia(p, job.tracks, getMedia), unknown = files.filter((id) => !(id in known));
  if (unknown.length) { hold(look(unknown)); return; }
  // Clips that came onto the timeline since then.
  const fresh = files.filter((id) => known[id] === null);
  if (fresh.length) {
    hold(Promise.all(fresh.map((id) => listenTo(id, job.language))).then(() => { writings.set((all) => ({ ...all, [p.id]: { ...job, started: [...job.started, ...fresh] } })); }));
    return;
  }
  if (!files.every((id) => known[id]!.status === 'done' && known[id]!.wordCount === words[id]?.length)) return;
  drop(p.id);
  finish(p, job, heardWords(p, job.tracks, getMedia, (id) => words[id]));
}
function hold(work: Promise<unknown>): void {
  busy = true;
  work.catch((e: unknown) => {
    const p = getProject();
    if (p) drop(p.id);
    notify({ kind: 'error', key: 'speech', text: `The captions were not written. ${messageOf(e)}` });
  }).finally(() => { busy = false; step(); });
}

function finish(p: Project, job: Writing, heard: readonly HeardWord[]): void {
  const { count } = addFromWords(p, job, heard);
  if (!count) { toast({ title: heard.length ? 'There was no place for new captions' : 'No speech was found', detail: heard.length ? 'The captions that are there cover everything that is said.' : 'Check whether the right track is chosen.' }); return; }
  toast({ title: `${count} ${count === 1 ? 'caption' : 'captions'} written`, detail: 'Read them once: names and numbers are easy to mishear.', tone: 'success', action: { label: 'Show', onClick: () => runCommand('captions') } });
}

/** Puts captions for these words on the timeline, as one step. */
function addFromWords(p: Project, o: Pick<Writing, 'shape' | 'replace' | 'range'>, heard: readonly HeardWord[]): { count: number } {
  const there = o.replace ? [] : ops.captionsOf(p), end = projectDuration(p) - frameToTime(1, p.fps);
  const free = heard.filter((w) => {
    const at = (w.start + w.end) / 2;
    return w.start < end && (!o.range || (at >= o.range.start && at < o.range.end)) && !there.some((c) => at >= c.start && at < c.end);
  });
  const cues = captionCues(free, shapeHere(p, o.shape, free.map((w) => w.text)), projectDuration(p)).map((c) => ({ ...c, end: Math.min(c.end, there.find((t) => t.start >= c.start)?.start ?? Infinity) }));
  if (!cues.length) return { count: 0 };
  commit('Write captions from speech', (now, ctx) => {
    const r = ops.addCaptions(o.replace && o.range ? withoutCaptions(now, ctx, o.range) : now, ctx, cues, { replace: o.replace && !o.range });
    return { ...r, project: settleNewCaptions(r.project, now, r.select, o.shape) };
  }, { select: [], late: asked.get(p.id) ?? { deeds: -1, project: p.id } });
  return { count: cues.length };
}

const withoutCaptions = (p: Project, ctx: ops.Ctx, range: Span): Project =>
  ops.deleteItems(p, ctx, ops.captionsOf(p).filter((c) => c.start < range.end && c.end > range.start).map((c) => c.id), { ripple: false });

/** Looks after unfinished captions while a project is open. */
export function watchWriting(): () => void {
  const offs = [useSpeech.subscribe(step), useEditor.subscribe((s, before) => { if (s.project !== before.project || s.gesture !== before.gesture || s.mediaLoaded !== before.mediaLoaded) step(); })];
  step();
  return () => offs.forEach((off) => off());
}

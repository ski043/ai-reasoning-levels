// The transcripts this tab knows, and how far the ones are that the server is working on.
import { create } from 'zustand';
import type { SpeechInfo, SpokenWord, Transcript, TranscriptNews } from '@shared/speech';
import { api, ApiError, isTemporary } from '../state/api';
import { getMedia, notify } from '../state/store';
import { peaksOf } from '../library/common/peaks';
import { stored } from '../ui';
import type { Span } from './cut';
import { settleWords } from './settle';

interface SpeechState {
  /** null until the server has answered. */
  info: SpeechInfo | null;
  /** By media id. null: nobody has asked for one. Missing: this tab has not looked yet. */
  known: Record<string, TranscriptNews | null>;
  words: Record<string, readonly SpokenWord[]>;
  /** Sounds between the words that nobody could write down. */
  others: Record<string, readonly Span[]>;
}
export const useSpeech = create<SpeechState>()(() => ({ info: null, known: {}, words: {}, others: {} }));
const { getState: get, setState: set } = useSpeech;

/** Until the server has answered, what it said the last time: then nothing jumps when the page opens. */
const lastTime = stored('speech.available', false);
const canHear = (): boolean => get().info?.available ?? lastTime.get();
export const useSpeechAvailable = (): boolean => useSpeech(canHear);
export const isRunning = (t: TranscriptNews | null | undefined): boolean => t?.status === 'queued' || t?.status === 'running';
export const isListening = (): boolean => Object.values(get().known).some(isRunning);

/** Files that are heard now or were finished meanwhile. What was done before does not count as progress. */
const session = new Set<string>();
function note(news: TranscriptNews): void {
  if (!isListening()) session.clear();
  if (isRunning(news)) session.add(news.mediaId);
}

async function put({ words, ...news }: Transcript): Promise<void> {
  const id = news.mediaId, peaks = words.length && getMedia(id)?.derived.audio === 'ready' ? await peaksOf(id).catch(() => null) : null;
  const settled = peaks ? settleWords(words, peaks) : { words, others: [] };
  note({ ...news, wordCount: words.length });
  // Writing captions waits until as many words are here as there should be.
  set((s) => ({
    known: { ...s.known, [id]: { ...news, wordCount: settled.words.length } },
    words: { ...s.words, [id]: settled.words }, others: { ...s.others, [id]: settled.others },
  }));
}
export function transcriptRemoved(mediaId: string): void {
  set((s) => { const { [mediaId]: _, ...words } = s.words; return { known: { ...s.known, [mediaId]: null }, words }; });
  pace.delete(mediaId);
  void listed?.then((all) => all.delete(mediaId), () => {});
}

/** While a file is being heard, its new words are fetched this often. */
const PATIENCE = 2500;
const fetching = new Map<string, Promise<void>>(), later = new Map<string, ReturnType<typeof setTimeout>>();

/** The files that have a transcript, and whether it is still written, so that nobody has to ask for one that is not there. */
let listed: Promise<Map<string, boolean>> | null = null;
function withTranscript(): Promise<Map<string, boolean>> {
  listed ??= api.transcripts().then((all) => new Map(all.map((t) => [t.mediaId, isRunning(t)])), (e: unknown) => { listed = null; throw e; });
  return listed;
}

/** Loads one transcript with its words. */
function load(mediaId: string): Promise<void> {
  let job = fetching.get(mediaId);
  if (!job) {
    job = withTranscript().then(async (there) => { if (there.has(mediaId)) await put(await api.transcript(mediaId)); else transcriptRemoved(mediaId); }).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) transcriptRemoved(mediaId);
      else console.warn(`The transcript of ${mediaId} was not loaded.`, e);
    }).finally(() => fetching.delete(mediaId));
    fetching.set(mediaId, job);
  }
  return job;
}

/** Makes sure that this tab knows the transcripts of these files, if there are any. */
export async function look(mediaIds: readonly string[]): Promise<void> {
  await Promise.all(mediaIds.filter((id) => !(id in get().known)).map(load));
}

/** The same for any number of files: only those that have a transcript are remembered. */
export async function lookThrough(mediaIds: readonly string[]): Promise<void> {
  const there = await withTranscript().catch(() => null);
  if (there) await look(mediaIds.filter((id) => there.has(id)));
}

/** News from the server. The words are fetched when somebody here has looked at this file before. */
export function transcriptNews(news: TranscriptNews): void {
  void listed?.then((all) => all.set(news.mediaId, isRunning(news)), () => {});
  const before = get().known[news.mediaId], seen = news.mediaId in get().known;
  if (!seen) return;
  note(news);
  measure(news);
  // The words from before are still there, so nothing else would show that listening again went wrong.
  if (isRunning(before) && news.status === 'done' && news.error) notify({ kind: 'error', key: 'speech', text: `${news.error} The text from before is kept.` });
  set((s) => ({ known: { ...s.known, [news.mediaId]: news } }));
  if (news.wordCount === before?.wordCount && news.status === before.status && news.status !== 'done') return;
  if (!isRunning(news)) { clearTimeout(later.get(news.mediaId)); later.delete(news.mediaId); void (fetching.get(news.mediaId) ?? Promise.resolve()).then(() => load(news.mediaId)); return; }
  if (!later.has(news.mediaId)) later.set(news.mediaId, setTimeout(() => { later.delete(news.mediaId); void load(news.mediaId); }, PATIENCE));
}

/** After a connection: asks what can be done here, and what happened meanwhile. */
export async function refreshSpeech(): Promise<void> {
  listed = null;
  try { set({ info: await api.speechInfo() }); } catch (e) { if (!isTemporary(e)) set({ info: { available: false, model: null, languages: [] } }); }
  if (canHear() !== lastTime.get()) lastTime.set(canHear());
  if (!canHear()) return;
  const known = get().known, open = Object.keys(known).filter((id) => known[id]?.status !== 'done');
  // What was begun before a reload is seen again, whatever panel is open.
  const running = await withTranscript().then((all) => [...all].filter(([, busy]) => busy).map(([id]) => id), () => []);
  await Promise.all([...new Set([...open, ...running])].map(load));
}

/** Starts listening to a file. Returns false when a transcript in this language is there or on its way already. */
export async function listenTo(mediaId: string, language: string, again = false): Promise<boolean> {
  const before = get().known[mediaId], t = await api.startTranscript(mediaId, language, again);
  listed = null;
  await put(t);
  return isRunning(get().known[mediaId]) && !isRunning(before);
}
/** Stops listening, or takes a finished transcript away. */
export async function forget(mediaId: string): Promise<void> {
  try { await api.deleteTranscript(mediaId); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) throw e; }
  // One from before may still be there.
  listed = null;
  await load(mediaId);
}

// ---------------------------------------------------------------- how long it still takes

/** When each file had got how far, for the speed. */
const pace = new Map<string, { at: number; heard: number }[]>();
const SAMPLES = 12;
function measure(t: TranscriptNews): void {
  if (t.status !== 'running') { pace.delete(t.mediaId); return; }
  const list = pace.get(t.mediaId) ?? [], heard = t.progress * (getMedia(t.mediaId)?.duration ?? 0);
  if (list.at(-1)?.heard !== heard) pace.set(t.mediaId, [...list, { at: performance.now(), heard }].slice(-SAMPLES));
}

export interface Listening {
  /** 0..1 over all files. */
  part: number;
  /** Seconds until all are done; null while nobody can say. */
  left: number | null;
  /** Files that are not done. */
  files: string[];
  /** The one the server is at. null: it is still busy with others. */
  now: string | null;
  failed: string[];
}

/** How far these files are together, or null when nothing is going on with them. */
export function progressOf(mediaIds: readonly string[], known: SpeechState['known']): Listening | null {
  const files = mediaIds.filter((id) => isRunning(known[id])), failed = mediaIds.filter((id) => known[id]?.status === 'failed');
  if (!files.length && !failed.length) return null;
  const length = (id: string) => getMedia(id)?.duration ?? 1, sum = (ids: readonly string[], of: (id: string) => number) => ids.reduce((n, id) => n + of(id), 0);
  const heard = (id: string) => length(id) * (known[id]?.progress ?? 0), counted = mediaIds.filter((id) => session.has(id));
  const now = files.find((id) => known[id]!.status === 'running') ?? null, speed = now && speedAt(now);
  return { part: sum(counted, heard) / Math.max(1e-6, sum(counted, length)), left: speed ? sum(files, (id) => length(id) - heard(id)) / speed : null, files, now, failed };
}

/** Seconds of the file per second, once there is enough to tell. */
function speedAt(mediaId: string): number | null {
  const list = pace.get(mediaId), first = list?.[0], last = list?.at(-1);
  if (!first || !last || last.at - first.at < 3000 || last.heard <= first.heard) return null;
  return (last.heard - first.heard) / ((last.at - first.at) / 1000);
}

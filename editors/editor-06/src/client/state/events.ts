// The live connection: tells this tab what the server and other tabs did.
import type { TranscriptNews } from '@shared/speech';
import type { ExportJob, MediaItem } from '@shared/types';
import { isListening, refreshSpeech, transcriptNews, transcriptRemoved } from '../speech/state';
import { api, urls } from './api';
import { work as settleDeleted } from './media';
import { reconnected, remoteChanged, remoteRemoved } from './save';
import { dropExport, dropMedia, getMedia, isExportOver, putExport, putMedia, setExports, setMedia, useEditor } from './store';
import { leaving, showMedia } from './trash';
import { isUploading, retryInterrupted } from './uploads';

const RETRY = 1500, HIDDEN = 20_000;
/** Somebody asked for the connection. */
let wanted = false;
let source: EventSource | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
/** While lists are being loaded, news waits, so that an older list cannot undo it. */
let waiting: (() => void)[] | null = null;
let loading: Promise<void> | null = null;

/** Called when any project was made, saved or deleted, or when such news may have been missed. */
const projectListeners = new Set<() => void>();
export const onProjectNews = (fn: () => void): (() => void) => { projectListeners.add(fn); return () => { projectListeners.delete(fn); }; };
const projectNews = () => projectListeners.forEach((fn) => fn());

/** Called when somebody opened or left a project; `count` is how many editors have it open now. */
type PresenceListener = (news: { projectId: string; count: number }) => void;
const presenceListeners = new Set<PresenceListener>();
export const onPresence = (fn: PresenceListener): (() => void) => { presenceListeners.add(fn); return () => { presenceListeners.delete(fn); }; };

const soon = (act: () => void) => { if (waiting) waiting.push(act); else act(); };

/** Loads the lists of files and exports. */
export function refresh(): Promise<void> {
  loading ??= (async () => {
    waiting = [];
    try {
      const [media, exports] = await Promise.all([api.listMedia(), api.listExports()]);
      setMedia(media.filter((m) => !leaving.has(m.id)));
      setExports(exports);
    } finally {
      const news = waiting;
      waiting = loading = null;
      news.forEach((act) => act());
    }
  })();
  return loading;
}

function onMedia(item: MediaItem): void {
  if (getMedia(item.id)) putMedia(item); else if (!leaving.has(item.id)) showMedia(item);
}
/** Opens the connection and keeps it open. Returns a function that closes it. */
export function connect(): () => void {
  wanted = true;
  open();
  return disconnect;
}
function disconnect(): void {
  wanted = false;
  close();
}

function open(): void {
  if (source || !wanted) return;
  const es = new EventSource(urls.events);
  source = es;
  const on = <T>(type: string, act: (data: T) => void) => es.addEventListener(type, (e) => { const data = JSON.parse((e as MessageEvent<string>).data) as T; soon(() => act(data)); });
  on<MediaItem>('media', onMedia);
  on<{ id: string }>('media-removed', ({ id }) => dropMedia([id]));
  on<{ id: string; version: number }>('project', ({ id, version }) => { remoteChanged(id, version); projectNews(); });
  on<{ id: string }>('project-removed', ({ id }) => { remoteRemoved(id); projectNews(); });
  on<ExportJob>('export', putExport);
  on<{ id: string }>('export-removed', ({ id }) => dropExport(id));
  on<Parameters<PresenceListener>[0]>('presence', (news) => presenceListeners.forEach((fn) => fn(news)));
  on<TranscriptNews>('transcript', transcriptNews);
  on<{ mediaId: string }>('transcript-removed', ({ mediaId }) => transcriptRemoved(mediaId));
  es.onopen = () => {
    const wasAway = !useEditor.getState().connected;
    useEditor.setState({ connected: true });
    // Whatever happened before this moment was not reported.
    if (useEditor.getState().mediaLoaded || wasAway) void refresh().then(reconnected, () => { /* the next connection tries again */ });
    if (wasAway) { void settleDeleted(); retryInterrupted(); }
    void refreshSpeech();
    projectNews();
  };
  es.onerror = () => {
    useEditor.setState({ connected: false });
    // The browser connects again by itself, except after an answer that was an error.
    if (es.readyState !== EventSource.CLOSED) return;
    close();
    retry = setTimeout(open, RETRY);
  };
}
function close(): void {
  clearTimeout(retry);
  source?.close();
  source = null;
}

if (typeof document !== 'undefined') {
  // A browser keeps only six connections to one server, for all tabs together. Tabs in the background give theirs
  // back, or a few forgotten ones would stop uploads and saving everywhere. On return everything is loaded again.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rest = () => {
    if (isUploading() || isListening() || Object.values(useEditor.getState().exports).some((j) => !isExportOver(j))) timer = setTimeout(rest, HIDDEN); else close();
  };
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (document.visibilityState === 'hidden') timer = setTimeout(rest, HIDDEN); else open();
  });
}

// Where somebody speaks in the open project, and what is said there. The captions and the transcript share this.
import { useCallback, useEffect, useMemo } from 'react';
import type { Project } from '@shared/types';
import { speechSources, type SpeechSource } from '../library/captions/speech';
import { useSettledProject } from '../library/common/hooks';
import { getMedia, useEditor } from '../state/store';
import { stored } from '../ui';
import { heardMedia, heardWords, type HeardWord } from './heard';
import { look, progressOf, useSpeech, type Listening } from './state';

/** Tracks people have chosen themselves, by project. */
const chosen = stored<Record<string, string[]>>('speech.tracks', {});
/** Language to listen for: 'auto' or a code. */
export const speechLanguage = stored('speech.language', 'auto');

/** Chosen tracks that still have sound, or else the ones where most likely somebody talks. */
function speechTracks(p: Project, sources: readonly SpeechSource[] = speechSources(p, getMedia)): string[] {
  const saved = chosen.get()[p.id], own = saved?.filter((t) => sources.some((s) => s.track === t)) ?? [];
  return saved && (own.length || !saved.length) ? own : sources.filter((s) => s.likely).map((s) => s.track);
}

export interface SpeechPlace { project: Project | null; sources: SpeechSource[]; tracks: string[]; setTracks(tracks: string[]): void; /** Files that are heard on the tracks. */ files: string[] }

export function useSpeechPlace(): SpeechPlace {
  const p = useSettledProject(), media = useEditor((s) => s.media), picked = chosen.use(), id = p?.id;
  const sources = useMemo(() => (p ? speechSources(p, getMedia) : []), [p, media]);
  const key = p ? speechTracks(p, sources).join() : '';
  const tracks = useMemo(() => (key ? key.split(',') : []), [key, picked]);
  const list = p ? heardMedia(p, tracks, getMedia).join() : '', files = useMemo(() => (list ? list.split(',') : []), [list]);
  const setTracks = useCallback((next: string[]) => { if (id) chosen.set((all) => ({ ...all, [id]: next })); }, [id]);
  const connected = useEditor((s) => s.connected);
  useEffect(() => { if (connected) void look(files); }, [files, connected]);
  return { project: p, sources, tracks, setTracks, files };
}

/** Everything that is said on these tracks now. The list stays the same object until something in it changed. */
export function useHeardWords({ project: p, tracks }: SpeechPlace): readonly HeardWord[] {
  const words = useSpeech((s) => s.words), media = useEditor((s) => s.mediaLoaded);
  return useMemo(() => (p ? heardWords(p, tracks, getMedia, (id) => words[id]) : []), [p?.clips, p?.audio, p?.overlays, p?.tracks, tracks, words, media]);
}

export function useListening(files: readonly string[]): Listening | null {
  const known = useSpeech((s) => s.known);
  return useMemo(() => progressOf(files, known), [files, known]);
}

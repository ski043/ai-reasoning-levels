// The loudness check of the whole video. Its result outlives the panel and knows when the sound has changed since.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Loudness } from '@shared/audio';
import { SoundWatcher, type SoundProject } from '../../engine/sound-project';
import { useEditor } from '../../state/store';
import type { LoudnessNews } from './loudness.worker';

export interface Check { state: 'none' | 'running' | 'done' | 'failed'; progress: number; result: (Loudness & { truePeak: number }) | null; /** What was measured, and in which project. */ of: string; id: string }
const NONE: Check = { state: 'none', progress: 0, result: null, of: '', id: '' };

let now = NONE, worker: Worker | null = null;
const listeners = new Set<() => void>();
const put = (next: Check) => { now = next; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** The part of the project that can be heard. */
const audible = (): SoundProject | null => { const { project, media } = useEditor.getState(); return project && new SoundWatcher().changed(project, media); };

export function checkLoudness(): void {
  const order = audible(), id = useEditor.getState().project?.id;
  if (!order || !id) return;
  worker?.terminate();
  const of = JSON.stringify(order), w = worker = new Worker(new URL('./loudness.worker.ts', import.meta.url), { type: 'module', name: 'loudness' });
  const over = (next: Check) => { w.terminate(); if (worker === w) { worker = null; put(next); } };
  put({ state: 'running', progress: 0, result: null, of, id });
  w.onmessage = ({ data }: MessageEvent<LoudnessNews>) => {
    if ('progress' in data) put({ ...now, progress: data.progress });
    else over({ state: 'result' in data ? 'done' : 'failed', progress: 1, result: 'result' in data ? data.result : null, of, id });
  };
  w.onerror = () => over({ state: 'failed', progress: 1, result: null, of, id });
  w.postMessage(order);
}
export function stopCheck(): void { worker?.terminate(); worker = null; put(NONE); }

const SETTLE = 400;
/** The last check, and whether the sound is still the same as then. */
export function useLoudness(): Check & { stale: boolean } {
  const check = useSyncExternalStore(subscribe, () => now), project = useEditor((s) => s.gesture?.start ?? s.project), media = useEditor((s) => s.media), [stale, setStale] = useState(false);
  useEffect(() => {
    if (!check.of) { setStale(false); return; }
    const timer = window.setTimeout(() => setStale(JSON.stringify(audible()) !== check.of), SETTLE);
    return () => window.clearTimeout(timer);
  }, [project, media, check.of]);
  return check.id === project?.id ? { ...check, stale } : { ...NONE, stale: false };
}

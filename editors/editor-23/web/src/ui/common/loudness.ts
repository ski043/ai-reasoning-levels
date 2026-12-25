// "Match YouTube loudness": measures the whole mix once and stores one master gain in the
// project, so that preview and export sound the same.
import { create } from 'zustand';
import { loudnessGain, measureLoudness } from '../../engine/audio/measure.ts';
import { useEditor } from '../../state/store.ts';
import { soundItems } from '../../../../shared/audio/items.ts';
import type { MediaItem, ProjectData } from '../../../../shared/types.ts';
import { loadPref, savePref } from '../prefs.ts';

export const LOUDNESS_TARGET = -14;

/** what a measurement found, remembered in this browser to show it again */
export interface LoudnessResult {
  /** the mix before matching, and what the gain makes of it, LUFS */
  measured: number;
  reaches: number;
  gain: number;
  /** the sound that was measured */
  sound: string;
}

interface LoudnessState {
  /** the project being measured, and how far along that is */
  busy: string | null;
  progress: number;
  error: string | null;
}

export const useLoudness = create<LoudnessState>()(() => ({ busy: null, progress: 0, error: null }));

let running: AbortController | null = null;

/** changes whenever something that can be heard changes, and not otherwise */
export function soundSignature(p: ProjectData, media: Record<string, MediaItem>): string {
  const parts = soundItems(p, media).map(({ item, sourceId, offset, role }) => {
    const c = item as typeof item & { role?: string; transition?: unknown };
    return [sourceId, offset, role, c.start, c.in, c.out, c.speed ?? 1, c.volume, c.fadeIn, c.fadeOut, c.audioFx ?? null, c.keyframes?.volume ?? null, c.transition ?? null];
  });
  const text = JSON.stringify([parts, p.ducking?.enabled ? p.ducking.amount : 0, p.masterVolume ?? 1]);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${text.length}:${hash}`;
}

const key = (projectId: string) => `loudness:${projectId}`;

/** the measurement that belongs to the gain the project has now, if it was made in this browser */
export function resultFor(projectId: string, gain: number): LoudnessResult | null {
  return loadPref<LoudnessResult[]>(key(projectId), []).find((r) => Math.abs(r.gain - gain) < 1e-6) ?? null;
}

export const lufs = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} LUFS`;

/** measure the mix and set the gain that brings it to the target, as one undo step */
export async function matchLoudness(): Promise<void> {
  const { project, media, toast } = useEditor.getState();
  if (!project || useLoudness.getState().busy) return;
  const id = project.id;
  const controller = (running = new AbortController());
  useLoudness.setState({ busy: id, progress: 0, error: null });
  try {
    const found = await measureLoudness(project, media, {
      signal: controller.signal,
      onProgress: (progress) => useLoudness.setState({ progress }),
    });
    if (controller.signal.aborted || useEditor.getState().project?.id !== id) return;
    if (!Number.isFinite(found.lufs) || found.lufs < -70) throw new Error('The video is silent, so there is nothing to match.');
    const { gain, reaches } = loudnessGain(found, LOUDNESS_TARGET);
    const stored = Math.round(gain * 10000) / 10000;
    const result: LoudnessResult = { measured: found.lufs, reaches, gain: stored, sound: soundSignature(project, media) };
    // the few last ones are kept, so that undo shows the right numbers again
    savePref(key(id), [result, ...loadPref<LoudnessResult[]>(key(id), []).filter((r) => r.gain !== stored)].slice(0, 6));
    useEditor.getState().apply('Match loudness', (d) => void (d.loudness = { target: LOUDNESS_TARGET, gain: stored }));
    toast(`Loudness matched: ${lufs(found.lufs)} is now ${lufs(reaches)}.`, 'success');
  } catch (e) {
    if (controller.signal.aborted) return;
    const message = e instanceof Error ? e.message : 'The loudness could not be measured.';
    useLoudness.setState({ error: message });
    toast(message, 'error');
  } finally {
    if (running === controller) useLoudness.setState({ busy: null });
  }
}

export function cancelMatch(): void {
  running?.abort();
  useLoudness.setState({ busy: null });
}

export function removeLoudness(): void {
  cancelMatch();
  useLoudness.setState({ error: null });
  if (useEditor.getState().project?.loudness) useEditor.getState().apply('Stop matching loudness', (d) => void (d.loudness = null));
}

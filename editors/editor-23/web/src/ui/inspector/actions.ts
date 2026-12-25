// Actions on clips that are offered in several places: the clip menu, the toolbar, the
// keyboard and the inspector (punch-in, copied settings, sound from another recording).
import { create } from 'zustand';
import * as ops from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { findSoundOffset } from '../../engine/audio/sync.ts';
import { clipEnd } from '../../../../shared/timeline.ts';
import type { AudioClip, Clip, Project } from '../../../../shared/types.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { plural } from '../format.ts';

const S = () => useEditor.getState();

/** video clips and images among these ids that may be changed */
function pictures(p: Project, ids: readonly string[]): Clip[] {
  return ops.allItems(p).filter((f) => (f.kind === 'clip' || f.kind === 'overlay') && ids.includes(f.item.id) && !ops.isLocked(p, f)).map((f) => f.item as Clip);
}

// ---------------------------------------------------------------- punch-in

/** the clips a punch-in is about: the selected ones, else the main clip under the playhead */
export function punchTargets(ids: readonly string[] = S().selection): Clip[] {
  const { project, playhead } = S();
  if (!project) return [];
  const chosen = pictures(project, ids);
  if (chosen.length) return chosen;
  const under = project.clips.find((c) => playhead >= c.start - 1e-6 && playhead < clipEnd(c) - 1e-6);
  return under ? pictures(project, [under.id]) : [];
}

export function togglePunch(ids?: readonly string[]): void {
  const targets = punchTargets(ids);
  if (!targets.length) return S().toast('Select a video clip, or move the playhead over one, to punch in.');
  const on = !targets.every((c) => c.punch);
  S().apply(on ? 'Punch in' : 'Remove punch-in', (d) => void ops.setPunch(d, targets.map((c) => c.id), on ? ops.DEFAULT_PUNCH : null));
}

export function alternatePunch(): void {
  const { project, apply, toast } = S();
  if (!project) return;
  if (ops.isLockedKey(project, 'main')) return toast('The main track is locked. Unlock it in the timeline first.');
  if (project.clips.length < 2) return toast('Alternating needs at least two clips on the main track. Split a clip first.');
  // keep the framing already chosen for one of the clips
  const framing = project.clips.find((c) => c.punch)?.punch ?? ops.DEFAULT_PUNCH;
  let punched = 0;
  apply('Alternate punch-in', (d) => {
    punched = ops.alternatePunch(d, framing);
  });
  if (punched) toast(`${plural(punched, 'clip')} punched in, every other one on the main track.`, 'success');
  else toast('Every other clip is already punched in.');
}

export function removeAllPunches(): void {
  const { project, apply, toast } = S();
  if (!project) return;
  const all = [...project.clips, ...(project.overlays ?? [])].filter((c) => c.punch);
  if (!all.length) return toast('No clip is punched in.');
  apply('Remove punch-ins', (d) => void ops.setPunch(d, all.map((c) => c.id), null));
}

// ---------------------------------------------------------------- copied settings

function timedItem(p: Project, ids: readonly string[]) {
  const timed = ops.allItems(p).filter((f) => ids.includes(f.item.id) && ops.isTimed(f.kind));
  return timed.find((f) => f.kind !== 'audio') ?? timed[0];
}

export function copySettings(ids: readonly string[] = S().selection): void {
  const { project, set, toast } = S();
  const source = project && timedItem(project, ids);
  if (!source) return toast('Select a clip or a sound to copy its settings.');
  set({ settingsClipboard: structuredClone(source.item as AudioClip) });
  toast('Settings copied. Select other clips and paste them.');
}

/** the dialog that asks which of the copied settings to paste */
export const usePasteSettings = create<{ targets: string[] | null }>()(() => ({ targets: null }));

export function openPasteSettings(ids: readonly string[] = S().selection): void {
  const { project, settingsClipboard, toast } = S();
  if (!project) return;
  if (!settingsClipboard) return toast('Copy the settings of a clip first, then paste them onto others.');
  const targets = ops.allItems(project)
    .filter((f) => ids.includes(f.item.id) && ops.isTimed(f.kind) && !ops.isLocked(project, f) && f.item.id !== settingsClipboard.id)
    .map((f) => f.item.id);
  if (!targets.length) return toast('Select the clips to paste the settings onto.');
  usePasteSettings.setState({ targets });
}

/** give every clip (or every clip from the same file) the settings of one */
export function applyEverywhere(sourceId: string, scope: 'all' | 'file', groups: ops.SettingGroup[], what: string): void {
  const { project, media, apply, toast } = S();
  if (!project) return;
  const targets = ops.settingTargets(project, media, sourceId, scope, groups);
  if (!targets.length) return toast(scope === 'file' ? 'No other clip comes from this file.' : 'There is no other clip to apply this to.');
  let changed = 0;
  apply(`Apply ${what.toLowerCase()} to ${scope === 'file' ? 'clips from this file' : 'all clips'}`, (d) => {
    const source = ops.findItem(d, sourceId);
    if (source) changed = ops.applySettings(d, media, source.item as Clip, targets, groups);
  });
  if (changed) toast(`${what} applied to ${plural(changed, 'other clip')}.`, 'success');
  else toast('The other clips already match.');
}

// ---------------------------------------------------------------- sound from another recording

export const useSync = create<{ busy: boolean }>()(() => ({ busy: false }));

/** what "sync by sound" would do with the selection: video files and one separate recording */
export function syncChoice(p: Project, ids: readonly string[]): { videos: string[]; soundId: string; soundItem: string } | null {
  const { media } = S();
  const selected = ops.allItems(p).filter((f) => ids.includes(f.item.id));
  const sounds = selected.filter((f) => f.kind === 'audio' && media[f.item.mediaId]?.type === 'audio');
  // only footage with sound of its own can be listened to
  const videos = [...new Set(selected.flatMap((f) => ((f.kind === 'clip' || f.kind === 'overlay') && media[f.item.mediaId]?.type === 'video' && media[f.item.mediaId]?.hasAudio ? [f.item.mediaId] : [])))];
  if (sounds.length !== 1 || !videos.length) return null;
  return { videos, soundId: (sounds[0].item as AudioClip).mediaId, soundItem: sounds[0].item.id };
}

/** where the other recording sits relative to the camera, in words */
export function describeOffset(offset: number): string {
  if (Math.abs(offset) < 0.005) return 'Both recordings started together.';
  return `The recorder started ${Math.abs(offset).toFixed(2)} s ${offset > 0 ? 'before' : 'after'} the camera.`;
}

/**
 * Lines the recording `soundId` up with the video files and lets them sound like it from then
 * on. `soundItem` is the separate sound on the timeline that is replaced by this.
 */
export async function syncBySound(videos: string[], soundId: string, soundItem?: string): Promise<void> {
  const { media, project, toast } = S();
  if (!project || useSync.getState().busy) return;
  const name = media[soundId]?.name ?? 'the recording';
  const silent = videos.find((id) => !media[id]?.hasAudio);
  if (silent) return toast(`“${media[silent]?.name}” has no sound of its own, so there is nothing to line “${name}” up with.`, 'error');
  useSync.setState({ busy: true });
  const note = S().notify('Comparing the sound of both recordings…', []);
  const found: { video: string; offset: number; confidence: number }[] = [];
  try {
    for (const video of videos) found.push({ video, ...(await findSoundOffset(video, soundId)) });
  } catch (e) {
    toast(`The recordings could not be compared. ${(e as Error).message ?? ''}`.trim(), 'error');
    return;
  } finally {
    useSync.setState({ busy: false });
    S().dismissNotice(note);
  }
  if (S().project?.id !== project.id) return;
  const weak = found.filter((f) => f.confidence < 0.5);
  if (weak.length) {
    const which = weak.map((f) => `“${media[f.video]?.name}”`).join(', ');
    const match = Math.max(...weak.map((f) => Math.round(f.confidence * 100)));
    const ok = await confirmDialog({
      title: 'The match is uncertain',
      message: `The sound of ${which} only partly agrees with “${name}” (${match}% match). They may not be recordings of the same moment. ${describeOffset(weak[0].offset)} If you use it, check a spot with speech.`,
      confirm: 'Use it anyway',
      cancel: 'Do not sync',
      unprompted: true,
    });
    if (!ok || S().project?.id !== project.id) return;
  }
  let done: string[] = [];
  S().apply('Sync by sound', (d) => {
    done = [];
    for (const f of found) done.push(...ops.setSoundFrom(d, f.video, soundId, f.offset));
    if (done.length && soundItem) ops.deleteItems(d, [soundItem], { magnetic: false });
  });
  if (!done.length) return toast('Nothing could be synced. Check that the track is not locked.');
  const now = S().project!;
  S().select(done.filter((id) => ops.findItem(now, id)?.kind !== 'audio'));
  toast(`Synced to “${name}”. ${describeOffset(found[0].offset)}`, 'success');
}

export function removeSync(videoId: string): void {
  S().apply('Use the camera sound', (d) => ops.clearSoundFrom(d, videoId));
}

export function nudgeSync(videoId: string, seconds: number): void {
  S().apply('Nudge synced sound', (d) => ops.nudgeSoundFrom(d, videoId, seconds), `nudge-sync:${videoId}`, 1500);
}

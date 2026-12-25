// Files with several sound tracks (a screen recorder that keeps the microphone apart, a
// camera with two inputs): the video plays the first one, the others can be added to the
// timeline as sounds of their own, lined up with the clips.
import { api } from '../../api.ts';
import * as ops from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import type { MenuItem } from '../common/Menu.tsx';
import { addMediaToTimeline } from '../edit.ts';
import { waitForMedia } from '../upload.ts';
import { addToLibrary } from './projectFiles.ts';

export const trackCount = (item: MediaItem) => (item.hasAudio ? (item.audioTracks ?? 1) : 0);

/** one entry for every further sound track */
export function soundTrackMenu(item: MediaItem): MenuItem[] {
  return Array.from({ length: Math.max(0, trackCount(item) - 1) }, (_, i) => ({
    label: `Add sound track ${i + 2} to the timeline`,
    disabled: item.status !== 'ready',
    onClick: () => void addSoundTrack(item, i + 2),
  }));
}

/**
 * `track` counts from 1. The sound becomes part of every clip that shows the file, so it is
 * cut, moved and sped up with it; without such a clip it is added as a sound of its own.
 */
export async function addSoundTrack(item: MediaItem, track: number): Promise<void> {
  const { project, toast } = useEditor.getState();
  if (!project) return;
  try {
    let sound = await api.extractAudioTrack(item.id, track);
    useEditor.getState().addMediaItem(sound);
    addToLibrary(project.id, [sound.id]);
    if (sound.status !== 'ready' || !sound.duration) sound = await waitForMedia(sound.id);
    const now = useEditor.getState();
    if (now.project?.id !== project.id) return toast(`Sound track ${track} is in your media.`, 'success');
    const shown = [...now.project.clips, ...(now.project.overlays ?? [])].filter((c) => c.mediaId === item.id);
    if (!shown.length) {
      addMediaToTimeline(sound.id, { track: 'audio', time: now.playhead });
      return;
    }
    const open = shown.filter((c) => !ops.isLocked(now.project!, ops.findItem(now.project!, c.id)!));
    if (!open.length) return toast('The track is locked. Unlock it in the timeline first.');
    const missing = open.filter((c) => !c.extraSound?.some((x) => x.mediaId === sound.id)).map((c) => c.id);
    if (!missing.length) return toast(`Sound track ${track} is on the timeline already.`);
    now.apply(`Add sound track ${track}`, (d) => ops.addExtraSound(d, missing, { mediaId: sound.id, volume: 1, ...(sound.speech ? { voice: true } : {}) }));
    toast(`Sound track ${track} now plays with ${missing.length > 1 ? 'the clips' : 'the clip'}. Its volume is under Audio.`, 'success');
  } catch (e) {
    toast(e instanceof Error ? e.message : 'The sound track could not be added.', 'error');
  }
}

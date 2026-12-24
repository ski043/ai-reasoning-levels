// An earlier version may use files that were deleted since. What is left of them comes back; without the rest the
// version is still worth having.
import type { Project, RestoredProject } from '@shared/types';
import { dropMissing, usedMedia } from '../../edit/ops';
import { getMedia } from '../../state/store';
import { bringBack, missingMedia } from '../../state/trash';
import { NAMES, plural } from '../words';

/** `left`: what is not in the project any more, in words: "2 clips and 1 sound". Empty when everything is there. */
export interface Rest { project: Project; left: string }

/** Takes out what uses files that are gone. Everything else keeps its time, so sound and titles still fit. */
export function withoutGone(p: Project, isHere: (mediaId: string) => boolean): Rest {
  const project = dropMissing(p, isHere), fewer = (count: (x: Project) => number) => count(p) - count(project);
  const clips = fewer((x) => x.clips.length), upper = fewer((x) => x.overlays?.length ?? 0), sounds = fewer((x) => x.audio.length);
  const left = [clips && plural(clips, 'clip'), upper && plural(upper, NAMES.upper, NAMES.uppers), sounds && plural(sounds, 'sound')].filter((x) => x !== 0);
  return { project, left: left.length < 3 ? left.join(' and ') : `${left[0]}, ${left[1]} and ${left[2]}` };
}

/** Brings deleted files back where the server still has them, and leaves out the rest. Rejects without a connection. */
export async function withFilesBack(p: Project): Promise<Rest> {
  await Promise.all(missingMedia(p).map((id) => bringBack(id)));
  return withoutGone(p, (id) => !!getMedia(id));
}

export const goneFiles = (p: Project): number => [...usedMedia(p)].filter((id) => !getMedia(id)).length;
/** For a message after going back or copying. */
export const leftOut = (left: string): string => `${left} ${/^1 /.test(left) && !/ and |,/.test(left) ? 'is' : 'are'} left out, because the files were deleted. Everything else is at its old time.`;
/** For a message about a deleted project that is back: "2 items are missing, because beach.mp4 was deleted for good." */
export function missingText({ items, files }: NonNullable<RestoredProject['leftOut']>): string {
  const first = files.slice(0, 2), more = files.length - first.length;
  const names = more ? `${first.join(', ')} and ${plural(more, 'more file')}` : first.join(' and ') || 'the files';
  return `${plural(items, 'item')} ${items === 1 ? 'is' : 'are'} missing, because ${names} ${files.length === 1 ? 'was' : 'were'} deleted for good.`;
}

import { itemEnd, projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { deleteRange, type Ctx } from '../../edit/ops';
import { endWithVideo, videoEnd } from '../../inspector/sound/video-end';

/** Nothing goes on after the last clip: music fades out there, everything else is cut off. */
export function endWithPicture(p: Project, ctx: Ctx): Project {
  const end = videoEnd(p);
  // Music that ends a little before the last clip is left alone, so only what goes on is touched.
  const late = p.audio.filter((a) => a.start < end - 0.1 && itemEnd(a) > end);
  const faded = late.reduce((now, a) => endWithVideo(now, ctx, a.id).project, p);
  return projectDuration(faded) > end ? deleteRange(faded, ctx, end, projectDuration(faded), { ripple: false }) : faded;
}

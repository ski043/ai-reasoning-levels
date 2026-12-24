import type { Overlay } from '@shared/types';
import { areaBox } from './crop';
import type { Box } from './geometry';
import type { Seen } from './seen';
import { boxOnStage, maskBox, pictureRect, type CropState } from './view';

export const areaBoxOnStage = (mode: CropState): Box => boxOnStage(pictureRect(), areaBox(mode));
/** A split mask is only a line. */
export function maskOnStage(x: Seen): { box: Box; line: boolean } {
  const mask = (x.item as Overlay).mask!;
  return { box: boxOnStage(pictureRect(), maskBox(x.box, mask)), line: mask.type === 'linear' };
}

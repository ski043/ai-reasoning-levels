// Where a watermark sits: its centre and width are parts of the picture.
import type { MediaItem, ProjectData } from '../../../../shared/types.ts';

export type Watermark = NonNullable<ProjectData['watermark']>;
export type WatermarkCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
type Size = { width: number; height: number };

export const WATERMARK_CORNERS: { id: WatermarkCorner; label: string }[] = [
  { id: 'top-left', label: 'Top left' },
  { id: 'top-right', label: 'Top right' },
  { id: 'bottom-left', label: 'Bottom left' },
  { id: 'bottom-right', label: 'Bottom right' },
];

/** height of the picture file as a part of its width */
export const shapeOf = (media: MediaItem | undefined) => (media?.width && media.height ? media.height / media.width : 1);

const round = (v: number) => Math.round(v * 10000) / 10000;

/** the centre that puts a logo of width `scale` into a corner, with an even margin */
export function cornerPosition(corner: WatermarkCorner, scale: number, shape: number, canvas: Size): { x: number; y: number } {
  const margin = 0.035 * Math.min(canvas.width, canvas.height);
  const x = margin / canvas.width + scale / 2;
  const y = margin / canvas.height + (scale * canvas.width * shape) / canvas.height / 2;
  return { x: round(corner.endsWith('left') ? x : 1 - x), y: round(corner.startsWith('top') ? y : 1 - y) };
}

/** the corner a watermark sits in, or null when it was placed freely */
export function cornerOf(mark: Watermark, shape: number, canvas: Size): WatermarkCorner | null {
  return (
    WATERMARK_CORNERS.find((c) => {
      const at = cornerPosition(c.id, mark.scale, shape, canvas);
      return Math.abs(at.x - mark.x) < 0.002 && Math.abs(at.y - mark.y) < 0.002;
    })?.id ?? null
  );
}

// What an item has to give, in a few words: "40 %, muted, fades in".
import { DEFAULT_FONT, EFFECTS, FONTS, LOOKS } from '@shared/render';
import type { AnyItem, Clip, Overlay, Title } from '@shared/types';
import { ATTRIBUTES, type AttributeId } from '../../edit/ops';
import { percentText } from '../words';

type Any = Partial<Clip & Overlay & Title>;

const DETAILS: Record<AttributeId, (x: Any, height: number) => (string | false | undefined)[]> = {
  placement: (x) => [x.scale !== undefined && x.scale !== 1 && percentText(x.scale), (x.x !== undefined || x.y !== undefined) && 'moved', !!x.rotation && `turned by ${Math.round(x.rotation)}°`, (x.flipX || x.flipY) && 'flipped', !!x.crop && 'cropped', x.fit === 'cover' && 'fills the picture'],
  look: (x) => [!!x.look && (LOOKS.find((l) => l.id === x.look?.id)?.name ?? 'look'), !!x.lut && 'imported look', !!x.color && typeof x.color !== 'string' && 'corrected colours'],
  effects: (x) => [...(x.effects ?? []).slice(0, 3).map((e) => EFFECTS.find((d) => d.id === e.type)?.name ?? e.type), (x.effects?.length ?? 0) > 3 && 'more', !!x.chroma && 'green screen'],
  style: (x) => [x.opacity !== undefined && x.opacity !== 1 && `${percentText(x.opacity)} opaque`, !!x.blend && 'blended', !!x.radius && 'round corners', !!x.border && 'border', !!x.shadow && 'shadow', !!x.mask && 'mask', !!x.backdrop && 'backdrop'],
  animation: (x) => [!!x.animIn && 'comes in', !!x.animOut && 'goes out', !!x.animLoop && 'keeps moving'],
  keyframes: (x) => [`${Object.keys(x.keyframes ?? {}).length === 1 ? 'one setting' : `${Object.keys(x.keyframes ?? {}).length} settings`} in motion`],
  sound: (x) => [x.volume !== undefined && percentText(x.volume), x.muted && 'muted', !!x.fadeIn && 'fades in', !!x.fadeOut && 'fades out', !!x.pan && 'to one side', !!x.audioFx && Object.keys(x.audioFx).length > 0 && 'sound effects'],
  text: (x, height) => [
    FONTS.find((f) => f.id === (x.font ?? DEFAULT_FONT))?.name, x.size !== undefined && `${Math.round(x.size * height)} px`, (x.weight ?? 400) >= 600 && 'bold', x.italic && 'italic', !!x.gradient && 'gradient',
    !!x.stroke && 'outline', !!x.shadow && 'shadow', !!x.glow && 'glow', !!x.box && 'box', !!x.highlight && x.highlight.mode !== 'none' && 'marks the spoken word',
  ],
};
/** `height` of the video: sizes of text are parts of it. */
export const detailOf = (id: AttributeId, item: AnyItem, height: number): string => DETAILS[id](item as Any, height).filter(Boolean).join(', ');
/** The colour of the text, which is easier to see than to name. */
export const colorOf = (id: AttributeId, item: AnyItem): string | null => { const { color } = item as Any; return id === 'text' && typeof color === 'string' ? color : null; };

/** Titles have no border, and shapes no sound. */
export function labelOf(id: AttributeId, item: AnyItem): string {
  if (id === 'style' && 'text' in item) return 'Opacity and blending';
  if (id === 'sound' && !('mediaId' in item && item.mediaId)) return 'Fades';
  return ATTRIBUTES.find((a) => a.id === id)!.label;
}

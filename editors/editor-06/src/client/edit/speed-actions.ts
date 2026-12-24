// Speed curves and smooth slow motion for menus, commands and the inspector.
import type { Clip } from '@shared/types';
import { commit, getMedia } from '../state/store';
import { setProps, setSpeedCurve, type Placed, type SpeedShape } from './ops';

const lower = (text: string) => text[0].toLowerCase() + text.slice(1);
export const shapeTitle = (s: SpeedShape): string => (s.points ? `Speed curve: ${lower(s.name)}` : 'Remove speed curve');

/** Lets the speed of these items change in a ready-made way, or takes their curve away. */
export const applyShape = (ids: readonly string[], shape: SpeedShape): boolean => commit(shapeTitle(shape), (p, ctx) => setSpeedCurve(p, ctx, [...ids], shape.points));

const isVideo = (x: Placed) => (x.kind === 'clip' || x.kind === 'overlay') && getMedia((x.item as Clip).mediaId)?.type === 'video';
export const isSmooth = (item: Placed['item']): boolean => (item as Clip).slowMotion === 'blend';
export const videosIn = (items: readonly Placed[]): Placed[] => items.filter(isVideo);

export function setSmooth(ids: readonly string[], on: boolean): void {
  commit(on ? 'Smooth slow motion' : 'Turn off smooth slow motion', (p) => setProps(p, ids, { slowMotion: on ? 'blend' : undefined }));
}

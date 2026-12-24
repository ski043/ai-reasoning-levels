// The playback engine: the player, and finished pictures outside of playback.
import type { Picture } from '@shared/render/index';
import type { Project } from '@shared/types';
import { Engine, type EngineStats } from './engine';
import { player } from './player';

export { player, type Player, type PlayerState } from './player';
export type { EngineStats } from './engine';

const engine = player as Engine;

/** Any part of a project that can be drawn. */
export type StillProject = Pick<Project, 'width' | 'height' | 'fps'> & Partial<Project>;
export interface StillOptions {
  /** Pictures for media ids that are not files on the server, such as drawn samples. */
  pictures?: Record<string, Picture>;
}

const completed = new WeakMap<StillProject, Project>();
const latest = new WeakMap<object, symbol>();

/**
 * Draws one frame of any project-like object over the whole canvas, in the canvas' own size, without touching playback.
 * When its pictures and fonts are there it draws before it returns, so it can be called on every animation frame.
 * Of several calls for one canvas the last one wins.
 */
export function drawStill(canvas: HTMLCanvasElement | OffscreenCanvas, project: StillProject, frame: number, options: StillOptions = {}): Promise<void> {
  let full = completed.get(project);
  if (!full) completed.set(project, (full = { id: 'still', version: 0, name: '', clips: [], audio: [], titles: [], ...project }));
  const turn = Symbol('turn');
  latest.set(canvas, turn);
  return engine.drawStill(canvas, full, frame, options.pictures ?? {}, () => latest.get(canvas) === turn);
}

/** The frame under the playhead as a PNG in the size of the project. */
export async function grabFrame(): Promise<Blob> {
  const canvas = await engine.grab();
  return new Promise((done, fail) => canvas.toBlob((b) => { if (b) done(b); else fail(new Error('The picture could not be saved')); }, 'image/png'));
}

/** How playback is doing, for tests and measurements. */
export const engineStats = (): EngineStats => engine.stats();

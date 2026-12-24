// An export works from a copy of the project and of all it has to know about its files, taken when it is started.
import { isAbsolute, join, relative } from 'node:path';
import { mediaIdsOf, rateValue } from '@shared/timing';
import type { Project } from '@shared/types';
import type { AppContext } from '../context';
import type { FrameRange, Scenario, SourceFile } from './protocol';

/** Kept in the database until the export has ended. */
export interface Snapshot {
  scenario: Scenario;
  range: FrameRange;
  /** Only every so many frames are exported. Missing: all of them. */
  step?: number;
  chunks: FrameRange[];
}

type Files = Pick<AppContext, 'dataDir' | 'media'>;

/** The project with its files as they are now. */
export function scenarioOf(ctx: Files, project: Project, size: { width: number; height: number }): Scenario {
  const media: Record<string, SourceFile> = {};
  for (const id of mediaIdsOf(project)) {
    const item = ctx.media.getAny(id);
    if (!item) continue;
    media[id] = { item, source: ctx.media.sourceInfo(id), path: item.type === 'image' ? ctx.media.imagePath(id) : ctx.media.decodePath(id) };
  }
  return { project, media, ...size, tables: join(ctx.dataDir, 'tables') };
}

const mapPaths = (s: Scenario, change: (path: string) => string): Scenario => ({
  ...s, tables: change(s.tables),
  media: Object.fromEntries(Object.entries(s.media).map(([id, m]) => [id, { ...m, path: change(m.path) }])),
});
/** The data folder may lie somewhere else when the server starts again, so the database only knows relative paths. */
export const packSnapshot = (dataDir: string, s: Snapshot): string => JSON.stringify({ ...s, scenario: mapPaths(s.scenario, (p) => relative(dataDir, p)) });
export function unpackSnapshot(dataDir: string, text: string): Snapshot {
  const s = JSON.parse(text) as Snapshot;
  return { ...s, scenario: mapPaths(s.scenario, (p) => (isAbsolute(p) ? p : join(dataDir, p))) };
}

/** Timeline samples that belong to the frames: exactly as long as the picture. */
export function sampleRange(r: FrameRange, fps: number): { from: number; count: number } {
  const at = (n: number) => Math.round((n * 48_000) / rateValue(fps));
  return { from: at(r.f0), count: at(r.f1) - at(r.f0) };
}

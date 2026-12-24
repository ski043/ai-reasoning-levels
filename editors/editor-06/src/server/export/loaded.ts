import { compileProject, type CompiledProject, type MediaLookup } from '@shared/timing';
import type { Clip, Overlay } from '@shared/types';
import type { Scenario } from './protocol';

export interface Size { width: number; height: number }

/** A project that is ready to be drawn. */
export interface Loaded { scenario: Scenario; cp: CompiledProject; media: MediaLookup }

export const load = (scenario: Scenario): Loaded => ({ scenario, cp: compileProject(scenario.project), media: (id) => scenario.media[id]?.item });

export function itemOf({ scenario: { project } }: Loaded, id: string): Clip | Overlay {
  return project.clips.find((c) => c.id === id) ?? project.overlays!.find((o) => o.id === id)!;
}

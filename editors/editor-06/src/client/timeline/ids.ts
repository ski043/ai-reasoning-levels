// Copies and new items get other ids each time an operation runs. While dragging it runs again on every move, so their
// ids are replaced by ones that stay the same; otherwise every step would build all their elements again.
import { newId, type Edit } from '../edit/ops';
import type { AnyItem, Project } from '@shared/types';

export type SteadyIds = (r: Edit, before: Project) => Edit;
export function steadyIds(): SteadyIds {
  const made: string[] = [];
  return (r, before) => {
    const old = new Set([...before.clips, ...(before.overlays ?? []), ...before.titles, ...before.audio].map((x) => x.id));
    const names = new Map<string, string>();
    const rename = <T extends AnyItem>(list: T[]): T[] => list.map((x) => {
      if (old.has(x.id)) return x;
      const id = names.get(x.id) ?? (made[names.size] ??= newId());
      names.set(x.id, id);
      return { ...x, id };
    });
    const p = r.project;
    const project = { ...p, clips: rename(p.clips), titles: rename(p.titles), audio: rename(p.audio), ...(p.overlays ? { overlays: rename(p.overlays) } : {}) };
    return { project: names.size ? project : p, select: r.select.map((id) => names.get(id) ?? id) };
  };
}

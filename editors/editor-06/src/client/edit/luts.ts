// Imported colour looks (.cube files) live in the project, and items only name them. What is taken to another project has to bring them along.
import type { AnyItem, Clip, Project } from '@shared/types';

type Luts = NonNullable<Project['luts']>;
const lutOf = (item: AnyItem): string | undefined => (item as Clip).lut?.id;

/** The imported looks that these items use, as a field of what keeps the items. */
export function lutsOf(p: Pick<Project, 'luts'>, items: readonly AnyItem[]): { luts?: Luts } {
  const used = Object.entries(p.luts ?? {}).filter(([id]) => items.some((x) => lutOf(x) === id));
  return used.length ? { luts: Object.fromEntries(used) } : {};
}

/** Adds the looks that items of the project use and that it does not have yet. */
export function withLuts(p: Project, luts: Luts | undefined): Project {
  const missing = Object.entries(lutsOf({ luts }, [...p.clips, ...(p.overlays ?? [])]).luts ?? {}).filter(([id]) => !p.luts?.[id]);
  return missing.length ? { ...p, luts: { ...p.luts, ...Object.fromEntries(missing) } } : p;
}

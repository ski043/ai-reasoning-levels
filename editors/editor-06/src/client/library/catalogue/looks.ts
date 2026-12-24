// Colour looks: the built-in ones, and tables imported from .cube files, which live in the project.
import { encodeTable, LOOKS, parseCube } from '@shared/render';
import type { Look, Project } from '@shared/types';
import { newId, setProject } from '../../edit/ops';
import { decodeText } from '../../edit/srt';
import { messageOf } from '../../state/api';
import { commit, getProject, notify } from '../../state/store';

export const NO_LOOK = 'none';
export const LUT = 'lut:';

export interface LookChoice { id: string; name: string; category: string }
export const IMPORTED = 'Imported';

/** `lut:<id>` for the project's own tables. */
export const importedLooks = (p: Pick<Project, 'luts'> | null): LookChoice[] =>
  Object.entries(p?.luts ?? {}).map(([id, l]) => ({ id: `${LUT}${id}`, name: l.name, category: IMPORTED }));

export const findLook = (id: string, p: Pick<Project, 'luts'> | null): LookChoice | undefined =>
  id === NO_LOOK ? { id, name: 'No look', category: '' } : id.startsWith(LUT) ? importedLooks(p).find((l) => l.id === id) : LOOKS.find((l) => l.id === id);

/** What a look changes on an item. A built-in look and an imported table replace each other. */
export function lookPatch(id: string, amount = 1): { look: Look | undefined; lut: Look | undefined } {
  if (id === NO_LOOK) return { look: undefined, lut: undefined };
  return id.startsWith(LUT) ? { look: undefined, lut: { id: id.slice(LUT.length), amount } } : { look: { id, amount }, lut: undefined };
}

const MAX_CUBE = 40 * 1024 ** 2;

/** Adds .cube files to the project. Returns the ids of the new looks. */
export async function importCubes(files: File[]): Promise<string[]> {
  const project = getProject()?.id, luts: NonNullable<Project['luts']> = {};
  for (const f of files) {
    try {
      if (f.size > MAX_CUBE) throw new Error('The file is too large for a colour table.');
      const table = parseCube(decodeText(new Uint8Array(await f.arrayBuffer())));
      luts[newId()] = { name: (table.title || f.name.replace(/\.cube$/i, '')).slice(0, 80), ...encodeTable(table) };
    } catch (e) {
      notify({ kind: 'error', text: `${f.name} could not be read as a colour look. ${messageOf(e)}` });
    }
  }
  const ids = Object.keys(luts);
  if (!ids.length || getProject()?.id !== project) return [];
  commit(ids.length === 1 ? `Import look ${Object.values(luts)[0].name}` : `Import ${ids.length} looks`, (p) => setProject(p, { luts: { ...p.luts, ...luts } }));
  return ids.map((id) => `${LUT}${id}`);
}

/** Takes an imported look out of the project, also from the items that use it. */
export function removeImportedLook(id: string): void {
  const key = id.slice(LUT.length), name = findLook(id, getProject())?.name ?? 'look';
  const without = <T extends { lut?: { id: string } }>(x: T): T => { if (x.lut?.id !== key) return x; const { lut: _, ...rest } = x; return rest as T; };
  commit(`Remove ${name}`, (p) => {
    const { [key]: _, ...luts } = p.luts ?? {};
    const out = setProject(p, { luts: Object.keys(luts).length ? luts : undefined });
    return { ...out, clips: out.clips.map(without), ...(out.overlays ? { overlays: out.overlays.map(without) } : {}) };
  });
}

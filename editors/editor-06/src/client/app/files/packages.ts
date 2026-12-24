// A project as one file, with everything in it: to keep it somewhere else or to go on with it on another computer.
import { create } from 'zustand';
import { api, isCancelled, messageOf, urls } from '../../state/api';
import { flushSave } from '../../state/save';
import { getMedia, getProject, notify } from '../../state/store';
import { setAside } from '../../state/uploads';
import { usedMedia } from '../../edit/ops';
import { toast } from '../../ui';
import { download } from '../notices';
import { go } from '../route';
import { fileSize } from '../words';

export const isPackage = (f: Pick<File, 'name'>): boolean => /\.rushes$/i.test(f.name);

/** The browser saves the file and shows how far it is. */
export async function saveAsFile(id: string, name: string): Promise<void> {
  const p = getProject(), open = p?.id === id ? p : null;
  // What was just done belongs into the file.
  if (open) {
    try { await flushSave(); } catch (e) { notify({ kind: 'error', text: `The project was not saved as a file. ${messageOf(e)}` }); return; }
  }
  const bytes = open ? [...usedMedia(open)].reduce((n, m) => n + (getMedia(m)?.size ?? 0), 0) : 0;
  download(urls.projectPackage(id));
  toast({ id: `package-${id}`, title: `Saving “${name || 'Untitled'}” as a file`, detail: `${bytes > 1e8 ? `About ${fileSize(bytes)}, so it takes a while. ` : ''}The browser shows how far it is. The file holds the project and everything in it.` });
}

// ---------------------------------------------------------------- opening one

export interface Opening { file: File; loaded: number; error: string | null }
/** One at a time; it can take minutes, so people can go on working meanwhile. */
export const useOpening = create<{ opening: Opening | null }>()(() => ({ opening: null }));
let stop: AbortController | null = null;
/** ms; after that people do something else, and only a message offers to go there. */
const SOON = 8000;

export async function openPackage(file: File): Promise<void> {
  if (stop) { notify({ kind: 'info', key: 'package', text: 'Another project file is still being opened.' }); return; }
  const mine = stop = new AbortController(), began = Date.now();
  useOpening.setState({ opening: { file, loaded: 0, error: null } });
  try {
    const p = await api.openPackage(file, { signal: mine.signal, onProgress: (loaded) => useOpening.setState({ opening: { file, loaded, error: null } }) });
    useOpening.setState({ opening: null });
    const show = () => { void go({ view: 'project', id: p.id }); };
    if (Date.now() - began < SOON) show(); else toast({ title: `“${p.name || 'Untitled'}” is ready`, tone: 'success', duration: 30_000, action: { label: 'Open', onClick: show } });
  } catch (e) {
    useOpening.setState({ opening: isCancelled(e) ? null : { file, loaded: 0, error: messageOf(e) } });
  } finally { stop = null; }
}
/** Opens the saved project among the files, if there is one, and returns the others. */
export function withoutPackages(files: File[]): File[] {
  const saved = files.find(isPackage);
  if (saved) void openPackage(saved);
  return files.filter((f) => !isPackage(f));
}
setAside(withoutPackages);

export const cancelOpening = (): void => { if (stop) stop.abort(); else useOpening.setState({ opening: null }); };

export function choosePackage(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.rushes';
  input.onchange = () => { const [file] = input.files ?? []; if (file) void openPackage(file); };
  input.click();
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (stop) e.preventDefault(); });

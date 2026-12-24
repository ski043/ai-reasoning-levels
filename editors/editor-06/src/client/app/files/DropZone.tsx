import { useEffect, useState } from 'react';
import { importTo } from '../../edit/actions';
import { messageOf } from '../../state/api';
import { notify } from '../../state/store';
import { filesFromDrop } from '../../state/uploads';
import { isShowingProjects, startProject } from '../route';
import { withoutPackages } from './packages';
import css from './DropZone.module.css';

const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

/** On the list of projects, files start a new video; in the editor they go to the library. A saved project is opened. */
async function take(dropped: File[], startNew: boolean): Promise<void> {
  const files = withoutPackages(dropped);
  if (!files.length) return;
  if (startNew) await startProject({});
  await importTo(files, startNew ? {} : undefined);
}

/**
 * Files may be dropped anywhere. Places with a meaning of their own, such as the timeline, prevent the default of the
 * event before it gets here; everything else is a way into the library.
 */
export function DropZone() {
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    const off = new AbortController(), { signal } = off;
    let gone: ReturnType<typeof setTimeout> | undefined;
    const hide = () => { clearTimeout(gone); setHint(null); };
    const over = (e: DragEvent) => {
      if (!hasFiles(e) || e.defaultPrevented) { hide(); return; }
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      setHint(isShowingProjects() ? 'Drop to start a new project with these files' : 'Drop to add to your library');
      // Not every browser says when a drag has left the window or was given up.
      clearTimeout(gone);
      gone = setTimeout(hide, 600);
    };
    window.addEventListener('dragenter', over, { signal });
    window.addEventListener('dragover', over, { signal });
    window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hide(); }, { signal });
    window.addEventListener('drop', (e) => {
      hide();
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const startNew = isShowingProjects();
      void filesFromDrop(e.dataTransfer!).then((files) => take(files, startNew)).catch((x: unknown) => notify({ kind: 'error', text: messageOf(x) }));
    }, { signal });
    return () => { off.abort(); clearTimeout(gone); };
  }, []);
  return hint && <div className={css.frame}><p className={css.words} role="status">{hint}</p></div>;
}

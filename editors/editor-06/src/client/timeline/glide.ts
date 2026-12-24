// After an edit, items slide to their new places. Not while something is dragged: then they have to be where the pointer is.
import { useEditor } from '../state/store';

const LENGTH = 180;
/** `name`: class that turns the movement on. */
export function installGlide(el: HTMLElement, name: string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const off = useEditor.subscribe((s, before) => {
    if (s.ui.zoom !== before.ui.zoom || s.gesture) { clearTimeout(timer); el.classList.remove(name); return; }
    if (s.project === before.project || before.gesture || !before.project || s.project?.id !== before.project.id) return;
    el.classList.add(name);
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove(name), LENGTH);
  });
  return () => { off(); clearTimeout(timer); };
}

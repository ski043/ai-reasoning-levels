// One drag = one undo step. Every update starts again from the project as it was when the
// drag began, so the result depends only on where the pointer is now. The store keeps that
// base, and whatever else changes the project during the drag goes underneath it.
import { useEditor } from '../state/store.ts';
import type { Project } from '../../../shared/types.ts';

export class Gesture {
  /** the project as the drag found it */
  readonly base: Project;

  constructor(label: string) {
    const s = useEditor.getState();
    this.base = structuredClone(s.project!);
    s.beginGesture(label);
  }

  update(recipe: (draft: Project) => void) {
    useEditor.getState().updateGesture(recipe);
  }

  commit() {
    useEditor.getState().commitGesture();
  }

  cancel() {
    useEditor.getState().cancelGesture();
  }
}

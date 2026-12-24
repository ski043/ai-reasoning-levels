import type { Project } from '@shared/types';
import { committedProject, useEditor } from '../../state/store';

/** The project as of the last finished change: panels do not draw themselves again while something is dragged. */
export const useSettledProject = (): Project | null => useEditor(committedProject);

// "This project" or "All files": every file can be used in every project, but people look for the ones of this video.
import { useMemo } from 'react';
import { create } from 'zustand';
import type { MediaItem, Project } from '@shared/types';
import { usedMedia } from '../../edit/ops';
import { useMediaList } from '../../state/hooks';
import { useSettledProject } from '../common/hooks';

export type Scope = 'project' | 'all';

/** What somebody chose, by project, until the page closes. */
const useChosen = create<Record<string, Scope>>()(() => ({}));
const NOTHING: ReadonlySet<string> = new Set();

/** Files that were imported in this project or are used in it. */
export const ownFiles = (files: readonly MediaItem[], project: Pick<Project, 'id'>, used: ReadonlySet<string>): MediaItem[] =>
  files.filter((m) => m.projectId === project.id || used.has(m.id));

export interface FileScope {
  files: readonly MediaItem[];
  own: readonly MediaItem[];
  used: ReadonlySet<string>;
  scope: Scope;
  choose(scope: Scope): void;
}
/** The project's own files come first as soon as it has any. */
export function useFileScope(): FileScope {
  const files = useMediaList(), project = useSettledProject(), id = project?.id ?? '';
  const used = useMemo(() => (project ? usedMedia(project) : NOTHING), [project]);
  const own = useMemo(() => (id ? ownFiles(files, { id }, used) : []), [files, id, used]);
  const scope = useChosen((s) => s[id]) ?? (own.length ? 'project' : 'all');
  return { files, own, used, scope, choose: (next) => useChosen.setState({ [id]: next }) };
}

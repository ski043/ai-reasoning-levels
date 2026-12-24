// Everybody's exports are listed, but only some of them are worth a message here.
import type { ExportJob } from '@shared/types';
import { getProject } from '../../state/store';
import { stored } from '../../ui';

/** Exports that were started in this browser. */
const started = stored<string[]>('exports.started', []);
export const noteStarted = (id: string): void => started.set((list) => [...list.slice(-99), id]);
export const concernsMe = (j: Pick<ExportJob, 'id' | 'projectId'>): boolean => j.projectId === getProject()?.id || started.get().includes(j.id);

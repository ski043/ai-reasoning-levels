// Finished exports take room, so they can go one by one. Their project is not touched.
import type { ExportJob } from '@shared/types';
import { api, ApiError, messageOf } from '../../state/api';
import { dropExport, isExportOver, notify, useEditor } from '../../state/store';
import { confirm } from '../../ui';
import { fileSize } from '../words';
import { exportName } from './start';

export async function removeExports(jobs: readonly ExportJob[]): Promise<void> {
  const failed: unknown[] = [];
  await Promise.all(jobs.filter(isExportOver).map((j) => api.removeExport(j.id).then(() => dropExport(j.id), (e: unknown) => {
    // Another window was faster.
    if (e instanceof ApiError && e.status === 404) dropExport(j.id); else failed.push(e);
  })));
  if (failed.length) notify({ kind: 'error', text: `${failed.length === 1 ? 'An export was' : `${failed.length} exports were`} not removed. ${messageOf(failed[0])}` });
}

/** Asks first when a file is lost. false: it is still there. */
export async function askToRemove(j: ExportJob): Promise<boolean> {
  if (j.status === 'done' && !(await confirm({
    title: `Remove the export “${exportName(j)}”?`, detail: `The finished file${j.size ? ` (${fileSize(j.size)})` : ''} is deleted from Rushes and cannot be brought back. What you downloaded stays, and so does the project.`, action: 'Remove export', tone: 'danger',
  }))) return false;
  await removeExports([j]);
  return !useEditor.getState().exports[j.id];
}
export const bytesOf = (jobs: readonly ExportJob[]): number => jobs.reduce((n, j) => n + (j.size ?? 0), 0);

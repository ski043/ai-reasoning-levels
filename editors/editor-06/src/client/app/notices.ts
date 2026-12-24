// Shows messages from the store in the corner, and says when an export that somebody here waits for has ended.
import type { ExportJob } from '@shared/types';
import { urls } from '../state/api';
import { dismissNotice, getProject, useEditor, type Notice } from '../state/store';
import { toast } from '../ui';
import { openDialog, useDialogs } from './dialog-state';
import { noteProgress } from './export/estimate';
import { concernsMe } from './export/mine';
import { exportName } from './export/start';

function showNotice(n: Notice): void {
  toast({ id: n.key ? `notice-${n.key}` : n.id, title: n.text, tone: n.kind === 'error' ? 'error' : 'info', action: n.action && { label: n.action.label, onClick: n.action.run } });
  dismissNotice(n.id);
}

/** Downloads a file without leaving the page. */
export function download(href: string, name = ''): void {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
}

const isRunning = (j: ExportJob | undefined) => j?.status === 'queued' || j?.status === 'running';

function exportEnded(job: ExportJob): void {
  const dialog = useDialogs.getState(), own = job.projectId === getProject()?.id;
  if (!concernsMe(job) || (dialog.open && dialog.id === 'export' && own)) return;
  const show = { label: 'Show', onClick: () => openDialog('export', job.id) };
  if (job.status === 'done') toast({ id: `export-${job.id}`, title: `${exportName(job)} is ready`, tone: 'success', duration: 12_000, action: own ? show : { label: 'Download', onClick: () => download(urls.exportFile(job.id, true)) } });
  if (job.status === 'failed') toast({ id: `export-${job.id}`, title: `${exportName(job)} was not exported`, detail: job.error ?? undefined, tone: 'error', action: own ? show : undefined });
}

export function watchNotices(): () => void {
  useEditor.getState().notices.forEach(showNotice);
  Object.values(useEditor.getState().exports).forEach((j) => noteProgress(j));
  return useEditor.subscribe((s, before) => {
    if (s.notices !== before.notices) s.notices.forEach(showNotice);
    if (s.exports !== before.exports) {
      for (const job of Object.values(s.exports)) {
        if (job === before.exports[job.id]) continue;
        noteProgress(job);
        if (isRunning(before.exports[job.id]) && !isRunning(job)) exportEnded(job);
      }
    }
  });
}

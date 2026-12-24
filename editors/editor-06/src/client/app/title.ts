// The title of the browser tab: the project, and how far its export is.
import type { ExportJob } from '@shared/types';
import { useEditor, type EditorState } from '../state/store';
import { concernsMe } from './export/mine';
import { useRoute } from './route';
import { percentText } from './words';

/** Progress of what is being exported from one project or, without an id, from all of them. null when nothing is. */
export function exportProgress(exports: Record<string, ExportJob>, projectId?: string): { count: number; part: number } | null {
  const running = Object.values(exports).filter((j) => (j.status === 'queued' || j.status === 'running') && (!projectId || j.projectId === projectId));
  if (!running.length) return null;
  const total = running.reduce((n, j) => n + Math.max(1, j.duration), 0);
  return { count: running.length, part: running.reduce((n, j) => n + j.progress * Math.max(1, j.duration), 0) / total };
}

/** An export ended while the tab was in the background. */
let ready = false;

function titleOf(s: EditorState): string {
  const all = useRoute.getState().route.view === 'projects', name = all ? 'Projects' : s.project?.name.trim() || (s.project ? 'Untitled' : '');
  const exporting = all ? exportProgress(Object.fromEntries(Object.entries(s.exports).filter(([, j]) => concernsMe(j)))) : exportProgress(s.exports, s.project?.id), page = name ? `${name} - Rushes` : 'Rushes';
  if (exporting) return `${percentText(exporting.part)} ${page}`;
  return ready ? `Ready: ${page}` : page;
}

export function keepTitle(): () => void {
  const off = new AbortController();
  const show = () => { const t = titleOf(useEditor.getState()); if (document.title !== t) document.title = t; };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { ready = false; show(); } }, { signal: off.signal });
  const stops = [
    useRoute.subscribe(show),
    useEditor.subscribe((s, before) => {
      if (document.hidden && exportProgress(before.exports, s.project?.id) && !exportProgress(s.exports, s.project?.id)) ready = true;
      if (s.project !== before.project || s.exports !== before.exports) show();
    }),
  ];
  show();
  return () => { off.abort(); stops.forEach((f) => f()); };
}

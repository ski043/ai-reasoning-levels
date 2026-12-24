import { createRoot } from 'react-dom/client';
import { emptyProject } from '../../shared/model.ts';
import { App } from './App.tsx';
import { api } from './api.ts';
import { handleKey } from './commands.ts';
import { fontsReady } from './engine/text.ts';
import { refreshMedia } from './state/media.ts';
import { LAST_KEY, openProject, startPersisting } from './state/persist.ts';
import { toast } from './state/toasts.ts';
import './styles.css';

async function newestOrNew(): Promise<string> {
  const projects = await api.listProjects();
  const last = localStorage.getItem(LAST_KEY);
  if (last && projects.some((p) => p.id === last)) return last;
  const newest = [...projects].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
  return newest?.id ?? (await api.createProject(emptyProject('My first video'))).id;
}

async function boot(): Promise<void> {
  startPersisting();
  window.addEventListener('keydown', handleKey);
  await Promise.all([refreshMedia(), fontsReady.catch(() => {})]);
  const wanted = new URLSearchParams(location.search).get('project');
  try {
    await openProject(wanted ?? (await newestOrNew()));
  } catch (e) {
    if (!wanted) throw e;
    toast('That project does not exist. Here is your latest one instead.', 'error', 7000);
    await openProject(await newestOrNew());
  }
}

const root = createRoot(document.getElementById('root')!);
root.render(<App />);

const start = () =>
  boot().catch((e: Error) => {
    toast(`${e.message} Retrying…`, 'error', 3000);
    setTimeout(start, 3000);
  });
void start();

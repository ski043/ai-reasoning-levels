import { render } from 'preact';
import { App } from './ui/App.tsx';
import { api } from './api.ts';
import { createProject, emit, emptyProject, openProject, refreshMedia, toast } from './store.ts';
import './styles.css';

render(<App />, document.getElementById('app')!);

async function boot() {
  await refreshMedia();
  const wanted = new URLSearchParams(location.search).get('project');
  if (wanted) {
    try {
      return await openProject(wanted, false);
    } catch (e: any) {
      if (e.status !== 404) throw e;
      toast('That project does not exist', 'error');
    }
  }
  const projects = await api.projects();
  const last = localStorage.getItem('cutline.last');
  const pick = projects.find((p) => p.id === last) ?? [...projects].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0];
  if (pick) await openProject(pick.id);
  else await createProject(emptyProject('My first video'));
}

boot()
  .catch((e) => toast(`Could not start: ${e.message}`, 'error'))
  .finally(emit);

// Handle for automated tests and debugging.
import { player, seek } from './engine/player.ts';
import { state } from './store.ts';
(window as any).__cutline = { player, seek, state };

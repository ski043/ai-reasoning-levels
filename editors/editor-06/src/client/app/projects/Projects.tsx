import { ArrowLeft, FileUp, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { messageOf } from '../../state/api';
import { notify, useEditor } from '../../state/store';
import { Button, cx, EmptyState, IconButton, SearchField, Select, Skeleton, stored, useRovingFocus } from '../../ui';
import { useDeleted } from '../deleted/deleted';
import { DeletedList } from '../deleted/DeletedList';
import { openDialog } from '../dialog-state';
import { removeExports } from '../export/remove';
import { choosePackage, saveAsFile } from '../files/packages';
import { closeProjects, go, openCopy } from '../route';
import { plural } from '../words';
import { askToDelete } from './ask-delete';
import { arrange, fits, removeProject, SORTS, useOverview, type Sort } from './overview';
import { ProjectCard } from './ProjectCard';
import { Welcome } from './Welcome';
import css from './Projects.module.css';

const sorting = stored<Sort>('projects.sort', 'changed');

/** All projects, in the whole window. The open one stays as it is underneath. */
export function Projects() {
  const { projects: all, error } = useOverview(), sort = sorting.use();
  const [query, setQuery] = useState(''), [renaming, setRenaming] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null), grid = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null);
  useRovingFocus(grid);
  useKeys(page, search);
  const shown = useMemo(() => (all ? arrange(all, query, sort) : []), [all, query, sort]);
  const deleted = useDeleted().filter((x) => x.kind === 'project' && fits(x.name, query));
  // It may still be on its way when the list is shown first.
  const openId = useEditor((s) => s.project?.id), openName = useEditor((s) => s.project?.name);

  const remove = async (id: string) => {
    const p = all?.find((x) => x.id === id);
    const exports = p && (await askToDelete(p));
    if (!p || !exports) return;
    const at = shown.findIndex((x) => x.id === id), next = shown[at + 1] ?? shown[at - 1];
    if (!(await removeProject(p))) return;
    void removeExports(exports);
    requestAnimationFrame(() => (grid.current?.querySelector<HTMLElement>(`[data-project="${next?.id}"] a`) ?? search.current ?? page.current)?.focus());
  };

  return (
    <main ref={page} className={css.page} data-covers-editor aria-label="Projects" tabIndex={-1}>
      <header className={css.head}>
        <IconButton icon={ArrowLeft} size="l" label={openId ? `Back to ${openName || 'Untitled'}` : 'Back to the editor'} shortcut="Escape" onClick={closeProjects} />
        <h1 className={css.title}>Projects</h1>
        {!!all?.length && (
          <>
            <SearchField ref={search} className={css.search} value={query} onChange={setQuery} placeholder="Search projects" shortcut="Mod+F" />
            <Select size="m" width={140} label="Order" value={sort} options={SORTS} onChange={(v) => sorting.set(v)} />
            <Button icon={FileUp} title="A .rushes file, made with Save project as a file" onClick={choosePackage}>Open project file</Button>
            <Button variant="primary" icon={Plus} onClick={() => openDialog('new-project')}>New project</Button>
          </>
        )}
      </header>
      <div className={css.scroll}>
        {!all && !error && <div className={css.grid} aria-hidden>{[0, 1, 2, 3].map((i) => <div key={i} className={css.waiting}><Skeleton height="auto" className={css.waitingPicture} /><Skeleton width="55%" /></div>)}</div>}
        {!all && error && <EmptyState tone="error" title="Your projects could not be loaded" detail={error} />}
        {all?.length === 0 && <Welcome />}
        {!!all?.length && !shown.length && <EmptyState title={`No project is called “${query}”`} action={<Button onClick={() => { setQuery(''); search.current?.focus(); }}>Show all projects</Button>} />}
        <div ref={grid} className={css.grid} role="list" aria-label="Projects">
          {shown.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              isOpen={p.id === openId}
              renaming={renaming === p.id}
              onOpen={() => { if (p.id === openId) closeProjects(); else void go({ view: 'project', id: p.id }); }}
              onRename={(on) => setRenaming(on ? p.id : null)}
              onDuplicate={() => { openCopy(p.id).catch((e: unknown) => notify({ kind: 'error', text: messageOf(e) })); }}
              onSave={() => void saveAsFile(p.id, p.name)}
              onDelete={() => void remove(p.id)}
            />
          ))}
        </div>
        {all && deleted.length > 0 && <div className={cx(css.deleted, !all.length && css.afterWelcome)}><DeletedList items={deleted} /></div>}
        <p className={css.spoken} role="status">{query ? `${plural(shown.length, 'project')} found` : ''}</p>
      </div>
    </main>
  );
}

/** Focus starts on the first project (or the page), and Escape leads back. */
function useKeys(page: React.RefObject<HTMLElement | null>, search: React.RefObject<HTMLInputElement | null>) {
  useLayoutEffect(() => { page.current?.focus(); }, [page]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.getElementById('root')?.getAttribute('aria-hidden') === 'true' || document.querySelector('[data-ui-layer]')) return;
      const typing = document.activeElement instanceof HTMLInputElement;
      if (e.key === 'Escape' && !typing) { e.preventDefault(); closeProjects(); }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'f' || e.key === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); search.current?.focus(); search.current?.select(); }
      // From the page itself the arrow keys go to the first project.
      if (/^Arrow/.test(e.key) && document.activeElement === page.current) { e.preventDefault(); page.current?.querySelector<HTMLElement>('[data-roving]')?.focus(); }
      if (e.altKey && e.code === 'KeyN') { e.preventDefault(); openDialog('new-project'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page, search]);
}

import type { MouseEvent } from 'react';
import type { ProjectSummary } from '../../state/api';
import { useEditor } from '../../state/store';
import { Button, formatDuration } from '../../ui';
import { addressOf, go, showProjects } from '../route';
import { timeAgo } from '../words';
import { arrange, useOverview } from './overview';
import { Picture } from './ProjectCard';
import css from './Recent.module.css';

const MOST = 3;

/** On the start screen of an empty project: the projects changed last. `small`: there is no room for pictures. */
export function Recent({ small }: { small: boolean }) {
  const open = useEditor((s) => s.project?.id), { projects } = useOverview();
  const others = arrange((projects ?? []).filter((p) => p.id !== open && (p.clipCount || p.duration)), '', 'changed');
  if (!others.length) return null;
  return (
    <div className={css.recent} role="group" aria-label="Projects changed last">
      {!small && <p className={css.text}>Or go on with</p>}
      {!small && <div className={css.list}>{others.slice(0, MOST).map((p) => <Entry key={p.id} project={p} />)}</div>}
      <Button variant="quiet" onClick={showProjects}>{small || others.length > MOST ? `All projects (${others.length})` : 'All projects'}</Button>
    </div>
  );
}

function Entry({ project: p }: { project: ProjectSummary }) {
  const name = p.name || 'Untitled', route = { view: 'project', id: p.id } as const;
  const onClick = (e: MouseEvent) => {
    // Command-click and the like do what they do for every link.
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    void go(route);
  };
  return (
    <a className={css.entry} href={addressOf(route)} draggable={false} title={`${name}, changed ${timeAgo(p.updatedAt)}`} aria-label={`Open ${name}, ${formatDuration(p.duration)}, changed ${timeAgo(p.updatedAt)}`} onClick={onClick}>
      <Picture project={p} />
      <span className={css.name}>{name}</span>
    </a>
  );
}

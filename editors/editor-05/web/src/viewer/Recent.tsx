import { useEffect, useState } from 'react';
import { Cover } from '../dialogs/Projects.tsx';
import { api, type ProjectSummary } from '../lib/api.ts';
import { timeAgo } from '../lib/util.ts';
import { openDialog } from '../state/editor.ts';
import { goTo } from '../state/saving.ts';
import { Button } from '../ui/kit.tsx';

/** The last projects, so work goes on with one click. */
export function Recent({ count }: { count: number }) {
  const [list, setList] = useState<ProjectSummary[]>([]);
  useEffect(() => { void api.projects().then((all) => setList(all.sort((a, b) => b.updatedAt - a.updatedAt)), () => undefined); }, []);
  if (list.length === 0) return null;
  return (
    <div className="recent">
      <p>or go on with a project</p>
      <div>
        {list.slice(0, count).map((p) => (
          <button key={p.id} type="button" onClick={() => void goTo(p.id)}>
            <Cover project={p} />
            <strong className="cutoff">{p.name}</strong>
            <small>{timeAgo(p.updatedAt)}</small>
          </button>
        ))}
      </div>
      {list.length > count && <Button small onClick={() => openDialog({ kind: 'projects' })}>All {list.length} projects</Button>}
    </div>
  );
}

// The question before a project is deleted. Its finished exports stay in Storage, unless people want them gone too.
import { useState } from 'react';
import type { ExportJob } from '@shared/types';
import type { ProjectSummary } from '../../state/api';
import { isExportOver, useEditor } from '../../state/store';
import { Checkbox, confirm } from '../../ui';
import { bytesOf } from '../export/remove';
import { fileSize, plural } from '../words';
import css from './Projects.module.css';

function AlsoExports({ jobs, onChange }: { jobs: ExportJob[]; onChange(on: boolean): void }) {
  const [on, setOn] = useState(false);
  return (
    <Checkbox className={css.also} checked={on} onChange={(v) => { setOn(v); onChange(v); }} detail={on ? 'Exports cannot be brought back.' : 'Without this, you still find them under Storage.'}>
      Also delete its {plural(jobs.length, 'finished export')} ({fileSize(bytesOf(jobs))})
    </Checkbox>
  );
}

/** null: keep everything. Otherwise the exports that go together with the project. */
export async function askToDelete(p: ProjectSummary): Promise<ExportJob[] | null> {
  const jobs = Object.values(useEditor.getState().exports).filter((j) => j.projectId === p.id && isExportOver(j)), finished = jobs.filter((j) => j.status === 'done');
  let also = false;
  const yes = await confirm({
    title: `Delete “${p.name || 'Untitled'}”?`, action: 'Delete project', tone: 'danger',
    detail: <>You can bring it back for 24 hours: it is listed at the end of this page and under Storage. The files in it stay in your library.{finished.length > 0 && <AlsoExports jobs={finished} onChange={(on) => { also = on; }} />}</>,
  });
  // Tries that failed or were cancelled are of no use without the project.
  return yes ? jobs.filter((j) => also || j.status !== 'done') : null;
}

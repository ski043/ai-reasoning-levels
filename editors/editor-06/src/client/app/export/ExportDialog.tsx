import { useRef, useState } from 'react';
import type { ExportJob } from '@shared/types';
import { messageOf } from '../../state/api';
import { useExports, useProject } from '../../state/hooks';
import { isExportOver } from '../../state/store';
import { Button, Dialog, EmptyState, Tabs } from '../../ui';
import { useDialogs, type DialogPartProps } from '../dialog-state';
import { Exports } from './Exports';
import { useExportForm } from './form';
import { NewExport } from './NewExport';
import { startExport } from './start';
import css from './Export.module.css';

type View = 'new' | 'list';

/** `about` is 'list' or the id of an export to show first. */
export function ExportDialog({ open, onClose }: DialogPartProps) {
  const about = useDialogs((s) => s.about), jobs = useExports(), project = useProject();
  const [view, setView] = useState<View>(about && jobs.length ? 'list' : 'new');
  const [chosen, setChosen] = useState<string | null>(about && about !== 'list' ? about : jobs.find((j) => j.status === 'running')?.id ?? null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const form = useExportForm(), main = useRef<HTMLButtonElement>(null);
  const start = async (options = form.options) => {
    if (busy || (options === form.options && form.tooLong)) return;
    setBusy(true);
    setError(null);
    try { const job = await startExport(options); setChosen(job.id); setView('list'); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  };
  const again = (job: ExportJob) => { void start(job.options); };
  if (!project) return null;
  const running = jobs.filter((j) => !isExportOver(j)).length;
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title="Export"
      size="l"
      bare
      initialFocus={main}
      footerStart={error ? <p className={css.error} role="alert">{error}</p> : <p className={css.note}>{view === 'new' ? 'You can close this window and go on editing while it exports.' : running ? 'Goes on in the background when you close this window.' : ''}</p>}
      footer={view === 'new'
        ? <><Button size="l" onClick={onClose}>Cancel</Button><Button ref={main} size="l" variant="primary" busy={busy} disabled={form.empty || form.tooLong} onClick={() => void start()}>Export</Button></>
        : <Button ref={main} size="l" onClick={onClose}>Close</Button>}
    >
      <Tabs
        className={css.tabs}
        label="Export"
        value={view}
        onChange={(v) => { setView(v); setError(null); }}
        items={[
          { value: 'new', label: 'New export', content: form.empty ? <EmptyState className={css.empty} title="There is nothing to export yet" detail="Put a clip on the timeline first." /> : <NewExport form={form} onLeave={onClose} onSubmit={() => void start()} /> },
          { value: 'list', label: 'Finished and running', count: jobs.length || undefined, content: <Exports jobs={jobs} chosen={chosen} onChoose={setChosen} onAgain={again} onLeave={onClose} busy={busy} /> },
        ]}
      />
    </Dialog>
  );
}

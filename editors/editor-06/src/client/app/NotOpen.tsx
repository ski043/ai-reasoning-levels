import { FilePlus2, FolderOpen, RotateCcw } from 'lucide-react';
import { useEffect } from 'react';
import { UNREACHABLE } from '../state/api';
import { useEditor } from '../state/store';
import { Button, Logo } from '../ui';
import { openDialog } from './dialog-state';
import { showProjects, tryAgain } from './route';
import css from './NotOpen.module.css';

/** Instead of the editor when a project cannot be opened: says why, and shows ways on. */
export function NotOpen() {
  const error = useEditor((s) => s.error), connected = useEditor((s) => s.connected), away = error === UNREACHABLE;
  // As soon as the server is back this page is over by itself.
  useEffect(() => { if (away && connected) { const t = setTimeout(tryAgain, 300); return () => clearTimeout(t); } }, [away, connected]);
  return (
    <main className={css.page}>
      <div className={css.box}>
        <Logo size={28} />
        <h1 className={css.title}>{away ? 'Rushes cannot reach its server' : 'This project cannot be opened'}</h1>
        <p className={css.text}>{away ? 'Check that Rushes is still running on this computer. This page goes on by itself as soon as the server answers.' : `${error ?? 'Something went wrong.'} Your other projects are not affected.`}</p>
        <div className={css.actions}>
          {away
            ? <Button size="l" icon={RotateCcw} onClick={tryAgain}>Try again</Button>
            : <>
                <Button size="l" variant="primary" icon={FolderOpen} onClick={showProjects}>My projects</Button>
                <Button size="l" icon={FilePlus2} onClick={() => openDialog('new-project')}>New project</Button>
              </>}
        </div>
      </div>
    </main>
  );
}

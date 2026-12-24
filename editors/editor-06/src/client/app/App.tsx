import { useLayoutEffect } from 'react';
import { installShortcuts } from '../edit/commands';
import { Inspector } from '../inspector/Inspector';
import { LibraryPanel, LibraryRail } from '../library/Library';
import { useEditor } from '../state/store';
import { Timeline } from '../timeline/Timeline';
import { ProgressBar } from '../ui';
import { Viewer } from '../viewer/Viewer';
import { startFollowing } from '../inspector/sound/following';
import { installCommands } from './commands';
import { ConflictDialog } from './Conflict';
import { Dialogs } from './Dialogs';
import { DropZone } from './files/DropZone';
import { UploadTray } from './files/UploadTray';
import { FirstCut } from './FirstCut';
import { watchNotices } from './notices';
import { NotOpen } from './NotOpen';
import { OfflineBanner } from './OfflineBanner';
import { Projects } from './projects/Projects';
import { watchPlace } from './place';
import { watchPresence } from './presence';
import { start, useRoute } from './route';
import { followScale } from './settings/scale';
import { Shell } from './Shell';
import { keepTitle } from './title';
import { watchRoom } from './storage/room';
import { TopBar } from './TopBar';
import css from './App.module.css';

export function App() {
  // Before the first paint, so the top bar knows its commands right away.
  useLayoutEffect(() => {
    const stops = [followScale(), installCommands(), installShortcuts(), watchNotices(), keepTitle(), watchPlace(), watchPresence(), watchRoom(), startFollowing()];
    start();
    return () => stops.forEach((stop) => stop());
  }, []);
  const covered = useRoute((s) => s.route.view === 'projects'), failed = useEditor((s) => s.status === 'error');
  return (
    <>
      <div className={css.app}>
        <OfflineBanner />
        <div className={css.stage}>
          {/* The editor keeps its size and state under the list of projects, but cannot be reached there. */}
          <div className={css.editor} inert={covered} data-covered={covered || undefined}>{failed ? <NotOpen /> : <Editor />}</div>
          {covered && <Projects />}
        </div>
      </div>
      <ConflictDialog />
      <Dialogs />
      <UploadTray />
      <DropZone />
    </>
  );
}

function Editor() {
  const ready = useEditor((s) => !!s.project);
  // While a project is loading every part keeps its place and only its content is missing.
  return (
    <>
      <Shell
        topBar={<TopBar />}
        rail={ready && <LibraryRail />}
        library={ready && <LibraryPanel />}
        viewer={ready && <Viewer />}
        inspector={ready && <div className={css.side}><div className={css.grow}><Inspector /></div><FirstCut /></div>}
        timeline={ready && <Timeline />}
      />
      {!ready && <ProgressBar value={null} label="Opening the project" className={css.loading} />}
    </>
  );
}

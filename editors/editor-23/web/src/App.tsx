// The shell: top bar, library, preview, inspector, timeline, and the dialogs above them.
import { LoaderCircle, RotateCw, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useShortcuts } from './shortcuts.ts';
import { useEditor } from './state/store.ts';
import { Timeline } from './timeline/Timeline.tsx';
import { ConfirmHost } from './ui/common/Confirm.tsx';
import { DropOverlay } from './ui/common/DropOverlay.tsx';
import { Logo } from './ui/common/Logo.tsx';
import { MenuHost } from './ui/common/Menu.tsx';
import { Splitter } from './ui/common/Splitter.tsx';
import { Toasts } from './ui/common/Toasts.tsx';
import { Tooltips } from './ui/common/Tooltips.tsx';
import { CommandPalette } from './ui/dialogs/CommandPalette.tsx';
import { ExportDialog } from './ui/dialogs/ExportDialog.tsx';
import { ShortcutsDialog } from './ui/dialogs/ShortcutsDialog.tsx';
import { overall, refreshExports, useExports } from './ui/exports.ts';
import { Inspector } from './ui/inspector/Inspector.tsx';
import { Library } from './ui/library/Library.tsx';
import { PendingTakes } from './ui/library/PendingTakes.tsx';
import { Recorder, recorderBusy } from './ui/library/Recorder.tsx';
import { SourceViewer } from './ui/library/SourceViewer.tsx';
import { toggleFullscreen } from './ui/preview/Transport.tsx';
import { Preview } from './ui/preview/Preview.tsx';
import { VersionDialog } from './ui/preview/VersionDialog.tsx';
import { ProjectsDialog } from './ui/top/ProjectsDialog.tsx';
import { useVoice } from './ui/library/voice.ts';
import { TopBar } from './ui/top/TopBar.tsx';
import { initialInspector, initialLibrary, openDialog, useUi } from './ui/uiStore.ts';
import { useUploads } from './ui/upload.ts';

const TOP_BAR = 48;
const MIN_PREVIEW_W = 440;
const MIN_PREVIEW_H = 270;

function useWindowSize() {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const resize = () => setSize({ w: innerWidth, h: innerHeight });
    addEventListener('resize', resize);
    return () => removeEventListener('resize', resize);
  }, []);
  return size;
}

function Splash({ onRetry }: { onRetry(): void }) {
  const error = useUi((s) => s.bootError);
  return (
    <div className="splash">
      <Logo size={56} />
      <h1>Reelsmith</h1>
      {error ? (
        <>
          <p className="splash-error">
            <TriangleAlert size={16} /> The editor could not reach its server.
          </p>
          <small>{error}</small>
          <button className="btn primary large" onClick={onRetry}>
            <RotateCw size={15} /> Try again
          </button>
        </>
      ) : (
        <p>
          <LoaderCircle size={16} className="spin" /> Opening your project…
        </p>
      )}
    </div>
  );
}

function Editor() {
  const window = useWindowSize();
  const libraryWidth = useUi((s) => s.libraryWidth);
  const inspectorWidth = useUi((s) => s.inspectorWidth);
  const timelineHeight = useUi((s) => s.timelineHeight);
  const dialog = useUi((s) => s.dialog);
  const viewing = useUi((s) => s.viewing);
  const projectId = useEditor((s) => s.project!.id);
  const name = useEditor((s) => s.project!.name);
  const set = useUi.getState().set;

  useShortcuts({
    openExport: () => openDialog('export'),
    openShortcuts: () => openDialog('shortcuts'),
    openPalette: () => openDialog('palette'),
    toggleFullscreen,
  });

  // the tab says how far an export is, also while the user is somewhere else
  const jobs = useExports((s) => s.list);
  const others = useExports((s) => s.others);
  const unseen = useExports((s) => s.unseen);
  const rendering = overall([...jobs, ...others]);
  const percent = rendering ? Math.round(rendering.progress * 100) : null;
  useEffect(() => {
    const state = percent !== null ? `${percent}% exporting · ` : unseen === 'done' ? 'Export done · ' : unseen === 'failed' ? 'Export failed · ' : '';
    document.title = `${state}${name} · Reelsmith`;
  }, [name, percent, unseen]);

  useEffect(() => {
    void refreshExports(projectId);
  }, [projectId]);

  // stored sizes are wishes: the window decides how much of them fits
  const fit = (wish: number, min: number, max: number) => Math.round(Math.max(min, Math.min(wish, max)));
  const inspector = fit(inspectorWidth, 264, window.w - 320 - MIN_PREVIEW_W);
  const library = fit(libraryWidth, 300, window.w - inspector - MIN_PREVIEW_W);
  const timeline = fit(timelineHeight, 180, window.h - TOP_BAR - MIN_PREVIEW_H);
  // messages sit just above the player's controls, so they never cover the timeline
  useEffect(() => {
    document.documentElement.style.setProperty('--timeline-height', `${timeline}px`);
    return () => void document.documentElement.style.removeProperty('--timeline-height');
  }, [timeline]);

  return (
    <div className="app">
      <TopBar />
      <main className="workspace">
        <Library width={library} />
        <Splitter axis="x" label="Resize the library" value={library} direction={1} min={300} max={() => Math.min(620, innerWidth - inspector - MIN_PREVIEW_W)} initial={initialLibrary()} onChange={(v) => set({ libraryWidth: v })} />
        <Preview />
        <Splitter axis="x" label="Resize the inspector" value={inspector} direction={-1} min={264} max={() => Math.min(460, innerWidth - library - MIN_PREVIEW_W)} initial={initialInspector()} onChange={(v) => set({ inspectorWidth: v })} />
        <Inspector width={inspector} />
      </main>
      <Splitter axis="y" label="Resize the timeline" value={timeline} direction={-1} min={180} max={() => innerHeight - TOP_BAR - MIN_PREVIEW_H} initial={Math.round(innerHeight * 0.34)} onChange={(v) => set({ timelineHeight: v })} />
      <div className="timeline-pane" style={{ height: timeline }}>
        <Timeline />
      </div>

      {dialog === 'projects' && <ProjectsDialog />}
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'shortcuts' && <ShortcutsDialog />}
      {dialog === 'palette' && <CommandPalette />}
      {dialog === 'record' && <Recorder />}
      <VersionDialog />
      {viewing && <SourceViewer />}
      <DropOverlay />
    </div>
  );
}

export function App({ onRetry }: { onRetry(): void }) {
  const ready = useEditor((s) => !!s.project);

  useEffect(() => {
    // what exists only in this tab deserves a question before it closes: unsaved changes,
    // files on their way up, and a recording that is running or being saved
    const guard = (e: BeforeUnloadEvent) => {
      // fields that save on leaving them would lose what was typed on a reload
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'text')) field.blur();
      const { saveStatus } = useEditor.getState();
      const unsaved = saveStatus === 'offline' || saveStatus === 'conflict' || saveStatus === 'error';
      const voice = useVoice.getState().phase;
      const busy = useUploads.getState().uploads.length > 0 || recorderBusy.on || voice === 'recording' || voice === 'saving';
      if (unsaved || busy) e.preventDefault();
    };
    addEventListener('beforeunload', guard);
    return () => removeEventListener('beforeunload', guard);
  }, []);

  return (
    <>
      {ready ? <Editor /> : <Splash onRetry={onRetry} />}
      {ready && <PendingTakes />}
      <ConfirmHost />
      <MenuHost />
      <Toasts />
      <Tooltips />
    </>
  );
}

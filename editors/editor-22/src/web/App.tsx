import { useEffect, useRef, useState } from 'react';
import { useStore, set, setPrefs, dismissToast, get, setModal } from './store.ts';
import { importFiles } from './actions.ts';
import { resumeExportWatch } from './exports.ts';
import { installShortcuts } from './shortcuts.ts';
import { TopBar } from './ui/TopBar.tsx';
import { Rail, Panel } from './ui/Panels.tsx';
import { Stage } from './ui/Preview.tsx';
import { Inspector } from './ui/Inspector.tsx';
import { Timeline } from './timeline/Timeline.tsx';
import { Dialogs } from './ui/Dialogs.tsx';
import { MenuHost, Button } from './ui/controls.tsx';
import { hasFiles } from './timeline/dnd.ts';

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.key} className={`toast ${t.kind}`}>
          <span>{t.text}</span>
          {t.action && (
            <button
              type="button"
              onClick={() => {
                t.action!.run();
                dismissToast(t.key);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** Lets files be dropped anywhere in the window. */
function useFileDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (--depth <= 0) done();
    };
    const overHandler = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const done = () => {
      depth = 0;
      setOver(false);
    };
    const drop = (e: DragEvent) => {
      done();
      if (!hasFiles(e)) return;
      e.preventDefault();
      set((s) => ({ prefs: { ...s.prefs, leftTab: 'media' } }));
      void importFiles([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', overHandler);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', done);
    window.addEventListener('cutwright:drop-done', done);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', overHandler);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', done);
      window.removeEventListener('cutwright:drop-done', done);
    };
  }, []);
  return over;
}

function Resizer() {
  const [on, setOn] = useState(false);
  const start = useRef({ y: 0, h: 0 });
  return (
    <div
      className={`timeline-resizer ${on ? 'on' : ''}`}
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize timeline"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { y: e.clientY, h: get().prefs.timelineHeight };
        setOn(true);
      }}
      onPointerMove={(e) => {
        if (!on) return;
        const max = window.innerHeight - 300;
        setPrefs({ timelineHeight: Math.round(Math.max(180, Math.min(max, start.current.h + start.current.y - e.clientY))) });
      }}
      onPointerUp={() => setOn(false)}
    />
  );
}

export function App() {
  const loading = useStore((s) => s.loading);
  const loadError = useStore((s) => s.loadError);
  const hasData = useStore((s) => !!s.data);
  const height = useStore((s) => s.prefs.timelineHeight);
  const projectId = useStore((s) => s.projectId);
  const dropping = useFileDrop();

  useEffect(() => installShortcuts(), []);
  // An export that is still running keeps showing its progress after a reload.
  useEffect(() => {
    if (projectId) void resumeExportWatch(projectId);
  }, [projectId]);

  if (!hasData) {
    return (
      <div className="splash">
        {loading ? (
          <>
            <div className="spinner" />
            <span>Opening your project…</span>
          </>
        ) : (
          <>
            <strong>Could not open the project</strong>
            <span>{loadError}</span>
            <div className="button-row">
              <Button variant="primary" onClick={() => location.reload()}>
                Try again
              </Button>
              <Button onClick={() => setModal({ type: 'projects' })}>Show projects</Button>
            </div>
          </>
        )}
        <Dialogs />
        <Toasts />
      </div>
    );
  }

  return (
    <div className="app" style={{ '--timeline-h': `${height}px` } as React.CSSProperties}>
      <TopBar />
      <div className="workspace">
        <Rail />
        <Panel />
        <Stage />
        <Inspector />
      </div>
      <Resizer />
      <Timeline />
      {dropping && (
        <div className="drop-overlay">
          <span>Drop to import — or drop on the timeline to add right there</span>
        </div>
      )}
      <Dialogs />
      <Toasts />
      <MenuHost />
    </div>
  );
}


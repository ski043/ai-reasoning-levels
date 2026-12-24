import { useEffect, useState } from 'react';
import { importFiles } from './actions.ts';
import { useEditor } from './state/editor.ts';
import { useUi } from './state/ui.ts';
import { Dialogs } from './ui/Dialogs.tsx';
import { Inspector } from './ui/inspector/Inspector.tsx';
import { Library } from './ui/library/Library.tsx';
import { ContextMenu, Toasts } from './ui/Overlays.tsx';
import { Timeline } from './ui/timeline/Timeline.tsx';
import { TopBar } from './ui/TopBar.tsx';
import { Viewer } from './ui/Viewer.tsx';

function Splitter() {
  return (
    <div
      className="splitter"
      onPointerDown={(e) => {
        const start = e.clientY;
        const height = useEditor.getState().view.timelineHeight;
        const move = (ev: PointerEvent) =>
          useEditor.getState().setView({ timelineHeight: Math.min(window.innerHeight - 280, Math.max(200, height + start - ev.clientY)) });
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

/** Files can be dropped anywhere in the window. */
function useWindowDrop(): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver(true);
    };
    const overF = (e: DragEvent) => hasFiles(e) && e.preventDefault();
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      if (--depth <= 0) setOver(false);
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      importFiles([...e.dataTransfer!.files]);
      useEditor.getState().setView({ tab: 'media' });
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', overF);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    const reset = () => ((depth = 0), setOver(false));
    window.addEventListener('dragend', reset);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', overF);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', reset);
    };
  }, []);
  return over;
}

export function App() {
  const ready = useEditor((s) => s.project !== null);
  const height = useEditor((s) => s.view.timelineHeight);
  const fullscreen = useUi((s) => s.fullscreen);
  const dropping = useWindowDrop();

  return (
    <div className={fullscreen ? 'app is-fullscreen' : 'app'} onContextMenu={(e) => e.preventDefault()}>
      {ready ? (
        <>
          <TopBar />
          <div className="workspace">
            <Library />
            <Viewer />
            <Inspector />
          </div>
          <Splitter />
          <div className="bottom" style={{ height }}>
            <Timeline />
          </div>
        </>
      ) : (
        <div className="booting">
          <div className="brand-mark big" />
          <p>Opening your project…</p>
        </div>
      )}
      {dropping && (
        <div className="dropveil">
          <div>Drop to import</div>
        </div>
      )}
      <Dialogs />
      <ContextMenu />
      <Toasts />
    </div>
  );
}

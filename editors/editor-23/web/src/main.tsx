import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/controls.css';
import './styles/app.css';
import './styles/library.css';
import './styles/preview.css';
import './styles/inspector.css';
import './styles/dialogs.css';
import { App } from './App.tsx';
import { boot, useEditor } from './state/store.ts';
import { loadCanvasFonts } from './ui/fonts.ts';
import { Boundary } from './ui/library/Boundary.tsx';
import { useUi } from './ui/uiStore.ts';

async function start() {
  useUi.getState().set({ bootError: null });
  // a slow or missing font must not keep the editor closed for ever
  await Promise.race([loadCanvasFonts(), new Promise((r) => setTimeout(r, 6000))]);
  void loadCanvasFonts().then(() => useUi.getState().set({ fontsReady: true }));
  try {
    await boot();
  } catch (e) {
    useUi.getState().set({ bootError: e instanceof Error ? e.message : String(e) });
  }
}

/** the last resort: the editor is drawn again, and nothing that was open is lost */
function Broken({ again, error }: { again(): void; error: Error }) {
  const reload = async () => {
    await useEditor.getState().flush(true).catch(() => {});
    location.reload();
  };
  return (
    <div className="splash" role="alert">
      <h1>Something went wrong</h1>
      <p>Your work is kept: the editor saves it as you go.</p>
      <small>{error.message}</small>
      <p>
        <button className="btn primary large" onClick={again}>
          Try again
        </button>{' '}
        <button className="btn large" onClick={() => void reload()}>
          Reload the page
        </button>
      </p>
    </div>
  );
}

let closedAt = 0;

/** a dialog that cannot be drawn is closed; the editor behind it carries on */
function closeFailed(boundary: Boundary | null, error: Error): void {
  void useEditor.getState().flush(true).catch(() => {});
  const ui = useUi.getState();
  if ((!ui.dialog && !ui.viewing) || Date.now() - closedAt < 3000) return;
  closedAt = Date.now();
  ui.set({ dialog: null, viewing: null });
  useEditor.getState().toast(`That window ran into a problem and was closed: ${error.message}`, 'error');
  boundary?.again();
}

let top: Boundary | null = null;
createRoot(document.getElementById('root')!).render(
  <Boundary ref={(b) => void (top = b ?? top)} onError={(e) => queueMicrotask(() => closeFailed(top, e))} fallback={(again, error) => <Broken again={again} error={error} />}>
    <App onRetry={start} />
  </Boundary>,
);
void start();

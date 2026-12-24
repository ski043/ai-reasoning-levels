import { useEffect, useState } from 'react';
import { AlertTriangle, AudioLines, Blend, Captions, Clapperboard, Loader2, Palette, Shapes, Type, UploadCloud, WandSparkles, X } from 'lucide-react';
import { importFiles, resolveConflict, start, store, useEditor, type Tab } from '../store/editor.ts';
import { TopBar } from './TopBar.tsx';
import { AudioPanel, MediaPanel } from './MediaPanel.tsx';
import { AssistPanel, CaptionsPanel, ElementsPanel, LooksPanel, TextPanel, TransitionsPanel } from './Panels.tsx';
import { Viewer } from './Viewer.tsx';
import { Inspector } from './Inspector.tsx';
import { Timeline } from './Timeline.tsx';
import { Dialogs } from './dialogs.tsx';
import { handleKey } from './keys.ts';
import { Modal } from './controls.tsx';

const TABS: Array<{ id: Tab; label: string; icon: typeof Type; panel: () => React.ReactNode }> = [
  { id: 'media', label: 'Media', icon: Clapperboard, panel: MediaPanel },
  { id: 'audio', label: 'Audio', icon: AudioLines, panel: AudioPanel },
  { id: 'text', label: 'Titles', icon: Type, panel: TextPanel },
  { id: 'captions', label: 'Captions', icon: Captions, panel: CaptionsPanel },
  { id: 'transitions', label: 'Transitions', icon: Blend, panel: TransitionsPanel },
  { id: 'looks', label: 'Looks', icon: Palette, panel: LooksPanel },
  { id: 'elements', label: 'Elements', icon: Shapes, panel: ElementsPanel },
  { id: 'assist', label: 'Smart tools', icon: WandSparkles, panel: AssistPanel },
];

const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes('Files');

export function App() {
  const { tab, loading, notices, conflict, name } = useEditor((s) => ({ tab: s.tab, loading: s.loading, notices: s.notices, conflict: s.conflict, name: s.project?.name }));
  const [dragging, setDragging] = useState(false);
  const [timelineHeight, setTimelineHeight] = useState(() => Number(localStorage.getItem('kerf.timelineHeight')) || 320);

  useEffect(() => { void start(); }, []);
  useEffect(() => {
    addEventListener('keydown', handleKey);
    // A file dropped beside a drop area must not replace the editor with the file.
    const stop = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    addEventListener('dragover', stop);
    addEventListener('drop', stop);
    return () => { removeEventListener('keydown', handleKey); removeEventListener('dragover', stop); removeEventListener('drop', stop); };
  }, []);
  useEffect(() => { document.title = name ? `${name} — Kerf` : 'Kerf — video editor'; }, [name]);

  const resize = (e: React.PointerEvent) => {
    const from = e.clientY;
    const height = timelineHeight;
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const next = Math.max(190, Math.min(innerHeight - 300, height + (from - ev.clientY)));
      setTimelineHeight(next);
      localStorage.setItem('kerf.timelineHeight', String(next));
    };
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  };

  const Panel = TABS.find((t) => t.id === tab)!.panel as () => React.ReactElement;

  return (
    <div className="app" style={{ gridTemplateRows: `48px minmax(0, 1fr) 5px ${timelineHeight}px` }}
      onDragEnter={(e) => { if (isFileDrag(e)) setDragging(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDragOver={(e) => { if (isFileDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
      onDropCapture={() => setDragging(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        store.set({ tab: 'media' });
        void importFiles(e.dataTransfer.files);
      }}>
      <TopBar />
      <div className="workspace">
        <nav className="rail" aria-label="Tools">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={tab === t.id ? 'active' : ''} aria-pressed={tab === t.id} onClick={() => store.set({ tab: t.id })} data-testid={`tab-${t.id}`}>
              <t.icon size={18} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <aside className="library" aria-label={TABS.find((t) => t.id === tab)!.label}>
          <Panel key={tab} />
        </aside>
        <Viewer />
        <Inspector />
      </div>
      <div className="splitter" onPointerDown={resize} role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" />
      <Timeline />
      <Dialogs />

      {dragging && <div className="drop-overlay"><UploadCloud size={28} /> Drop to import — or drop straight onto the timeline</div>}
      <div className="notices" aria-live="polite">
        {notices.map((n) => (
          <div key={n.id} className={`notice ${n.kind}`} role={n.kind === 'error' ? 'alert' : 'status'}>
            {n.kind === 'error' && <AlertTriangle size={15} />}
            <span>{n.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => store.set((s) => ({ notices: s.notices.filter((x) => x.id !== n.id) }))}><X size={13} /></button>
          </div>
        ))}
      </div>
      {loading && <div className="loading"><Loader2 size={22} className="spin" /> {loading}</div>}
      {conflict && (
        <Modal title="This project was changed somewhere else" onClose={() => resolveConflict(false)}>
          <p>Another window or person saved a different version. Which one should be kept?</p>
          <div className="button-row end">
            <button type="button" onClick={() => resolveConflict(false)}>Use the other version</button>
            <button type="button" className="primary" onClick={() => resolveConflict(true)}>Keep what I see here</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

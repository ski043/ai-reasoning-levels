import { Loader2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getProjectDuration } from '@shared/timelineMath';
import { ExportModal } from './components/ExportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { MediaPanel } from './components/MediaPanel';
import { PreviewMonitor } from './components/PreviewMonitor';
import { ProjectModal } from './components/ProjectModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Timeline } from './components/Timeline';
import { TopBar } from './components/TopBar';
import { useEditorStore } from './store/editorStore';

export function App() {
  const init = useEditorStore((s) => s.init);
  const loading = useEditorStore((s) => s.loading);
  const toasts = useEditorStore((s) => s.toasts);
  const dismissToast = useEditorStore((s) => s.dismissToast);
  const uploadFiles = useEditorStore((s) => s.uploadFiles);

  const [windowFileDrag, setWindowFileDrag] = useState(false);

  // Boot workspace & load media + project from API
  useEffect(() => {
    void init();
  }, [init]);

  // Flush pending saves right before reload/close so work is NEVER lost!
  useEffect(() => {
    const onBeforeUnload = () => {
      const state = useEditorStore.getState();
      if (state.saveState === 'dirty') {
        void state.flushSave(true);
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Global NLE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const meta = e.metaKey || e.ctrlKey;
      const st = useEditorStore.getState();

      // Always allow Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z outside text inputs
      if (meta && e.key.toLowerCase() === 'z' && !isEditable) {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (meta && e.key.toLowerCase() === 'y' && !isEditable) {
        e.preventDefault();
        st.redo();
        return;
      }
      if (meta && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        st.setExportModalOpen(true);
        return;
      }
      if (meta && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void st.flushSave(false);
        st.notify('Project saved', 'success');
        return;
      }

      if (isEditable) return;

      const fps = st.project?.fps ?? 30;
      const frame = 1 / Math.max(1, fps);
      const totalDur = st.project ? getProjectDuration(st.project) : 0;

      if (e.code === 'Space') {
        e.preventDefault();
        st.togglePlay();
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        st.setIsPlaying(false);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        if (!st.isPlaying) {
          st.setPlaybackRate(1);
          st.setIsPlaying(true);
        } else {
          st.setPlaybackRate(st.playbackRate >= 2 ? 1 : st.playbackRate === 1 ? 1.5 : 2);
        }
      } else if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        st.setIsPlaying(false);
        st.setCurrentTime(Math.max(0, st.currentTime - 1));
      } else if (e.key === 'ArrowLeft' || e.key === ',') {
        e.preventDefault();
        st.setIsPlaying(false);
        st.setCurrentTime(Math.max(0, st.currentTime - (e.shiftKey ? 1 : frame)));
      } else if (e.key === 'ArrowRight' || e.key === '.') {
        e.preventDefault();
        st.setIsPlaying(false);
        st.setCurrentTime(st.currentTime + (e.shiftKey ? 1 : frame));
      } else if (e.key === 'Home') {
        e.preventDefault();
        st.setIsPlaying(false);
        st.setCurrentTime(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        st.setIsPlaying(false);
        st.setCurrentTime(totalDur);
      } else if (e.key === 'v' || e.key === 'V') {
        st.setActiveTool('select');
      } else if (e.key === 'b' || e.key === 'B') {
        if (meta) {
          e.preventDefault();
          st.splitAtTime(st.currentTime);
        } else {
          st.setActiveTool('blade');
        }
      } else if (e.key === 'h' || e.key === 'H') {
        st.setActiveTool('hand');
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        st.splitAtTime(st.currentTime);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        st.deleteSelected(e.shiftKey);
      } else if (meta && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        st.duplicateSelected();
      } else if (e.key === 'n' || e.key === 'N') {
        st.toggleSnapping();
      } else if (e.key === 'm' || e.key === 'M') {
        st.addMarker();
      } else if (e.key === '=' || e.key === '+') {
        st.setZoom(st.zoom * 1.25);
      } else if (e.key === '-') {
        st.setZoom(st.zoom / 1.25);
      } else if (e.key === '?') {
        st.setShortcutsModalOpen(!st.shortcutsModalOpen);
      } else if (e.key === 'Escape') {
        st.setExportModalOpen(false);
        st.setShortcutsModalOpen(false);
        st.setProjectModalOpen(false);
        st.setSelection(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Global desktop file drag-and-drop import anywhere in the window
  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        dragCounter++;
        setWindowFileDrag(true);
      }
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setWindowFileDrag(false);
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      dragCounter = 0;
      setWindowFileDrag(false);
      // Let specific timeline/media drops handle themselves if they already consumed it
      if (e.defaultPrevented) return;
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        void uploadFiles(e.dataTransfer.files);
      }
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [uploadFiles]);

  if (loading) {
    return (
      <div className="w-screen h-screen bg-[#0b0d11] flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
        <div className="text-sm font-medium">Loading Cutline studio...</div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen flex flex-col overflow-hidden bg-[#0b0d11]">
      <TopBar />

      {/* Middle Studio Workspace: Media/Tools | Preview Monitor | Inspector */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        <MediaPanel />
        <PreviewMonitor />
        <InspectorPanel />
      </main>

      {/* Bottom Precision Multi-Track Timeline */}
      <Timeline />

      {/* Modals */}
      <ExportModal />
      <ProjectModal />
      <ShortcutsModal />

      {/* Window-wide file drag overlay */}
      {windowFileDrag && (
        <div className="fixed inset-0 z-50 bg-amber-500/10 border-2 border-dashed border-amber-400 pointer-events-none flex items-center justify-center backdrop-blur-[2px]">
          <div className="px-6 py-4 rounded-xl bg-[#12151c]/95 border border-amber-500/50 shadow-2xl flex items-center gap-3">
            <Upload className="w-6 h-6 text-amber-400" />
            <div>
              <div className="text-sm font-semibold text-white">Drop media files to import</div>
              <div className="text-xs text-slate-400">Video, audio, or images</div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`pointer-events-auto px-3.5 py-2 rounded-lg text-xs font-medium shadow-xl border cursor-pointer transition-all ${
              t.kind === 'error'
                ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
                : t.kind === 'success'
                  ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                  : 'bg-[#181c26]/95 border-[#30384c] text-slate-100'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Upload, AlertTriangle } from 'lucide-react';
import { getProjectDuration } from '../shared/time.ts';
import { ExportModal } from './components/ExportModal.tsx';
import { Header } from './components/Header.tsx';
import { Inspector } from './components/Inspector.tsx';
import { MediaBrowser } from './components/MediaBrowser.tsx';
import { PreviewMonitor } from './components/PreviewMonitor.tsx';
import { ShortcutsModal } from './components/ShortcutsModal.tsx';
import { Timeline } from './components/Timeline.tsx';
import { ToastContainer } from './components/ToastContainer.tsx';
import { mediaCache } from './engine/mediaCache.ts';
import { useEditorStore } from './store/editorStore.ts';
import { playbackClock } from './store/playbackClock.ts';

function isTypingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export const App: React.FC = () => {
  const loading = useEditorStore((s) => s.loading);
  const initError = useEditorStore((s) => s.initError);
  const init = useEditorStore((s) => s.init);
  const uploadFiles = useEditorStore((s) => s.uploadFiles);
  const flushSaveNow = useEditorStore((s) => s.flushSaveNow);

  const [leftWidth, setLeftWidth] = useState(300);
  const [rightWidth, setRightWidth] = useState(300);
  const [timelineHeight, setTimelineHeight] = useState(330);
  const [windowFileDrag, setWindowFileDrag] = useState(false);

  const dragDepthRef = useRef(0);

  // Initialize editor & load project from URL ?project={id}
  useEffect(() => {
    void init();
  }, [init]);

  // Flush unsaved edits immediately on page unload / tab hide so reloading never loses work
  useEffect(() => {
    const onBeforeUnload = () => {
      void flushSaveNow(true);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushSaveNow(true);
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [flushSaveNow]);

  // Global NLE Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const state = useEditorStore.getState();
      const mod = e.metaKey || e.ctrlKey;

      // Always allow Cmd+Z / Cmd+Shift+Z / Cmd+Y even when focused on sliders/buttons (not text inputs)
      if (isTypingInField(e.target)) {
        if (e.key === 'Escape') {
          (e.target as HTMLElement).blur();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undo();
        return;
      }
      if ((mod && e.key.toLowerCase() === 'z' && e.shiftKey) || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        state.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void state.flushSaveNow(false);
        return;
      }
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        state.splitAtTime(playbackClock.getTime());
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        state.duplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        if (state.selection) {
          e.preventDefault();
          state.copySelected();
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        if (state.clipboard) {
          e.preventDefault();
          state.pasteAtTime(playbackClock.getTime());
        }
        return;
      }

      if (mod) return;

      switch (e.key) {
        case ' ':
          e.preventDefault();
          mediaCache.unlockAudio();
          playbackClock.togglePlay();
          break;
        case 'k':
        case 'K':
          e.preventDefault();
          playbackClock.pause();
          break;
        case 'l':
        case 'L':
          e.preventDefault();
          mediaCache.unlockAudio();
          playbackClock.shuttleForward();
          break;
        case 'j':
        case 'J':
          e.preventDefault();
          playbackClock.shuttleReverse();
          break;
        case 'ArrowLeft':
        case ',':
          e.preventDefault();
          if (e.shiftKey) playbackClock.seek(Math.max(0, playbackClock.getTime() - 1));
          else playbackClock.stepFrames(-1);
          break;
        case 'ArrowRight':
        case '.':
          e.preventDefault();
          if (e.shiftKey) playbackClock.seek(playbackClock.getTime() + 1);
          else playbackClock.stepFrames(1);
          break;
        case 'Home':
          e.preventDefault();
          playbackClock.pause();
          playbackClock.seek(0);
          break;
        case 'End':
          e.preventDefault();
          playbackClock.pause();
          if (state.project) playbackClock.seek(getProjectDuration(state.project));
          break;
        case 'v':
        case 'V':
          state.setTool('select');
          break;
        case 'b':
        case 'B':
          state.setTool('blade');
          break;
        case 's':
        case 'S':
          e.preventDefault();
          state.splitAtTime(playbackClock.getTime());
          break;
        case 'Delete':
        case 'Backspace':
          if (state.selection) {
            e.preventDefault();
            state.deleteSelected(e.shiftKey);
          }
          break;
        case 'n':
        case 'N':
          state.setSnapping(!state.snapping);
          break;
        case 'm':
        case 'M':
          state.addMarker(playbackClock.getTime());
          break;
        case 't':
        case 'T':
          state.addTitleFromPreset('clean-white');
          break;
        case '=':
        case '+':
          state.setZoomPxPerSec(state.zoomPxPerSec * 1.25);
          break;
        case '-':
        case '_':
          state.setZoomPxPerSec(state.zoomPxPerSec / 1.25);
          break;
        case 'Z':
          if (e.shiftKey && state.project) {
            const dur = Math.max(8, getProjectDuration(state.project) + 2);
            state.setZoomPxPerSec(Math.max(16, (window.innerWidth - 200) / dur));
          }
          break;
        case '?':
          state.setShortcutsModalOpen(!state.shortcutsModalOpen);
          break;
        case 'Escape':
          if (state.exportModalOpen) state.setExportModalOpen(false);
          else if (state.shortcutsModalOpen) state.setShortcutsModalOpen(false);
          else state.setSelection(null);
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Resizable panel dividers
  const startResize = (
    axis: 'left' | 'right' | 'timeline',
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = leftWidth;
    const origRight = rightWidth;
    const origTimeline = timelineHeight;

    const onMove = (ev: MouseEvent) => {
      if (axis === 'left') {
        setLeftWidth(Math.max(220, Math.min(480, origLeft + (ev.clientX - startX))));
      } else if (axis === 'right') {
        setRightWidth(Math.max(240, Math.min(460, origRight - (ev.clientX - startX))));
      } else {
        setTimelineHeight(
          Math.max(190, Math.min(window.innerHeight - 240, origTimeline - (ev.clientY - startY)))
        );
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Global OS file drag-and-drop
  const handleWindowDragEnter = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      dragDepthRef.current++;
      setWindowFileDrag(true);
    }
  };
  const handleWindowDragLeave = () => {
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setWindowFileDrag(false);
  };
  const handleWindowDrop = (e: React.DragEvent) => {
    dragDepthRef.current = 0;
    setWindowFileDrag(false);
    // Let timeline handle its own drops if it stopped propagation; otherwise import to bin
    if (e.defaultPrevented) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      void uploadFiles(e.dataTransfer.files);
    }
  };

  if (loading) {
    return (
      <div className="w-full h-full bg-[#0c0e12] flex flex-col items-center justify-center gap-3 text-slate-300">
        <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
        <div className="text-sm font-medium">Loading Cutline Studio...</div>
      </div>
    );
  }

  if (initError) {
    return (
      <div className="w-full h-full bg-[#0c0e12] flex flex-col items-center justify-center gap-3 text-center p-6">
        <AlertTriangle className="w-8 h-8 text-red-400" />
        <div className="text-base font-semibold text-white">Failed to connect to Cutline Server</div>
        <p className="text-xs text-slate-400 max-w-md">{initError}</p>
        <button
          type="button"
          onClick={() => void init()}
          className="px-4 py-2 rounded-lg bg-amber-500 text-[#0c0e12] text-xs font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div
      className="w-full h-full flex flex-col bg-[#0c0e12] overflow-hidden relative"
      onDragEnter={handleWindowDragEnter}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      <Header />

      {/* Top Studio Row: Left Browser | Center Preview | Right Inspector */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div style={{ width: leftWidth }} className="shrink-0 h-full overflow-hidden">
          <MediaBrowser />
        </div>

        {/* Left resize handle */}
        <div
          onMouseDown={(e) => startResize('left', e)}
          className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-amber-500/50 transition-colors"
        />

        <PreviewMonitor />

        {/* Right resize handle */}
        <div
          onMouseDown={(e) => startResize('right', e)}
          className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-amber-500/50 transition-colors"
        />

        <div style={{ width: rightWidth }} className="shrink-0 h-full overflow-hidden">
          <Inspector />
        </div>
      </div>

      {/* Horizontal Timeline Divider */}
      <div
        onMouseDown={(e) => startResize('timeline', e)}
        className="h-1.5 shrink-0 cursor-row-resize bg-[#161a22] hover:bg-amber-500/60 border-y border-[#232936] transition-colors"
      />

      {/* Bottom Multi-Track Timeline */}
      <div style={{ height: timelineHeight }} className="shrink-0 w-full overflow-hidden">
        <Timeline />
      </div>

      {/* Modals & Toasts */}
      <ExportModal />
      <ShortcutsModal />
      <ToastContainer />

      {/* Global OS File Drop Overlay */}
      {windowFileDrag && (
        <div className="pointer-events-none fixed inset-0 z-50 bg-amber-500/10 border-2 border-dashed border-amber-400 flex items-center justify-center backdrop-blur-[1px]">
          <div className="px-6 py-4 rounded-xl bg-[#12161e]/95 border border-amber-500/60 shadow-2xl flex items-center gap-3">
            <Upload className="w-6 h-6 text-amber-400" />
            <div>
              <div className="text-sm font-semibold text-white">Drop files to import</div>
              <div className="text-xs text-slate-400">
                Drop onto any timeline track or anywhere to add to Media Bin
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

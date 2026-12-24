import React, { useEffect, useRef, useState } from 'react';
import {
  Grid,
  Maximize2,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTimecode, getProjectDuration } from '../../shared/time.ts';
import { type CanvasHitBox, renderProjectFrame } from '../engine/compositor.ts';
import { mediaCache } from '../engine/mediaCache.ts';
import { useEditorStore } from '../store/editorStore.ts';
import { playbackClock } from '../store/playbackClock.ts';

interface DragCanvasState {
  kind: 'title' | 'overlay';
  mode: 'move' | 'resize';
  id: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origSizeOrScale: number;
}

export const PreviewMonitor: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const mediaById = useEditorStore((s) => s.mediaById);
  const selection = useEditorStore((s) => s.selection);
  const showSafeGuides = useEditorStore((s) => s.showSafeGuides);

  const setSelection = useEditorStore((s) => s.setSelection);
  const setShowSafeGuides = useEditorStore((s) => s.setShowSafeGuides);
  const beginGesture = useEditorStore((s) => s.beginGesture);
  const endGesture = useEditorStore((s) => s.endGesture);
  const updateTitle = useEditorStore((s) => s.updateTitle);
  const updateOverlay = useEditorStore((s) => s.updateOverlay);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeDisplayRef = useRef<HTMLSpanElement>(null);
  const vuLeftRef = useRef<HTMLDivElement>(null);
  const vuRightRef = useRef<HTMLDivElement>(null);

  const hitBoxesRef = useRef<CanvasHitBox[]>([]);
  const dragRef = useRef<DragCanvasState | null>(null);

  const [playState, setPlayState] = useState(() => playbackClock.getSnapshot());
  const [snapGuideX, setSnapGuideX] = useState(false);
  const [snapGuideY, setSnapGuideY] = useState(false);
  const [inlineEditTitleId, setInlineEditTitleId] = useState<string | null>(null);
  const [canvasRect, setCanvasRect] = useState({ width: 640, height: 360 });
  const [selectedHitBox, setSelectedHitBox] = useState<CanvasHitBox | null>(null);

  const totalDuration = project ? getProjectDuration(project) : 0;

  // Keep canvas fitted cleanly to stage container with exact project aspect ratio
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !project) return;

    const recalc = () => {
      const rect = stage.getBoundingClientRect();
      const availW = Math.max(120, rect.width - 28);
      const availH = Math.max(90, rect.height - 20);
      const aspect = project.width / Math.max(1, project.height);
      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setCanvasRect({ width: Math.floor(w), height: Math.floor(h) });
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [project?.width, project?.height]);

  // Main render loop + media sync + VU meter update
  useEffect(() => {
    let mounted = true;
    let rafHandle: number | null = null;

    const drawCurrentFrame = () => {
      if (!mounted) return;
      const state = useEditorStore.getState();
      const proj = state.project;
      const canvas = canvasRef.current;
      if (!proj || !canvas) return;

      if (canvas.width !== proj.width || canvas.height !== proj.height) {
        canvas.width = proj.width;
        canvas.height = proj.height;
      }

      const snap = playbackClock.getSnapshot();
      mediaCache.syncTimeline(
        proj,
        state.mediaById,
        snap.currentTime,
        snap.isPlaying,
        snap.shuttleRate,
        snap.monitorVolume,
        snap.monitorMuted
      );

      const ctx = canvas.getContext('2d');
      if (ctx) {
        const boxes = renderProjectFrame(ctx, proj, state.mediaById, snap.currentTime);
        hitBoxesRef.current = boxes;

        const sel = state.selection;
        if (sel && (sel.kind === 'title' || sel.kind === 'overlay')) {
          const found = boxes.find((b) => b.kind === sel.kind && b.id === sel.id) ?? null;
          setSelectedHitBox((prev) => {
            if (!prev && !found) return prev;
            if (
              prev &&
              found &&
              prev.id === found.id &&
              Math.abs(prev.x - found.x) < 0.5 &&
              Math.abs(prev.y - found.y) < 0.5 &&
              Math.abs(prev.width - found.width) < 0.5 &&
              Math.abs(prev.height - found.height) < 0.5
            ) {
              return prev;
            }
            return found;
          });
        } else {
          setSelectedHitBox((prev) => (prev ? null : prev));
        }
      }

      // Direct DOM timecode update (0 React re-renders at 60fps!)
      if (timeDisplayRef.current) {
        timeDisplayRef.current.textContent = formatTimecode(snap.currentTime, proj.fps, true);
      }

      // Live Stereo VU meter
      if (vuLeftRef.current && vuRightRef.current) {
        const levels = snap.isPlaying ? mediaCache.getAudioLevels() : { left: 0, right: 0 };
        vuLeftRef.current.style.height = `${Math.min(100, Math.round(levels.left * 100))}%`;
        vuRightRef.current.style.height = `${Math.min(100, Math.round(levels.right * 100))}%`;
      }
    };

    const scheduleDraw = () => {
      if (rafHandle !== null) return;
      rafHandle = requestAnimationFrame(() => {
        rafHandle = null;
        drawCurrentFrame();
        if (playbackClock.getIsPlaying()) {
          scheduleDraw();
        }
      });
    };

    drawCurrentFrame();

    const unsubTime = playbackClock.subscribeTime(() => scheduleDraw());
    const unsubState = playbackClock.subscribeState((s) => {
      setPlayState(s);
      if (!s.isPlaying) {
        mediaCache.pauseAll();
      } else {
        mediaCache.unlockAudio();
      }
      scheduleDraw();
    });
    const unsubReady = mediaCache.onFrameReady(() => scheduleDraw());

    return () => {
      mounted = false;
      if (rafHandle !== null) cancelAnimationFrame(rafHandle);
      unsubTime();
      unsubState();
      unsubReady();
    };
  }, [project, mediaById, selection]);

  // Direct on-canvas pointer interaction (click, drag move, corner resize, double-click text edit)
  const clientToProjectPx = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !project) return { px: 0, py: 0, scaleX: 1, scaleY: 1 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = project.width / Math.max(1, rect.width);
    const scaleY = project.height / Math.max(1, rect.height);
    return {
      px: (clientX - rect.left) * scaleX,
      py: (clientY - rect.top) * scaleY,
      scaleX,
      scaleY,
    };
  };

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!project) return;
    mediaCache.unlockAudio();
    const { px, py } = clientToProjectPx(e.clientX, e.clientY);

    // Search top-most hitbox first (titles are drawn after overlays)
    const boxes = hitBoxesRef.current;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (px >= b.x - 10 && px <= b.x + b.width + 10 && py >= b.y - 10 && py <= b.y + b.height + 10) {
        setSelection({ kind: b.kind, id: b.id });
        if (b.kind === 'title') {
          const t = project.titles.find((x) => x.id === b.id);
          if (!t) return;
          beginGesture('Move title');
          dragRef.current = {
            kind: 'title',
            mode: 'move',
            id: t.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: t.x,
            origY: t.y,
            origSizeOrScale: t.size,
          };
        } else {
          const ov = (project.overlays ?? []).find((x) => x.id === b.id);
          if (!ov) return;
          beginGesture('Move overlay');
          dragRef.current = {
            kind: 'overlay',
            mode: 'move',
            id: ov.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            origX: ov.transform?.x ?? 0,
            origY: ov.transform?.y ?? 0,
            origSizeOrScale: ov.transform?.scale ?? 1,
          };
        }
        return;
      }
    }
    setInlineEditTitleId(null);
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!project) return;
    const { px, py } = clientToProjectPx(e.clientX, e.clientY);
    const boxes = hitBoxesRef.current;
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (b.kind === 'title' && px >= b.x && px <= b.x + b.width && py >= b.y && py <= b.y + b.height) {
        playbackClock.pause();
        setSelection({ kind: 'title', id: b.id });
        setInlineEditTitleId(b.id);
        return;
      }
    }
  };

  const startCornerResize = (e: React.MouseEvent, box: CanvasHitBox) => {
    e.stopPropagation();
    if (!project) return;
    if (box.kind === 'title') {
      const t = project.titles.find((x) => x.id === box.id);
      if (!t) return;
      beginGesture('Resize title');
      dragRef.current = {
        kind: 'title',
        mode: 'resize',
        id: t.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: t.x,
        origY: t.y,
        origSizeOrScale: t.size,
      };
    } else {
      const ov = (project.overlays ?? []).find((x) => x.id === box.id);
      if (!ov) return;
      beginGesture('Resize overlay');
      dragRef.current = {
        kind: 'overlay',
        mode: 'resize',
        id: ov.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: ov.transform?.x ?? 0,
        origY: ov.transform?.y ?? 0,
        origSizeOrScale: ov.transform?.scale ?? 1,
      };
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      const canvas = canvasRef.current;
      const proj = useEditorStore.getState().project;
      if (!drag || !canvas || !proj) return;

      const rect = canvas.getBoundingClientRect();
      const dxFrac = (e.clientX - drag.startClientX) / Math.max(1, rect.width);
      const dyFrac = (e.clientY - drag.startClientY) / Math.max(1, rect.height);

      if (drag.kind === 'title') {
        if (drag.mode === 'move') {
          let nx = drag.origX + dxFrac;
          let ny = drag.origY + dyFrac;
          const snapX = Math.abs(nx - 0.5) < 0.015;
          const snapY = Math.abs(ny - 0.5) < 0.015;
          if (snapX) nx = 0.5;
          if (snapY) ny = 0.5;
          setSnapGuideX(snapX);
          setSnapGuideY(snapY);
          updateTitle(
            drag.id,
            { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 },
            true
          );
        } else {
          const delta = (dxFrac + dyFrac) * 0.5;
          const nextSize = Math.max(0.02, Math.min(0.45, drag.origSizeOrScale + delta * 0.6));
          updateTitle(drag.id, { size: Math.round(nextSize * 1000) / 1000 }, true);
        }
      } else {
        const currOv = (proj.overlays ?? []).find((o) => o.id === drag.id);
        if (!currOv) return;
        if (drag.mode === 'move') {
          let nx = drag.origX + dxFrac;
          let ny = drag.origY + dyFrac;
          const snapX = Math.abs(nx) < 0.015;
          const snapY = Math.abs(ny) < 0.015;
          if (snapX) nx = 0;
          if (snapY) ny = 0;
          setSnapGuideX(snapX);
          setSnapGuideY(snapY);
          updateOverlay(
            drag.id,
            {
              transform: {
                ...(currOv.transform ?? {}),
                x: Math.round(nx * 1000) / 1000,
                y: Math.round(ny * 1000) / 1000,
              },
            },
            true
          );
        } else {
          const delta = (dxFrac + dyFrac) * 0.8;
          const nextScale = Math.max(0.08, Math.min(3, drag.origSizeOrScale + delta));
          updateOverlay(
            drag.id,
            {
              transform: {
                ...(currOv.transform ?? {}),
                scale: Math.round(nextScale * 1000) / 1000,
              },
            },
            true
          );
        }
      }
    };

    const onUp = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      setSnapGuideX(false);
      setSnapGuideY(false);
      endGesture();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [endGesture, updateOverlay, updateTitle]);

  const inlineTitle =
    inlineEditTitleId && project
      ? project.titles.find((t) => t.id === inlineEditTitleId) ?? null
      : null;

  const toggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  return (
    <section className="flex-1 flex flex-col bg-[#0c0e12] min-w-0 min-h-0 select-none">
      {/* Canvas Stage + Stereo VU Meter */}
      <div
        ref={stageRef}
        className="flex-1 relative flex items-center justify-center overflow-hidden p-2.5 gap-3 min-h-0"
      >
        <div
          className="relative shadow-2xl ring-1 ring-[#262d3b] bg-black overflow-hidden shrink-0"
          style={{ width: canvasRect.width, height: canvasRect.height }}
        >
          <canvas
            ref={canvasRef}
            onMouseDown={handleCanvasMouseDown}
            onDoubleClick={handleCanvasDoubleClick}
            className="w-full h-full block cursor-default"
          />

          {/* Safe Area Broadcast Guides */}
          {showSafeGuides && (
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-[5%] border border-dashed border-white/20" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/30" />
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/10" />
              <div className="absolute top-1/2 left-0 right-0 h-px bg-white/10" />
            </div>
          )}

          {/* Smart Center Snap Guides */}
          {snapGuideX && (
            <div className="pointer-events-none absolute left-1/2 top-0 bottom-0 w-px bg-amber-400 shadow-[0_0_8px_#f59e0b]" />
          )}
          {snapGuideY && (
            <div className="pointer-events-none absolute top-1/2 left-0 right-0 h-px bg-amber-400 shadow-[0_0_8px_#f59e0b]" />
          )}

          {/* Direct Selection Box + Resize Handle for active Title or V2 Overlay */}
          {selectedHitBox && project && !inlineTitle && (
            <div
              className="pointer-events-none absolute border border-amber-400/90 rounded-xs"
              style={{
                left: `${(selectedHitBox.x / project.width) * 100}%`,
                top: `${(selectedHitBox.y / project.height) * 100}%`,
                width: `${(selectedHitBox.width / project.width) * 100}%`,
                height: `${(selectedHitBox.height / project.height) * 100}%`,
              }}
            >
              <div
                onMouseDown={(e) => startCornerResize(e, selectedHitBox)}
                className="pointer-events-auto absolute -right-1.5 -bottom-1.5 w-3 h-3 rounded-full bg-amber-400 border-2 border-[#0c0e12] cursor-nwse-resize shadow"
                title="Drag to resize"
              />
            </div>
          )}

          {/* Inline On-Canvas Text Editor (Double-click a title!) */}
          {inlineTitle && (
            <div
              className="absolute inset-x-4 bottom-4 flex justify-center z-20"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="bg-[#12161e]/95 border border-amber-500/70 rounded-lg p-2 shadow-2xl w-full max-w-md backdrop-blur-md">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-amber-300 font-medium">
                    Editing title text (Shift+Enter for new line, Esc to close)
                  </span>
                  <button
                    type="button"
                    onClick={() => setInlineEditTitleId(null)}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    Done
                  </button>
                </div>
                <textarea
                  autoFocus
                  rows={2}
                  value={inlineTitle.text}
                  onChange={(e) => updateTitle(inlineTitle.id, { text: e.target.value }, false, 'Edit title text')}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
                      e.preventDefault();
                      setInlineEditTitleId(null);
                    }
                  }}
                  className="w-full bg-[#0b0e14] border border-[#2b3446] rounded px-2.5 py-1.5 text-sm text-white outline-none resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Stereo VU Audio Meter */}
        <div
          className="hidden sm:flex flex-col items-center gap-1 self-stretch py-3 shrink-0"
          title="Master Stereo Audio Level (L / R)"
        >
          <div className="flex-1 flex items-end gap-0.5 bg-[#12161e] border border-[#232936] rounded px-1 py-1">
            <div className="w-1.5 h-full bg-[#1c222e] rounded-xs overflow-hidden flex items-end">
              <div
                ref={vuLeftRef}
                className="w-full rounded-xs transition-[height] duration-75"
                style={{
                  height: '0%',
                  background: 'linear-gradient(to top, #10b981 0%, #f59e0b 75%, #ef4444 100%)',
                }}
              />
            </div>
            <div className="w-1.5 h-full bg-[#1c222e] rounded-xs overflow-hidden flex items-end">
              <div
                ref={vuRightRef}
                className="w-full rounded-xs transition-[height] duration-75"
                style={{
                  height: '0%',
                  background: 'linear-gradient(to top, #10b981 0%, #f59e0b 75%, #ef4444 100%)',
                }}
              />
            </div>
          </div>
          <span className="text-[9px] font-mono-code text-slate-500">dB</span>
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="h-11 shrink-0 bg-[#12151c] border-t border-[#232936] px-3 flex items-center justify-between gap-3">
        {/* Left: Precision Timecode */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            ref={timeDisplayRef}
            className="font-mono-code text-xs font-medium text-amber-400 bg-[#0c0e12] px-2 py-1 rounded border border-[#232936]"
          >
            {formatTimecode(playbackClock.getTime(), project?.fps ?? 30, true)}
          </span>
          <span className="text-slate-600 text-xs">/</span>
          <span className="font-mono-code text-xs text-slate-400">
            {formatTimecode(totalDuration, project?.fps ?? 30, true)}
          </span>
          {playState.isPlaying && playState.shuttleRate !== 1 && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono-code text-[11px] font-semibold">
              {playState.shuttleRate}×
            </span>
          )}
        </div>

        {/* Center: Playback Transport Buttons */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              playbackClock.pause();
              playbackClock.seek(0);
            }}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1e2430] transition-colors cursor-pointer"
            title="Jump to start (Home)"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => playbackClock.stepFrames(-1)}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1e2430] transition-colors cursor-pointer"
            title="Step back 1 frame (,)"
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              mediaCache.unlockAudio();
              playbackClock.togglePlay();
            }}
            className="mx-1 w-8 h-8 rounded-full bg-amber-500 hover:bg-amber-400 text-[#0c0e12] flex items-center justify-center shadow transition-colors cursor-pointer"
            title="Play / Pause (Space)"
          >
            {playState.isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => playbackClock.stepFrames(1)}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1e2430] transition-colors cursor-pointer"
            title="Step forward 1 frame (.)"
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              playbackClock.pause();
              playbackClock.seek(totalDuration);
            }}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1e2430] transition-colors cursor-pointer"
            title="Jump to end (End)"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Right: Loop, Safe Guides, Monitor Volume, Fullscreen */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => playbackClock.setLoop(!playState.loop)}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              playState.loop
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2430]'
            }`}
            title="Loop playback"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSafeGuides(!showSafeGuides)}
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              showSafeGuides
                ? 'bg-amber-500/20 text-amber-400'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2430]'
            }`}
            title="Toggle safe area guides"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <div className="hidden md:flex items-center gap-1.5 pl-1.5 border-l border-[#232936]">
            <button
              type="button"
              onClick={() => playbackClock.toggleMonitorMute()}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              title="Mute monitor audio"
            >
              {playState.monitorMuted || playState.monitorVolume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-red-400" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={playState.monitorMuted ? 0 : playState.monitorVolume}
              onChange={(e) => playbackClock.setMonitorVolume(Number(e.target.value))}
              className="studio-slider w-16"
              title="Preview monitor volume"
            />
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1e2430] transition-colors cursor-pointer"
            title="Fullscreen preview"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};

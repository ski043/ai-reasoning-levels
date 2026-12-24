import {
  ChevronFirst,
  ChevronLast,
  Grid,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTimecode, getClipEnd, getProjectDuration } from '@shared/timelineMath';
import { type Canvas2DLike, measureTitleBounds } from '@shared/titleRenderer';
import { PreviewEngine } from '../engine/previewEngine';
import { useEditorStore } from '../store/editorStore';

interface DragInteraction {
  kind: 'title-move' | 'title-resize' | 'overlay-move' | 'overlay-resize';
  id: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origSize: number;
  origW: number;
  origH: number;
}

export function PreviewMonitor() {
  const project = useEditorStore((s) => s.project);
  const media = useEditorStore((s) => s.media);
  const currentTime = useEditorStore((s) => s.currentTime);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const playbackRate = useEditorStore((s) => s.playbackRate);
  const loopPlayback = useEditorStore((s) => s.loopPlayback);
  const masterVolume = useEditorStore((s) => s.masterVolume);
  const masterMuted = useEditorStore((s) => s.masterMuted);
  const trackMutes = useEditorStore((s) => s.trackMutes);
  const trackSolos = useEditorStore((s) => s.trackSolos);
  const selection = useEditorStore((s) => s.selection);
  const showSafeZones = useEditorStore((s) => s.showSafeZones);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const togglePlay = useEditorStore((s) => s.togglePlay);
  const setPlaybackRate = useEditorStore((s) => s.setPlaybackRate);
  const setLoopPlayback = useEditorStore((s) => s.setLoopPlayback);
  const setMasterVolume = useEditorStore((s) => s.setMasterVolume);
  const toggleMasterMute = useEditorStore((s) => s.toggleMasterMute);
  const setSelection = useEditorStore((s) => s.setSelection);
  const toggleSafeZones = useEditorStore((s) => s.toggleSafeZones);
  const beginTransaction = useEditorStore((s) => s.beginTransaction);
  const endTransaction = useEditorStore((s) => s.endTransaction);
  const updateTitle = useEditorStore((s) => s.updateTitle);
  const updateOverlay = useEditorStore((s) => s.updateOverlay);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<PreviewEngine | null>(null);

  const [drag, setDrag] = useState<DragInteraction | null>(null);
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [snapGuideY, setSnapGuideY] = useState<number | null>(null);
  const [inlineEditTitleId, setInlineEditTitleId] = useState<string | null>(null);
  const [vuLevels, setVuLevels] = useState<[number, number]>([0, 0]);
  const [canvasRect, setCanvasRect] = useState<{ w: number; h: number }>({ w: 640, h: 360 });

  // Initialize PreviewEngine once
  useEffect(() => {
    const engine = new PreviewEngine(
      (t) => useEditorStore.getState().setCurrentTime(t),
      (playing) => useEditorStore.getState().setIsPlaying(playing)
    );
    engineRef.current = engine;
    if (canvasRef.current) {
      engine.attachCanvas(canvasRef.current);
    }
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep engine synced with store state
  useEffect(() => {
    engineRef.current?.updateState({
      project,
      media,
      isPlaying,
      currentTime,
      playbackRate,
      loopPlayback,
      masterVolume,
      masterMuted,
      trackMutes,
      trackSolos,
    });
  }, [
    project,
    media,
    isPlaying,
    currentTime,
    playbackRate,
    loopPlayback,
    masterVolume,
    masterMuted,
    trackMutes,
    trackSolos,
  ]);

  // Live VU meter polling while playing
  useEffect(() => {
    if (!isPlaying) {
      setVuLevels([0, 0]);
      return;
    }
    let raf = 0;
    const poll = () => {
      if (engineRef.current) {
        setVuLevels(engineRef.current.getAudioLevels());
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  // Fit canvas cleanly inside monitor stage preserving exact project aspect ratio
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !project) return;
    const computeSize = () => {
      const availW = Math.max(120, stage.clientWidth - 28);
      const availH = Math.max(90, stage.clientHeight - 24);
      const aspect = project.width / Math.max(1, project.height);
      let w = availW;
      let h = w / aspect;
      if (h > availH) {
        h = availH;
        w = h * aspect;
      }
      setCanvasRect({ w: Math.floor(w), h: Math.floor(h) });
    };
    computeSize();
    const ro = new ResizeObserver(computeSize);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [project?.width, project?.height]);

  // Global mouse drag handlers for direct on-canvas title & overlay manipulation
  useEffect(() => {
    if (!drag) return;
    const onMove = (e: MouseEvent) => {
      const dx = (e.clientX - drag.startClientX) / Math.max(1, canvasRect.w);
      const dy = (e.clientY - drag.startClientY) / Math.max(1, canvasRect.h);

      const snapVal = (v: number): { val: number; guide: number | null } => {
        const targets = [0.5, 0.1, 0.9, 0.3333, 0.6667];
        for (const t of targets) {
          if (Math.abs(v - t) < 0.015) return { val: t, guide: t };
        }
        return { val: v, guide: null };
      };

      if (drag.kind === 'title-move') {
        const sx = snapVal(Math.max(0.02, Math.min(0.98, drag.origX + dx)));
        const sy = snapVal(Math.max(0.02, Math.min(0.98, drag.origY + dy)));
        setSnapGuideX(sx.guide);
        setSnapGuideY(sy.guide);
        updateTitle(
          drag.id,
          { x: Math.round(sx.val * 1000) / 1000, y: Math.round(sy.val * 1000) / 1000 },
          false
        );
      } else if (drag.kind === 'title-resize') {
        const delta = Math.max(-0.5, (dx + dy) * 0.5);
        const nextSize = Math.max(0.02, Math.min(0.5, drag.origSize + delta * 0.5));
        updateTitle(drag.id, { size: Math.round(nextSize * 1000) / 1000 }, false);
      } else if (drag.kind === 'overlay-move') {
        const sx = snapVal(Math.max(0.05, Math.min(0.95, drag.origX + dx)));
        const sy = snapVal(Math.max(0.05, Math.min(0.95, drag.origY + dy)));
        setSnapGuideX(sx.guide);
        setSnapGuideY(sy.guide);
        updateOverlay(
          drag.id,
          { x: Math.round(sx.val * 1000) / 1000, y: Math.round(sy.val * 1000) / 1000 },
          false
        );
      } else if (drag.kind === 'overlay-resize') {
        const scaleChange = Math.max(0.2, 1 + (dx + dy) * 1.4);
        updateOverlay(
          drag.id,
          {
            width: Math.max(0.08, Math.min(1, Math.round(drag.origW * scaleChange * 1000) / 1000)),
            height: Math.max(0.08, Math.min(1, Math.round(drag.origH * scaleChange * 1000) / 1000)),
          },
          false
        );
      }
    };

    const onUp = () => {
      setDrag(null);
      setSnapGuideX(null);
      setSnapGuideY(null);
      endTransaction();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [drag, canvasRect, endTransaction, updateTitle, updateOverlay]);

  const totalDuration = project ? getProjectDuration(project) : 0;
  const fps = project?.fps ?? 30;
  const frameStep = 1 / Math.max(1, fps);

  // Active titles and overlays at playhead for direct on-canvas selection & dragging
  const activeTitles = (project?.titles ?? []).filter(
    (t) => currentTime >= t.start - 1e-6 && currentTime <= t.end + 1e-6
  );
  const activeOverlays = (project?.overlays ?? []).filter(
    (o) => currentTime >= o.start - 1e-6 && currentTime < getClipEnd(o) - 1e-6
  );

  const measureTitleOverlayBox = (t: (typeof activeTitles)[number]) => {
    const c = canvasRef.current;
    if (!c) {
      return { leftPct: (t.x - 0.15) * 100, topPct: (t.y - t.size) * 100, wPct: 30, hPct: t.size * 200 };
    }
    const ctx = c.getContext('2d');
    if (!ctx) return { leftPct: 0, topPct: 0, wPct: 20, hPct: 10 };
    const b = measureTitleBounds(ctx as unknown as Canvas2DLike, t, c.width, c.height);
    return {
      leftPct: (b.x / c.width) * 100,
      topPct: (b.y / c.height) * 100,
      wPct: (b.width / c.width) * 100,
      hPct: (b.height / c.height) * 100,
    };
  };

  const inlineTitle = inlineEditTitleId
    ? project?.titles.find((t) => t.id === inlineEditTitleId) ?? null
    : null;

  return (
    <section className="flex-1 min-w-0 bg-[#0b0d11] flex flex-col overflow-hidden">
      {/* Program Monitor Stage */}
      <div
        ref={stageRef}
        className="flex-1 min-h-0 flex items-center justify-center relative overflow-hidden p-3"
        onClick={(e) => {
          if (e.target === stageRef.current) {
            setInlineEditTitleId(null);
          }
        }}
      >
        <div
          className="relative bg-black shadow-[0_12px_48px_rgba(0,0,0,0.75)] ring-1 ring-[#262b38] overflow-hidden"
          style={{ width: canvasRect.w, height: canvasRect.h }}
        >
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
          />

          {/* Safe Zones Overlay */}
          {showSafeZones && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="absolute inset-[5%] border border-dashed border-cyan-400/35" />
              <div className="absolute inset-[10%] border border-dashed border-amber-400/40" />
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/15" />
              <div className="absolute top-1/2 left-0 right-0 h-px bg-white/15" />
            </div>
          )}

          {/* Magnetic Snap Guides */}
          {snapGuideX !== null && (
            <div
              className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-30"
              style={{ left: `${snapGuideX * 100}%` }}
            />
          )}
          {snapGuideY !== null && (
            <div
              className="absolute left-0 right-0 h-px bg-amber-400 pointer-events-none z-30"
              style={{ top: `${snapGuideY * 100}%` }}
            />
          )}

          {/* Direct-manipulation overlay boxes (B-roll / PiP) */}
          {!isPlaying &&
            activeOverlays.map((ov) => {
              const isSelected = selection?.kind === 'overlay' && selection.id === ov.id;
              return (
                <div
                  key={ov.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setSelection({ kind: 'overlay', id: ov.id });
                    beginTransaction();
                    setDrag({
                      kind: 'overlay-move',
                      id: ov.id,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      origX: ov.x,
                      origY: ov.y,
                      origSize: 0,
                      origW: ov.width,
                      origH: ov.height,
                    });
                  }}
                  style={{
                    left: `${(ov.x - ov.width / 2) * 100}%`,
                    top: `${(ov.y - ov.height / 2) * 100}%`,
                    width: `${ov.width * 100}%`,
                    height: `${ov.height * 100}%`,
                  }}
                  className={`absolute cursor-move transition-colors ${
                    isSelected
                      ? 'ring-2 ring-cyan-400 bg-cyan-400/5'
                      : 'hover:ring-1 hover:ring-cyan-400/60'
                  }`}
                >
                  {isSelected && (
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        beginTransaction();
                        setDrag({
                          kind: 'overlay-resize',
                          id: ov.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origX: ov.x,
                          origY: ov.y,
                          origSize: 0,
                          origW: ov.width,
                          origH: ov.height,
                        });
                      }}
                      className="w-3 h-3 rounded-full bg-cyan-400 border-2 border-[#0b0d11] absolute -right-1.5 -bottom-1.5 cursor-nwse-resize"
                    />
                  )}
                </div>
              );
            })}

          {/* Direct-manipulation title boxes (click, drag, resize, double-click inline edit!) */}
          {activeTitles.map((t) => {
            const box = measureTitleOverlayBox(t);
            const isSelected = selection?.kind === 'title' && selection.id === t.id;
            const isInline = inlineEditTitleId === t.id;
            return (
              <div
                key={t.id}
                onMouseDown={(e) => {
                  if (isInline) return;
                  e.stopPropagation();
                  setIsPlaying(false);
                  setSelection({ kind: 'title', id: t.id });
                  beginTransaction();
                  setDrag({
                    kind: 'title-move',
                    id: t.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: t.x,
                    origY: t.y,
                    origSize: t.size,
                    origW: 0,
                    origH: 0,
                  });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setIsPlaying(false);
                  setSelection({ kind: 'title', id: t.id });
                  setInlineEditTitleId(t.id);
                }}
                style={{
                  left: `${box.leftPct}%`,
                  top: `${box.topPct}%`,
                  width: `${Math.max(4, box.wPct)}%`,
                  height: `${Math.max(4, box.hPct)}%`,
                }}
                className={`absolute cursor-move z-20 ${
                  isSelected
                    ? 'ring-2 ring-amber-400 rounded-xs'
                    : 'hover:ring-1 hover:ring-violet-400/70 rounded-xs'
                }`}
                title="Drag to move · Double-click to edit text"
              >
                {isSelected && !isInline && (
                  <div
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      beginTransaction();
                      setDrag({
                        kind: 'title-resize',
                        id: t.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: t.x,
                        origY: t.y,
                        origSize: t.size,
                        origW: 0,
                        origH: 0,
                      });
                    }}
                    className="w-3 h-3 rounded-full bg-amber-400 border-2 border-[#0b0d11] absolute -right-1.5 -bottom-1.5 cursor-nwse-resize"
                    title="Drag to resize text"
                  />
                )}
              </div>
            );
          })}

          {/* Inline on-canvas text editor overlay */}
          {inlineTitle && (
            <div
              className="absolute inset-x-4 bottom-4 z-40 flex justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-[#141720]/95 border border-amber-500/60 rounded-lg p-2 shadow-2xl w-full max-w-md backdrop-blur-sm">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-amber-300 font-medium">Edit title text</span>
                  <button
                    type="button"
                    onClick={() => setInlineEditTitleId(null)}
                    className="text-[11px] text-slate-400 hover:text-white px-1.5 py-0.5 rounded bg-[#222736]"
                  >
                    Done
                  </button>
                </div>
                <textarea
                  autoFocus
                  rows={2}
                  value={inlineTitle.text}
                  onChange={(e) => updateTitle(inlineTitle.id, { text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setInlineEditTitleId(null);
                  }}
                  className="w-full rounded bg-[#0c0e14] border border-[#2a3040] px-2.5 py-1.5 text-sm text-white outline-none focus:border-amber-400 resize-none"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Audio Monitoring Bar */}
      <div className="h-11 shrink-0 bg-[#12151c] border-t border-[#222633] px-3 flex items-center justify-between gap-3">
        {/* Left: Timecode */}
        <div className="flex items-center gap-2 min-w-[175px]">
          <span className="text-sm font-semibold text-amber-400 tabular-nums font-mono-code">
            {formatTimecode(currentTime, fps)}
          </span>
          <span className="text-xs text-slate-600">/</span>
          <span className="text-xs text-slate-400 tabular-nums font-mono-code">
            {formatTimecode(totalDuration, fps)}
          </span>
        </div>

        {/* Center: Playback Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#1e2330] cursor-pointer"
            title="Jump to start (Home)"
          >
            <ChevronFirst className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(Math.max(0, currentTime - frameStep));
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#1e2330] cursor-pointer"
            title="Previous frame (,)"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            className="w-8 h-8 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center shadow cursor-pointer mx-1 transition-transform active:scale-95"
            title="Play / Pause (Space)"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(Math.min(totalDuration || currentTime + frameStep, currentTime + frameStep));
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#1e2330] cursor-pointer"
            title="Next frame (.)"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setCurrentTime(totalDuration);
            }}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#1e2330] cursor-pointer"
            title="Jump to end (End)"
          >
            <ChevronLast className="w-4 h-4" />
          </button>

          <div className="w-px h-4 bg-[#242938] mx-1.5" />

          <button
            type="button"
            onClick={() => setLoopPlayback(!loopPlayback)}
            className={`p-1.5 rounded cursor-pointer ${
              loopPlayback
                ? 'text-amber-400 bg-amber-500/15'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2330]'
            }`}
            title="Loop playback"
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              const rates = [0.5, 1, 1.5, 2];
              const idx = rates.indexOf(playbackRate);
              setPlaybackRate(rates[(idx + 1) % rates.length]);
            }}
            className="px-2 py-1 rounded bg-[#181c26] hover:bg-[#222836] text-[11px] font-medium text-slate-300 tabular-nums cursor-pointer"
            title="Playback speed"
          >
            {playbackRate}x
          </button>
        </div>

        {/* Right: Safe Zones, Stereo VU Meter, Master Volume */}
        <div className="flex items-center gap-2.5 min-w-[175px] justify-end">
          <button
            type="button"
            onClick={toggleSafeZones}
            className={`p-1.5 rounded cursor-pointer ${
              showSafeZones
                ? 'text-amber-400 bg-amber-500/15'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2330]'
            }`}
            title="Toggle title safe & center guides"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          {/* Live Stereo VU Meter */}
          <div className="flex flex-col gap-0.5 w-14" title="Live stereo audio monitor">
            {[vuLevels[0], vuLevels[1]].map((lvl, idx) => (
              <div key={idx} className="h-1.5 bg-[#0c0e14] rounded-xs overflow-hidden">
                <div
                  className="h-full transition-[width] duration-75"
                  style={{
                    width: `${Math.min(100, Math.round(lvl * 100))}%`,
                    background:
                      lvl > 0.85
                        ? '#ef4444'
                        : lvl > 0.65
                          ? '#f59e0b'
                          : '#10b981',
                  }}
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleMasterMute}
            className="text-slate-400 hover:text-white cursor-pointer"
            title="Mute preview monitor"
          >
            {masterMuted || masterVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => setMasterVolume(Number.parseFloat(e.target.value))}
            className="nle-slider w-16"
            title="Monitor volume"
          />
        </div>
      </div>
    </section>
  );
}

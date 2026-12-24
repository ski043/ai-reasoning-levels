import {
  ChevronFirst,
  ChevronLast,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PreviewEngine } from '../engine/previewEngine';
import type { Project, Selection, TitleItem } from '../types';
import { formatTimecode } from '../utils/timeline';

interface PreviewMonitorProps {
  project: Project;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  selection: Selection;
  engine: PreviewEngine;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSelect: (sel: Selection) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>, recordUndo: boolean) => void;
  onBeginDrag: () => void;
  onEndDrag: () => void;
}

export function PreviewMonitor({
  project,
  currentTime,
  duration,
  isPlaying,
  selection,
  engine,
  canvasRef,
  onTogglePlay,
  onSeek,
  onSelect,
  onUpdateTitle,
  onBeginDrag,
  onEndDrag,
}: PreviewMonitorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [inlineEditId, setInlineEditId] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    titleId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origSize: number;
    rectW: number;
    rectH: number;
  } | null>(null);

  // Live audio level meter during playback
  useEffect(() => {
    if (!isPlaying) {
      setAudioLevel(0);
      return;
    }
    let raf = 0;
    const tick = () => {
      setAudioLevel(engine.getAudioLevel());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, engine]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const cx = ((clientX - rect.left) / rect.width) * project.width;
    const cy = ((clientY - rect.top) / rect.height) * project.height;
    return { cx, cy, rect };
  };

  const hitTestTitle = (cx: number, cy: number): { id: string; isResizeHandle: boolean } | null => {
    const boundsMap = engine.getTitleBounds();
    const entries = [...boundsMap.entries()].reverse(); // top-most first
    const hs = Math.max(16, project.width / 70);
    for (const [id, b] of entries) {
      const rx = b.x + b.width;
      const ry = b.y + b.height;
      if (Math.abs(cx - rx) <= hs && Math.abs(cy - ry) <= hs) {
        return { id, isResizeHandle: true };
      }
      if (cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height) {
        return { id, isResizeHandle: false };
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (inlineEditId) setInlineEditId(null);
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (!pt) return;

    const hit = hitTestTitle(pt.cx, pt.cy);
    if (!hit) {
      return;
    }

    const title = project.titles.find((t) => t.id === hit.id);
    if (!title) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect({ kind: 'title', id: title.id });
    onBeginDrag();

    dragRef.current = {
      mode: hit.isResizeHandle ? 'resize' : 'move',
      titleId: title.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: title.x,
      origY: title.y,
      origSize: title.size,
      rectW: pt.rect.width,
      rectH: pt.rect.height,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;

    const dx = (e.clientX - d.startClientX) / d.rectW;
    const dy = (e.clientY - d.startClientY) / d.rectH;

    if (d.mode === 'move') {
      let nx = Math.max(0.02, Math.min(0.98, d.origX + dx));
      let ny = Math.max(0.02, Math.min(0.98, d.origY + dy));
      let snapX = false;
      let snapY = false;
      if (Math.abs(nx - 0.5) < 0.018) {
        nx = 0.5;
        snapX = true;
      }
      if (Math.abs(ny - 0.5) < 0.018) {
        ny = 0.5;
        snapY = true;
      }
      setSnapGuide({ x: snapX, y: snapY });
      onUpdateTitle(
        d.titleId,
        { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 },
        false
      );
    } else {
      const nextSize = Math.max(0.02, Math.min(0.5, d.origSize + dy * 0.6));
      onUpdateTitle(d.titleId, { size: Math.round(nextSize * 1000) / 1000 }, false);
    }
  };

  const handlePointerUp = () => {
    if (dragRef.current) {
      dragRef.current = null;
      setSnapGuide({ x: false, y: false });
      onEndDrag();
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (!pt) return;
    const hit = hitTestTitle(pt.cx, pt.cy);
    if (hit) {
      onSelect({ kind: 'title', id: hit.id });
      setInlineEditId(hit.id);
    }
  };

  const editingTitle = inlineEditId ? project.titles.find((t) => t.id === inlineEditId) ?? null : null;
  const frameStep = 1 / (project.fps || 30);

  return (
    <div className="flex-1 flex flex-col bg-[#0c0d10] min-w-0 min-h-0 overflow-hidden select-none">
      {/* Canvas Stage */}
      <div
        ref={containerRef}
        className="flex-1 flex items-center justify-center p-4 min-h-0 relative overflow-hidden"
      >
        <div
          className="relative max-w-full max-h-full flex items-center justify-center shadow-2xl ring-1 ring-[#262b38] bg-black"
          style={{ aspectRatio: `${project.width} / ${project.height}` }}
        >
          <canvas
            ref={canvasRef}
            width={project.width}
            height={project.height}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onDoubleClick={handleDoubleClick}
            className="max-w-full max-h-full w-full h-full object-contain block cursor-default"
          />

          {/* Magnetic Center Snap Guides */}
          {snapGuide.x && (
            <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px bg-cyan-400/80" />
          )}
          {snapGuide.y && (
            <div className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-cyan-400/80" />
          )}

          {/* Direct Inline Title Text Editor */}
          {editingTitle && (
            <div
              className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${editingTitle.x * 100}%`,
                top: `${editingTitle.y * 100}%`,
              }}
            >
              <textarea
                autoFocus
                rows={Math.max(1, editingTitle.text.split('\n').length)}
                value={editingTitle.text}
                onChange={(e) => onUpdateTitle(editingTitle.id, { text: e.target.value }, true)}
                onBlur={() => setInlineEditId(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setInlineEditId(null);
                  e.stopPropagation();
                }}
                className="bg-[#0e1118]/95 border border-cyan-400 rounded-md px-3 py-1.5 text-white text-sm font-semibold text-center outline-none shadow-2xl min-w-[200px] resize-none"
              />
            </div>
          )}

          {/* Subtle Hint when title is selected */}
          {selection?.kind === 'title' && !inlineEditId && (
            <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded bg-black/70 text-[11px] text-[#cbd2e1]">
              Drag title to move · Drag corner to resize · Double-click to edit text
            </div>
          )}
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="h-11 bg-[#13151a] border-t border-[#232733] px-4 flex items-center justify-between gap-4 shrink-0">
        {/* Timecode */}
        <div className="flex items-center gap-2 font-mono text-xs min-w-[160px]">
          <span className="text-white font-semibold">{formatTimecode(currentTime, project.fps)}</span>
          <span className="text-[#5d6579]">/</span>
          <span className="text-[#8b93a7]">{formatTimecode(duration, project.fps)}</span>
        </div>

        {/* Play/Step Buttons */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => onSeek(0)}
            title="Jump to start (Home)"
            className="p-1.5 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white transition-colors cursor-pointer"
          >
            <ChevronFirst className="w-4 h-4" />
          </button>
          <button
            onClick={() => onSeek(Math.max(0, currentTime - frameStep))}
            title="Previous frame (Left arrow)"
            className="p-1.5 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            className="w-8 h-8 rounded-full bg-white hover:bg-blue-100 text-[#0c0d10] flex items-center justify-center shadow transition-colors mx-1 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={() => onSeek(Math.min(Math.max(duration, currentTime + frameStep), currentTime + frameStep))}
            title="Next frame (Right arrow)"
            className="p-1.5 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onSeek(duration)}
            title="Jump to end (End)"
            className="p-1.5 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white transition-colors cursor-pointer"
          >
            <ChevronLast className="w-4 h-4" />
          </button>
        </div>

        {/* Live Audio Level Meter */}
        <div className="flex items-center gap-2 min-w-[160px] justify-end">
          <Volume2 className="w-3.5 h-3.5 text-[#7c8498]" />
          <div className="w-24 h-2 bg-[#0c0d10] rounded-full overflow-hidden border border-[#232733]">
            <div
              className="h-full transition-all duration-75 rounded-full"
              style={{
                width: `${Math.round(audioLevel * 100)}%`,
                background:
                  audioLevel > 0.85
                    ? '#ef4444'
                    : audioLevel > 0.6
                    ? '#f59e0b'
                    : '#10b981',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

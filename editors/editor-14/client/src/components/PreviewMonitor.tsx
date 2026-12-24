import React, { useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ClipItem, MediaItem, Project, TitleItem } from '../../../shared/types.js';
import {
  computeTitleOpacity,
  drawTitleOnContext,
  getTitleBoundingBox,
  type MinimalCanvasContext2D,
} from '../../../shared/titleRenderer.js';
import { formatTimecode } from '../utils/time.js';

export type Selection =
  | { type: 'clip'; id: string }
  | { type: 'audio'; id: string }
  | { type: 'title'; id: string }
  | null;

interface PreviewMonitorProps {
  project: Project;
  mediaMap: Map<string, MediaItem>;
  playhead: number;
  totalDuration: number;
  isPlaying: boolean;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>, recordHistory?: boolean) => void;
}

function computeClipFadeAlpha(clip: ClipItem, localTime: number): number {
  const dur = clip.out - clip.in;
  if (dur <= 0) return 0;
  let alpha = 1;
  if (clip.fadeIn > 0 && localTime < clip.fadeIn) {
    alpha = Math.min(alpha, localTime / clip.fadeIn);
  }
  if (clip.fadeOut > 0 && dur - localTime < clip.fadeOut) {
    alpha = Math.min(alpha, (dur - localTime) / clip.fadeOut);
  }
  return Math.max(0, Math.min(1, alpha));
}

function computeAudioFadeGain(
  volume: number,
  fadeIn: number,
  fadeOut: number,
  localTime: number,
  dur: number
): number {
  let g = volume;
  if (fadeIn > 0 && localTime < fadeIn) {
    g *= Math.max(0, localTime / fadeIn);
  }
  if (fadeOut > 0 && dur - localTime < fadeOut) {
    g *= Math.max(0, (dur - localTime) / fadeOut);
  }
  return Math.max(0, Math.min(2, g));
}

export function PreviewMonitor({
  project,
  mediaMap,
  playhead,
  totalDuration,
  isPlaying,
  selection,
  onSelect,
  onTogglePlay,
  onSeek,
  onUpdateTitle,
}: PreviewMonitorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [masterMuted, setMasterMuted] = useState(false);
  const [masterVolume, setMasterVolume] = useState(1);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });

  // Media element caches
  const videoPoolRef = useRef<Map<string, { el: HTMLVideoElement; gain: GainNode | null }>>(new Map());
  const audioPoolRef = useRef<Map<string, { el: HTMLAudioElement; gain: GainNode | null }>>(new Map());
  const imagePoolRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Drag state for direct-on-canvas title positioning
  const dragRef = useRef<{
    titleId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const ensureAudioCtx = () => {
    if (!audioCtxRef.current) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtxRef.current = new Ctx();
      }
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  };

  const getVideoEntry = (clipId: string, mediaId: string) => {
    const key = `${clipId}:${mediaId}`;
    let entry = videoPoolRef.current.get(key);
    if (!entry) {
      const el = document.createElement('video');
      el.src = `/api/media/${mediaId}/file`;
      el.preload = 'auto';
      el.playsInline = true;
      el.crossOrigin = 'anonymous';
      let gain: GainNode | null = null;
      const ctx = audioCtxRef.current;
      if (ctx) {
        try {
          const src = ctx.createMediaElementSource(el);
          gain = ctx.createGain();
          src.connect(gain);
          gain.connect(ctx.destination);
        } catch {
          // ignore
        }
      }
      entry = { el, gain };
      videoPoolRef.current.set(key, entry);
    }
    return entry;
  };

  const getAudioEntry = (audioId: string, mediaId: string) => {
    const key = `${audioId}:${mediaId}`;
    let entry = audioPoolRef.current.get(key);
    if (!entry) {
      const el = document.createElement('audio');
      el.src = `/api/media/${mediaId}/file`;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      let gain: GainNode | null = null;
      const ctx = audioCtxRef.current;
      if (ctx) {
        try {
          const src = ctx.createMediaElementSource(el);
          gain = ctx.createGain();
          src.connect(gain);
          gain.connect(ctx.destination);
        } catch {
          // ignore
        }
      }
      entry = { el, gain };
      audioPoolRef.current.set(key, entry);
    }
    return entry;
  };

  const getImageEl = (mediaId: string) => {
    let img = imagePoolRef.current.get(mediaId);
    if (!img) {
      img = new Image();
      img.src = `/api/media/${mediaId}/file`;
      imagePoolRef.current.set(mediaId, img);
    }
    return img;
  };

  // Cleanup all media elements on unmount
  useEffect(() => {
    return () => {
      for (const { el } of videoPoolRef.current.values()) {
        el.pause();
        el.src = '';
      }
      for (const { el } of audioPoolRef.current.values()) {
        el.pause();
        el.src = '';
      }
      videoPoolRef.current.clear();
      audioPoolRef.current.clear();
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // Sync playback & render frame
  useEffect(() => {
    if (isPlaying) {
      ensureAudioCtx();
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = project.width;
    const H = project.height;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const effectiveMaster = masterMuted ? 0 : masterVolume;

    // 1. Find active clip
    const activeClip = project.clips.find(
      (c) => playhead >= c.start && playhead < c.start + (c.out - c.in)
    );

    // Pause inactive video elements
    const activeVideoKey = activeClip ? `${activeClip.id}:${activeClip.mediaId}` : null;
    for (const [k, { el }] of videoPoolRef.current.entries()) {
      if (k !== activeVideoKey && !el.paused) {
        el.pause();
      }
    }

    // Clear black background
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);

    // Draw active clip
    if (activeClip) {
      const media = mediaMap.get(activeClip.mediaId);
      const localTime = playhead - activeClip.start;
      const clipDur = activeClip.out - activeClip.in;
      const fadeAlpha = computeClipFadeAlpha(activeClip, localTime);

      const brightness = 1 + (activeClip.brightness ?? 0);
      const contrast = activeClip.contrast ?? 1;
      const saturation = activeClip.saturation ?? 1;
      const filterStr =
        brightness !== 1 || contrast !== 1 || saturation !== 1
          ? `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`
          : 'none';

      if (media?.type === 'image') {
        const img = getImageEl(media.id);
        if (img.complete && img.naturalWidth > 0) {
          const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight);
          const dw = img.naturalWidth * scale;
          const dh = img.naturalHeight * scale;
          ctx.save();
          ctx.filter = filterStr;
          ctx.globalAlpha = fadeAlpha;
          ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
          ctx.restore();
        }
      } else if (media?.type === 'video') {
        const entry = getVideoEntry(activeClip.id, media.id);
        const targetTime = activeClip.in + localTime;

        const gainVal = media.hasAudio
          ? computeAudioFadeGain(activeClip.volume, activeClip.fadeIn, activeClip.fadeOut, localTime, clipDur) *
            effectiveMaster
          : 0;

        if (entry.gain) {
          entry.gain.gain.value = gainVal;
          entry.el.volume = 1;
        } else {
          entry.el.volume = Math.min(1, gainVal);
        }
        entry.el.muted = gainVal === 0;

        if (isPlaying) {
          if (Math.abs(entry.el.currentTime - targetTime) > 0.25) {
            entry.el.currentTime = targetTime;
          }
          if (entry.el.paused && entry.el.readyState >= 2) {
            entry.el.play().catch(() => {});
          }
        } else {
          if (!entry.el.paused) entry.el.pause();
          if (Math.abs(entry.el.currentTime - targetTime) > 0.03) {
            entry.el.currentTime = targetTime;
          }
        }

        if (entry.el.readyState >= 2 && entry.el.videoWidth > 0) {
          const scale = Math.min(W / entry.el.videoWidth, H / entry.el.videoHeight);
          const dw = entry.el.videoWidth * scale;
          const dh = entry.el.videoHeight * scale;
          ctx.save();
          ctx.filter = filterStr;
          ctx.globalAlpha = fadeAlpha;
          ctx.drawImage(entry.el, (W - dw) / 2, (H - dh) / 2, dw, dh);
          ctx.restore();
        }
      }
    }

    // 2. Sync audio track items
    const activeAudioKeys = new Set<string>();
    for (const aItem of project.audio) {
      const dur = aItem.out - aItem.in;
      if (playhead >= aItem.start && playhead < aItem.start + dur) {
        const key = `${aItem.id}:${aItem.mediaId}`;
        activeAudioKeys.add(key);
        const entry = getAudioEntry(aItem.id, aItem.mediaId);
        const localTime = playhead - aItem.start;
        const targetTime = aItem.in + localTime;
        const gainVal =
          computeAudioFadeGain(aItem.volume, aItem.fadeIn, aItem.fadeOut, localTime, dur) * effectiveMaster;

        if (entry.gain) {
          entry.gain.gain.value = gainVal;
          entry.el.volume = 1;
        } else {
          entry.el.volume = Math.min(1, gainVal);
        }
        entry.el.muted = gainVal === 0;

        if (isPlaying) {
          if (Math.abs(entry.el.currentTime - targetTime) > 0.25) {
            entry.el.currentTime = targetTime;
          }
          if (entry.el.paused && entry.el.readyState >= 2) {
            entry.el.play().catch(() => {});
          }
        } else {
          if (!entry.el.paused) entry.el.pause();
        }
      }
    }
    for (const [k, { el }] of audioPoolRef.current.entries()) {
      if (!activeAudioKeys.has(k) && !el.paused) {
        el.pause();
      }
    }

    // 3. Draw active titles
    for (const title of project.titles) {
      const alpha = computeTitleOpacity(title, playhead);
      if (alpha > 0) {
        drawTitleOnContext(ctx as unknown as MinimalCanvasContext2D, title, W, H, alpha);

        // Selection box
        if (selection?.type === 'title' && selection.id === title.id) {
          const box = getTitleBoundingBox(ctx as unknown as MinimalCanvasContext2D, title, W, H);
          ctx.save();
          ctx.strokeStyle = '#22d3ee';
          ctx.lineWidth = Math.max(2, W / 640);
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(box.x, box.y, box.width, box.height);
          ctx.restore();
        }
      }
    }

    // Snap guides while dragging a title
    if (snapGuide.x) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
      ctx.lineWidth = Math.max(1, W / 960);
      ctx.beginPath();
      ctx.moveTo(W / 2, 0);
      ctx.lineTo(W / 2, H);
      ctx.stroke();
      ctx.restore();
    }
    if (snapGuide.y) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
      ctx.lineWidth = Math.max(1, W / 960);
      ctx.beginPath();
      ctx.moveTo(0, H / 2);
      ctx.lineTo(W, H / 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [project, mediaMap, playhead, isPlaying, selection, masterMuted, masterVolume, snapGuide]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * project.width;
    const py = ((e.clientY - rect.top) / rect.height) * project.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Hit test visible titles (topmost first)
    const visibleTitles = project.titles.filter((t) => playhead >= t.start && playhead <= t.end);
    for (let i = visibleTitles.length - 1; i >= 0; i--) {
      const t = visibleTitles[i];
      const box = getTitleBoundingBox(
        ctx as unknown as MinimalCanvasContext2D,
        t,
        project.width,
        project.height
      );
      if (px >= box.x && px <= box.x + box.width && py >= box.y && py <= box.y + box.height) {
        onSelect({ type: 'title', id: t.id });
        dragRef.current = {
          titleId: t.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          origX: t.x,
          origY: t.y,
          moved: false,
        };
        canvas.setPointerCapture(e.pointerId);
        return;
      }
    }
    setEditingTitleId(null);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dx = (e.clientX - drag.startClientX) / rect.width;
    const dy = (e.clientY - drag.startClientY) / rect.height;
    if (Math.abs(dx) > 0.002 || Math.abs(dy) > 0.002) {
      drag.moved = true;
    }
    let nx = Math.max(0.02, Math.min(0.98, drag.origX + dx));
    let ny = Math.max(0.02, Math.min(0.98, drag.origY + dy));

    const snapX = Math.abs(nx - 0.5) < 0.015;
    const snapY = Math.abs(ny - 0.5) < 0.015;
    if (snapX) nx = 0.5;
    if (snapY) ny = 0.5;
    setSnapGuide({ x: snapX, y: snapY });

    onUpdateTitle(drag.titleId, { x: Math.round(nx * 1000) / 1000, y: Math.round(ny * 1000) / 1000 }, false);
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.moved) {
      // Commit final position to undo stack
      const t = project.titles.find((item) => item.id === drag.titleId);
      if (t) {
        onUpdateTitle(drag.titleId, { x: t.x, y: t.y }, true);
      }
    }
    dragRef.current = null;
    setSnapGuide({ x: false, y: false });
    canvasRef.current?.releasePointerCapture(e.pointerId);
  };

  const handleCanvasDoubleClick = () => {
    if (selection?.type === 'title') {
      setEditingTitleId(selection.id);
    }
  };

  const editingTitle = editingTitleId ? project.titles.find((t) => t.id === editingTitleId) : null;
  const frameStep = 1 / project.fps;

  return (
    <div className="flex flex-col h-full bg-[#0b0d11] select-none">
      {/* Canvas viewport */}
      <div className="relative flex-1 flex items-center justify-center p-4 overflow-hidden min-h-0">
        <div
          className="relative max-w-full max-h-full shadow-2xl ring-1 ring-[#262c38] bg-black"
          style={{ aspectRatio: `${project.width} / ${project.height}` }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onDoubleClick={handleCanvasDoubleClick}
            className="w-full h-full block cursor-default"
          />

          {/* Inline title editor overlay */}
          {editingTitle && (
            <div
              className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${editingTitle.x * 100}%`, top: `${editingTitle.y * 100}%` }}
            >
              <textarea
                autoFocus
                value={editingTitle.text}
                onChange={(e) => onUpdateTitle(editingTitle.id, { text: e.target.value }, true)}
                onBlur={() => setEditingTitleId(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setEditingTitleId(null);
                  e.stopPropagation();
                }}
                rows={2}
                className="min-w-[200px] px-3 py-1.5 rounded-md bg-black/85 border border-cyan-400 text-white text-center text-sm focus:outline-none resize-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Transport bar */}
      <div className="flex items-center justify-between px-4 py-2 bg-[#12151b] border-t border-[#222731]">
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
          <span className="text-cyan-400 font-medium">{formatTimecode(playhead)}</span>
          <span className="text-zinc-600">/</span>
          <span className="text-zinc-400">{formatTimecode(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => onSeek(0)}
            title="Jump to start (Home)"
            className="p-1.5 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={() => onSeek(Math.max(0, playhead - frameStep))}
            title="Previous frame (,)"
            className="p-1.5 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            onClick={onTogglePlay}
            title="Play / Pause (Space)"
            className="p-2 mx-1 rounded-full bg-cyan-500 hover:bg-cyan-400 text-zinc-950 transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={() => onSeek(Math.min(totalDuration, playhead + frameStep))}
            title="Next frame (.)"
            className="p-1.5 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={() => onSeek(totalDuration)}
            title="Jump to end (End)"
            className="p-1.5 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setMasterMuted((m) => !m)}
            className="p-1 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title={masterMuted ? 'Unmute preview' : 'Mute preview'}
          >
            {masterMuted || masterVolume === 0 ? (
              <VolumeX className="w-4 h-4 text-zinc-500" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={masterMuted ? 0 : masterVolume}
            onChange={(e) => {
              setMasterMuted(false);
              setMasterVolume(Number(e.target.value));
            }}
            className="w-20 h-1"
          />
        </div>
      </div>
    </div>
  );
}

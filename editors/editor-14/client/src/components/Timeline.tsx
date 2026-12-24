import React, { useEffect, useRef, useState } from 'react';
import {
  Magnet,
  Maximize2,
  Scissors,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { AudioItem, ClipItem, MediaItem, Project, TitleItem } from '../../../shared/types.js';
import type { Selection } from './PreviewMonitor.js';
import { fetchWaveform } from '../api.js';
import { resolveNonOverlappingStart, roundTime } from '../utils/time.js';

interface TimelineProps {
  project: Project;
  mediaMap: Map<string, MediaItem>;
  playhead: number;
  totalDuration: number;
  selection: Selection;
  snapping: boolean;
  pxPerSec: number;
  onPxPerSecChange: (v: number) => void;
  onToggleSnapping: () => void;
  onSelect: (sel: Selection) => void;
  onSeek: (time: number) => void;
  onUpdateClip: (id: string, patch: Partial<ClipItem>, recordHistory?: boolean) => void;
  onUpdateAudio: (id: string, patch: Partial<AudioItem>, recordHistory?: boolean) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>, recordHistory?: boolean) => void;
  onDropMediaAt: (media: MediaItem, time: number, trackHint?: 'video' | 'audio') => void;
  onSplitSelected: () => void;
  onDeleteSelected: () => void;
  onAddTitle: () => void;
  onZoomFit: () => void;
}

const TRACK_HEADER_W = 84;

function WaveformBars({
  peaks,
  inTime,
  outTime,
  mediaDuration,
}: {
  peaks: number[];
  inTime: number;
  outTime: number;
  mediaDuration: number;
}) {
  if (!peaks.length || mediaDuration <= 0) return null;
  const startIdx = Math.max(0, Math.floor((inTime / mediaDuration) * peaks.length));
  const endIdx = Math.min(peaks.length, Math.max(startIdx + 1, Math.ceil((outTime / mediaDuration) * peaks.length)));
  const slice = peaks.slice(startIdx, endIdx);

  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none opacity-65"
      viewBox={`0 0 ${slice.length} 100`}
      preserveAspectRatio="none"
    >
      {slice.map((p, idx) => {
        const h = Math.max(6, p * 92);
        const y = (100 - h) / 2;
        return (
          <rect
            key={idx}
            x={idx}
            y={y}
            width={0.75}
            height={h}
            fill="#34d399"
          />
        );
      })}
    </svg>
  );
}

export function Timeline({
  project,
  mediaMap,
  playhead,
  totalDuration,
  selection,
  snapping,
  pxPerSec,
  onPxPerSecChange,
  onToggleSnapping,
  onSelect,
  onSeek,
  onUpdateClip,
  onUpdateAudio,
  onUpdateTitle,
  onDropMediaAt,
  onSplitSelected,
  onDeleteSelected,
  onAddTitle,
  onZoomFit,
}: TimelineProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});

  // Load waveforms for audio & video-with-audio media
  useEffect(() => {
    const needed = new Set<string>();
    for (const a of project.audio) needed.add(a.mediaId);
    for (const c of project.clips) {
      const m = mediaMap.get(c.mediaId);
      if (m?.hasAudio) needed.add(c.mediaId);
    }
    for (const id of needed) {
      if (waveforms[id]) continue;
      fetchWaveform(id)
        .then((peaks) => {
          setWaveforms((prev) => (prev[id] ? prev : { ...prev, [id]: peaks }));
        })
        .catch(() => {});
    }
  }, [project.audio, project.clips, mediaMap, waveforms]);

  const timelineSeconds = Math.max(30, totalDuration + 15);
  const contentWidth = Math.ceil(timelineSeconds * pxPerSec);

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - TRACK_HEADER_W;
    return Math.max(0, x / pxPerSec);
  };

  // Snap helper
  const snapTime = (raw: number, ignoreId?: string): number => {
    if (!snapping) return roundTime(Math.max(0, raw));
    const threshold = 8 / pxPerSec;
    const points: number[] = [0, playhead];
    for (const c of project.clips) {
      if (c.id === ignoreId) continue;
      points.push(c.start, c.start + (c.out - c.in));
    }
    for (const a of project.audio) {
      if (a.id === ignoreId) continue;
      points.push(a.start, a.start + (a.out - a.in));
    }
    for (const t of project.titles) {
      if (t.id === ignoreId) continue;
      points.push(t.start, t.end);
    }
    for (const p of points) {
      if (Math.abs(raw - p) <= threshold) return roundTime(p);
    }
    return roundTime(Math.max(0, raw));
  };

  // Ruler scrubbing
  const startRulerScrub = (e: React.PointerEvent) => {
    e.preventDefault();
    onSeek(roundTime(clientXToTime(e.clientX)));
    const onMove = (ev: PointerEvent) => {
      onSeek(roundTime(clientXToTime(ev.clientX)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Clip drag / trim
  const startClipDrag = (
    e: React.PointerEvent,
    clip: ClipItem,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect({ type: 'clip', id: clip.id });

    const startX = e.clientX;
    const origStart = clip.start;
    const origIn = clip.in;
    const origOut = clip.out;
    const media = mediaMap.get(clip.mediaId);
    const maxDur = media?.type === 'video' && media.duration ? media.duration : 3600;
    const otherClips = project.clips.filter((c) => c.id !== clip.id);

    let lastPatch: Partial<ClipItem> | null = null;

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const snapped = snapTime(origStart + dt, clip.id);
        const resolved = resolveNonOverlappingStart(snapped, origOut - origIn, otherClips);
        lastPatch = { start: resolved };
        onUpdateClip(clip.id, lastPatch, false);
      } else if (mode === 'trim-left') {
        if (media?.type === 'image') {
          const newStart = Math.max(0, Math.min(origStart + (origOut - origIn) - 0.1, snapTime(origStart + dt, clip.id)));
          const newOut = roundTime(origOut - (newStart - origStart));
          lastPatch = { start: roundTime(newStart), in: 0, out: Math.max(0.1, newOut) };
          onUpdateClip(clip.id, lastPatch, false);
        } else {
          const maxShift = origOut - origIn - 0.1;
          const minShift = Math.max(-origIn, -origStart);
          const shift = Math.max(minShift, Math.min(maxShift, dt));
          const newStart = roundTime(origStart + shift);
          const newIn = roundTime(origIn + shift);
          lastPatch = { start: newStart, in: newIn };
          onUpdateClip(clip.id, lastPatch, false);
        }
      } else if (mode === 'trim-right') {
        const desiredOut = Math.max(origIn + 0.1, Math.min(maxDur, origOut + dt));
        // Prevent overlapping next clip
        const nextClip = otherClips
          .filter((c) => c.start >= origStart)
          .sort((a, b) => a.start - b.start)[0];
        const maxAllowedOut = nextClip ? origIn + (nextClip.start - origStart) : maxDur;
        const clampedOut = roundTime(Math.max(origIn + 0.1, Math.min(desiredOut, maxAllowedOut)));
        lastPatch = { out: clampedOut };
        onUpdateClip(clip.id, lastPatch, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (lastPatch) {
        onUpdateClip(clip.id, lastPatch, true);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Audio drag / trim
  const startAudioDrag = (
    e: React.PointerEvent,
    item: AudioItem,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect({ type: 'audio', id: item.id });

    const startX = e.clientX;
    const origStart = item.start;
    const origIn = item.in;
    const origOut = item.out;
    const media = mediaMap.get(item.mediaId);
    const maxDur = media?.duration ?? 3600;

    let lastPatch: Partial<AudioItem> | null = null;

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const snapped = snapTime(origStart + dt, item.id);
        lastPatch = { start: snapped };
        onUpdateAudio(item.id, lastPatch, false);
      } else if (mode === 'trim-left') {
        const maxShift = origOut - origIn - 0.1;
        const minShift = Math.max(-origIn, -origStart);
        const shift = Math.max(minShift, Math.min(maxShift, dt));
        lastPatch = { start: roundTime(origStart + shift), in: roundTime(origIn + shift) };
        onUpdateAudio(item.id, lastPatch, false);
      } else if (mode === 'trim-right') {
        const clampedOut = roundTime(Math.max(origIn + 0.1, Math.min(maxDur, origOut + dt)));
        lastPatch = { out: clampedOut };
        onUpdateAudio(item.id, lastPatch, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (lastPatch) onUpdateAudio(item.id, lastPatch, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Title drag / trim
  const startTitleDrag = (
    e: React.PointerEvent,
    title: TitleItem,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect({ type: 'title', id: title.id });

    const startX = e.clientX;
    const origStart = title.start;
    const origEnd = title.end;
    const dur = origEnd - origStart;

    let lastPatch: Partial<TitleItem> | null = null;

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const snapped = snapTime(origStart + dt, title.id);
        lastPatch = { start: snapped, end: roundTime(snapped + dur) };
        onUpdateTitle(title.id, lastPatch, false);
      } else if (mode === 'trim-left') {
        const newStart = roundTime(Math.max(0, Math.min(origEnd - 0.1, snapTime(origStart + dt, title.id))));
        lastPatch = { start: newStart };
        onUpdateTitle(title.id, lastPatch, false);
      } else if (mode === 'trim-right') {
        const newEnd = roundTime(Math.max(origStart + 0.1, snapTime(origEnd + dt, title.id)));
        lastPatch = { end: newEnd };
        onUpdateTitle(title.id, lastPatch, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (lastPatch) onUpdateTitle(title.id, lastPatch, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Ruler ticks
  const tickStep = pxPerSec >= 120 ? 1 : pxPerSec >= 50 ? 2 : pxPerSec >= 20 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = 0; t <= timelineSeconds; t += tickStep) {
    ticks.push(t);
  }

  // Assign audio items to visual lanes (A1 / A2)
  const audioLane0: AudioItem[] = [];
  const audioLane1: AudioItem[] = [];
  for (const a of project.audio) {
    if (a.lane === 1) {
      audioLane1.push(a);
    } else {
      const overlapsLane0 = audioLane0.some((other) => {
        const oEnd = other.start + (other.out - other.in);
        const aEnd = a.start + (a.out - a.in);
        return a.start < oEnd - 0.01 && aEnd > other.start + 0.01;
      });
      if (overlapsLane0) audioLane1.push(a);
      else audioLane0.push(a);
    }
  }

  const handleTrackDrop = (e: React.DragEvent, trackHint: 'video' | 'audio') => {
    const raw = e.dataTransfer.getData('application/x-cutline-media');
    if (!raw) return;
    e.preventDefault();
    try {
      const media = JSON.parse(raw) as MediaItem;
      const dropTime = snapTime(clientXToTime(e.clientX));
      onDropMediaAt(media, dropTime, trackHint);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#101319] border-t border-[#222731] select-none">
      {/* Timeline toolbar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#141820] border-b border-[#222731]">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onSplitSelected}
            disabled={!selection || selection.type === 'title'}
            title="Split at playhead (S)"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[#1d222d] hover:bg-[#272e3d] disabled:opacity-40 text-zinc-200 cursor-pointer disabled:cursor-not-allowed"
          >
            <Scissors className="w-3.5 h-3.5 text-cyan-400" />
            Split
          </button>
          <button
            onClick={onAddTitle}
            title="Add title at playhead (T)"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[#1d222d] hover:bg-[#272e3d] text-zinc-200 cursor-pointer"
          >
            <Type className="w-3.5 h-3.5 text-amber-400" />
            Title
          </button>
          <button
            onClick={onDeleteSelected}
            disabled={!selection}
            title="Delete selected (Backspace)"
            className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium bg-[#1d222d] hover:bg-red-950/60 disabled:opacity-40 text-zinc-300 hover:text-red-300 cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
          <div className="w-px h-4 bg-[#272d3b] mx-1" />
          <button
            onClick={onToggleSnapping}
            title="Toggle magnetic snapping (N)"
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer ${
              snapping
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1d222d]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            Snap
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onPxPerSecChange(Math.max(12, pxPerSec * 0.75))}
            className="p-1 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={12}
            max={240}
            value={pxPerSec}
            onChange={(e) => onPxPerSecChange(Number(e.target.value))}
            className="w-24 h-1"
          />
          <button
            onClick={() => onPxPerSecChange(Math.min(240, pxPerSec * 1.33))}
            className="p-1 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-200 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onZoomFit}
            title="Zoom to fit (Shift+Z)"
            className="p-1 rounded hover:bg-[#222731] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable timeline area */}
      <div
        ref={scrollRef}
        className="relative flex-1 overflow-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
      >
        <div className="relative" style={{ width: TRACK_HEADER_W + contentWidth, minHeight: '100%' }}>
          {/* Time Ruler */}
          <div className="sticky top-0 z-20 flex h-7 bg-[#141820] border-b border-[#222731]">
            <div
              className="sticky left-0 z-30 flex items-center px-2.5 text-[11px] text-zinc-500 bg-[#141820] border-r border-[#222731] shrink-0"
              style={{ width: TRACK_HEADER_W }}
            >
              Time
            </div>
            <div
              className="relative flex-1 cursor-ew-resize"
              onPointerDown={startRulerScrub}
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-[#2a3140] pl-1 text-[10px] text-zinc-500 font-mono tabular-nums pointer-events-none"
                  style={{ left: t * pxPerSec }}
                >
                  {t}s
                </div>
              ))}
            </div>
          </div>

          {/* Track T1: Titles */}
          <div className="flex h-10 border-b border-[#1d222c]">
            <div
              className="sticky left-0 z-10 flex items-center px-2.5 text-[11px] font-medium text-amber-400/90 bg-[#13171f] border-r border-[#222731] shrink-0"
              style={{ width: TRACK_HEADER_W }}
            >
              T1 Titles
            </div>
            <div
              className="relative flex-1 bg-[#101319]"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  onSelect(null);
                  onSeek(roundTime(clientXToTime(e.clientX)));
                }
              }}
            >
              {project.titles.map((title) => {
                const left = title.start * pxPerSec;
                const width = Math.max(16, (title.end - title.start) * pxPerSec);
                const isSel = selection?.type === 'title' && selection.id === title.id;
                return (
                  <div
                    key={title.id}
                    onPointerDown={(e) => startTitleDrag(e, title, 'move')}
                    style={{ left, width }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md bg-amber-500/25 border px-2 flex items-center overflow-hidden cursor-grab active:cursor-grabbing ${
                      isSel ? 'border-cyan-400 ring-1 ring-cyan-400/60' : 'border-amber-500/50 hover:border-amber-400'
                    }`}
                  >
                    <div
                      onPointerDown={(e) => startTitleDrag(e, title, 'trim-left')}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-cyan-400/60"
                    />
                    <span className="text-[11px] font-medium text-amber-100 truncate pointer-events-none">
                      {title.text || 'Untitled'}
                    </span>
                    <div
                      onPointerDown={(e) => startTitleDrag(e, title, 'trim-right')}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-cyan-400/60"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Track V1: Video & Images */}
          <div
            className="flex h-16 border-b border-[#1d222c]"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-cutline-media')) e.preventDefault();
            }}
            onDrop={(e) => handleTrackDrop(e, 'video')}
          >
            <div
              className="sticky left-0 z-10 flex items-center px-2.5 text-[11px] font-medium text-sky-400/90 bg-[#13171f] border-r border-[#222731] shrink-0"
              style={{ width: TRACK_HEADER_W }}
            >
              V1 Video
            </div>
            <div
              className="relative flex-1 bg-[#0e1117]"
              onPointerDown={(e) => {
                if (e.target === e.currentTarget) {
                  onSelect(null);
                  onSeek(roundTime(clientXToTime(e.clientX)));
                }
              }}
            >
              {project.clips.map((clip) => {
                const dur = clip.out - clip.in;
                const left = clip.start * pxPerSec;
                const width = Math.max(16, dur * pxPerSec);
                const media = mediaMap.get(clip.mediaId);
                const isSel = selection?.type === 'clip' && selection.id === clip.id;
                const isImg = media?.type === 'image';
                const fadeInW = Math.min(width / 2, clip.fadeIn * pxPerSec);
                const fadeOutW = Math.min(width / 2, clip.fadeOut * pxPerSec);

                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                    style={{
                      left,
                      width,
                      backgroundImage: `url(/api/media/${clip.mediaId}/filmstrip)`,
                      backgroundSize: isImg ? 'auto 100%' : 'cover',
                      backgroundRepeat: isImg ? 'repeat-x' : 'no-repeat',
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing border ${
                      isSel
                        ? 'border-cyan-400 ring-1 ring-cyan-400/60'
                        : isImg
                          ? 'border-violet-400/60 hover:border-violet-300'
                          : 'border-sky-400/60 hover:border-sky-300'
                    }`}
                  >
                    <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/45 pointer-events-none" />

                    {/* Fade ramps */}
                    {fadeInW > 2 && (
                      <div
                        className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/80 to-transparent pointer-events-none"
                        style={{ width: fadeInW }}
                      />
                    )}
                    {fadeOutW > 2 && (
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/80 to-transparent pointer-events-none"
                        style={{ width: fadeOutW }}
                      />
                    )}

                    {/* Label */}
                    <div className="relative z-10 px-2 pt-1 text-[11px] font-medium text-white drop-shadow truncate pointer-events-none">
                      {media?.name || clip.mediaId}
                    </div>

                    {/* Trim handles */}
                    <div
                      onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                      className="absolute left-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-cyan-400/70"
                    />
                    <div
                      onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                      className="absolute right-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-cyan-400/70"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Track A1 & A2: Audio */}
          {[
            { label: 'A1 Audio', items: audioLane0 },
            { label: 'A2 Audio', items: audioLane1 },
          ].map((lane) => (
            <div
              key={lane.label}
              className="flex h-12 border-b border-[#1d222c]"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-cutline-media')) e.preventDefault();
              }}
              onDrop={(e) => handleTrackDrop(e, 'audio')}
            >
              <div
                className="sticky left-0 z-10 flex items-center px-2.5 text-[11px] font-medium text-emerald-400/90 bg-[#13171f] border-r border-[#222731] shrink-0"
                style={{ width: TRACK_HEADER_W }}
              >
                {lane.label}
              </div>
              <div
                className="relative flex-1 bg-[#0e1216]"
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) {
                    onSelect(null);
                    onSeek(roundTime(clientXToTime(e.clientX)));
                  }
                }}
              >
                {lane.items.map((aItem) => {
                  const dur = aItem.out - aItem.in;
                  const left = aItem.start * pxPerSec;
                  const width = Math.max(16, dur * pxPerSec);
                  const media = mediaMap.get(aItem.mediaId);
                  const isSel = selection?.type === 'audio' && selection.id === aItem.id;
                  const peaks = waveforms[aItem.mediaId] || [];
                  const fadeInW = Math.min(width / 2, aItem.fadeIn * pxPerSec);
                  const fadeOutW = Math.min(width / 2, aItem.fadeOut * pxPerSec);

                  return (
                    <div
                      key={aItem.id}
                      onPointerDown={(e) => startAudioDrag(e, aItem, 'move')}
                      style={{ left, width }}
                      className={`absolute top-1.5 bottom-1.5 rounded-md bg-emerald-950/70 overflow-hidden cursor-grab active:cursor-grabbing border ${
                        isSel
                          ? 'border-cyan-400 ring-1 ring-cyan-400/60'
                          : 'border-emerald-500/50 hover:border-emerald-400'
                      }`}
                    >
                      <WaveformBars
                        peaks={peaks}
                        inTime={aItem.in}
                        outTime={aItem.out}
                        mediaDuration={media?.duration ?? dur}
                      />

                      {fadeInW > 2 && (
                        <div
                          className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/75 to-transparent pointer-events-none"
                          style={{ width: fadeInW }}
                        />
                      )}
                      {fadeOutW > 2 && (
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/75 to-transparent pointer-events-none"
                          style={{ width: fadeOutW }}
                        />
                      )}

                      <div className="relative z-10 px-2 pt-0.5 text-[10px] font-medium text-emerald-100 truncate pointer-events-none">
                        {media?.name || aItem.mediaId}
                      </div>

                      <div
                        onPointerDown={(e) => startAudioDrag(e, aItem, 'trim-left')}
                        className="absolute left-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-cyan-400/70"
                      />
                      <div
                        onPointerDown={(e) => startAudioDrag(e, aItem, 'trim-right')}
                        className="absolute right-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-cyan-400/70"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Playhead */}
          <div
            className="absolute top-0 bottom-0 z-30 w-0.5 bg-cyan-400 pointer-events-none"
            style={{ left: TRACK_HEADER_W + playhead * pxPerSec }}
          >
            <div className="w-3 h-3 -ml-[5px] bg-cyan-400 rounded-b-sm shadow" />
          </div>
        </div>
      </div>
    </div>
  );
}

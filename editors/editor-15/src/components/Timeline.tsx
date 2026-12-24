import {
  Bookmark,
  Copy,
  Magnet,
  Maximize2,
  MousePointer2,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getMediaThumbUrl, getMediaWaveform } from '../api';
import type {
  AudioClip,
  Clip,
  MediaItem,
  OverlayClip,
  Project,
  Selection,
  TimelineTool,
  TitleItem,
} from '../types';
import {
  formatTimecode,
  getAudioDuration,
  getClipDuration,
  resolveNonOverlappingStart,
  roundTime,
} from '../utils/timeline';

const TRACK_HEADER_W = 132;

const waveformCache = new Map<string, number[]>();
const waveformListeners = new Map<string, Set<() => void>>();

function useWaveform(media: MediaItem | undefined): number[] {
  const [, setTick] = useState(0);
  const mediaId = media?.hasAudio ? media.id : null;

  useEffect(() => {
    if (!mediaId) return;
    if (waveformCache.has(mediaId)) return;

    let listeners = waveformListeners.get(mediaId);
    const notify = () => setTick((t) => t + 1);
    if (!listeners) {
      listeners = new Set();
      waveformListeners.set(mediaId, listeners);
      void getMediaWaveform(mediaId).then((peaks) => {
        waveformCache.set(mediaId, peaks);
        waveformListeners.get(mediaId)?.forEach((fn) => fn());
        waveformListeners.delete(mediaId);
      });
    }
    listeners.add(notify);
    return () => {
      listeners?.delete(notify);
    };
  }, [mediaId]);

  if (!mediaId) return [];
  return waveformCache.get(mediaId) ?? [];
}

function WaveformBar({
  media,
  inTime,
  outTime,
  volume,
  color,
  height,
}: {
  media: MediaItem | undefined;
  inTime: number;
  outTime: number;
  volume: number;
  color: string;
  height: number;
}) {
  const peaks = useWaveform(media);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0 || !media?.duration) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(10, Math.round(rect.width));
    const h = Math.max(8, Math.round(height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const startRatio = Math.max(0, Math.min(1, inTime / media.duration));
    const endRatio = Math.max(startRatio + 0.001, Math.min(1, outTime / media.duration));
    const startIdx = Math.floor(startRatio * peaks.length);
    const endIdx = Math.max(startIdx + 1, Math.floor(endRatio * peaks.length));
    const sliceLen = endIdx - startIdx;

    ctx.fillStyle = color;
    const barStep = 2;
    const volScale = Math.min(1.5, Math.max(0.05, volume));
    for (let x = 0; x < w; x += barStep) {
      const pIdx = startIdx + Math.floor((x / w) * sliceLen);
      const peak = peaks[Math.min(peaks.length - 1, Math.max(0, pIdx))] ?? 0;
      const barH = Math.max(2, Math.min(h - 2, peak * h * volScale));
      ctx.fillRect(x, h - barH, 1.5, barH);
    }
  }, [peaks, media?.duration, inTime, outTime, volume, color, height]);

  return <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />;
}

interface TimelineProps {
  project: Project;
  mediaById: Map<string, MediaItem>;
  currentTime: number;
  duration: number;
  selection: Selection;
  tool: TimelineTool;
  snapEnabled: boolean;
  mutedTracks: { video: boolean; overlay: boolean; audio: Set<number> };
  onSeek: (time: number) => void;
  onSelect: (sel: Selection) => void;
  onSetTool: (tool: TimelineTool) => void;
  onToggleSnap: () => void;
  onToggleMuteTrack: (track: 'video' | 'overlay' | { audio: number }) => void;
  onUpdateClip: (id: string, patch: Partial<Clip>, recordUndo: boolean) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayClip>, recordUndo: boolean) => void;
  onUpdateAudio: (id: string, patch: Partial<AudioClip>, recordUndo: boolean) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>, recordUndo: boolean) => void;
  onSplitAt: (time: number, target?: Selection) => void;
  onDeleteSelected: (ripple?: boolean) => void;
  onDuplicateSelected: () => void;
  onAddMarker: () => void;
  onDeleteMarker: (id: string) => void;
  onDropMediaOnTrack: (mediaId: string, track: 'video' | 'overlay' | 'audio0' | 'audio1', time: number) => void;
  onUploadFiles: (files: FileList | File[]) => void;
  onBeginDrag: () => void;
  onEndDrag: () => void;
}

export function Timeline({
  project,
  mediaById,
  currentTime,
  duration,
  selection,
  tool,
  snapEnabled,
  mutedTracks,
  onSeek,
  onSelect,
  onSetTool,
  onToggleSnap,
  onToggleMuteTrack,
  onUpdateClip,
  onUpdateOverlay,
  onUpdateAudio,
  onUpdateTitle,
  onSplitAt,
  onDeleteSelected,
  onDuplicateSelected,
  onAddMarker,
  onDeleteMarker,
  onDropMediaOnTrack,
  onUploadFiles,
  onBeginDrag,
  onEndDrag,
}: TimelineProps) {
  const [pxPerSec, setPxPerSec] = useState(64);
  const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const timelineSeconds = Math.max(20, Math.ceil(Math.max(duration, currentTime) + 12));
  const timelineWidth = Math.max(800, Math.round(timelineSeconds * pxPerSec));

  // Snap targets
  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, roundTime(currentTime)]);
    for (const c of project.clips) {
      pts.add(c.start);
      pts.add(roundTime(c.start + getClipDuration(c)));
    }
    for (const a of project.audio) {
      pts.add(a.start);
      pts.add(roundTime(a.start + getAudioDuration(a)));
    }
    for (const t of project.titles) {
      pts.add(t.start);
      pts.add(t.end);
    }
    for (const o of project.overlayClips ?? []) {
      pts.add(o.start);
      pts.add(roundTime(o.start + (o.out - o.in)));
    }
    for (const m of project.markers ?? []) {
      pts.add(m.time);
    }
    return [...pts];
  }, [project, currentTime]);

  const applySnap = (time: number, excludeTimes: number[] = []): { time: number; snapped: number | null } => {
    if (!snapEnabled) return { time: Math.max(0, time), snapped: null };
    const thresholdSec = 8 / pxPerSec;
    let best = time;
    let snapped: number | null = null;
    let bestDist = thresholdSec;
    for (const pt of snapPoints) {
      if (excludeTimes.some((ex) => Math.abs(ex - pt) < 1e-3)) continue;
      const d = Math.abs(pt - time);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
        snapped = pt;
      }
    }
    return { time: Math.max(0, best), snapped };
  };

  // Drag state for scrubbing or moving/trimming items
  const dragRef = useRef<{
    type: 'scrub' | 'move' | 'trim-left' | 'trim-right';
    kind?: 'clip' | 'overlay' | 'audio' | 'title';
    id?: string;
    startClientX: number;
    origStart: number;
    origIn: number;
    origOut: number;
    origEnd: number;
    origTrack?: number;
    mediaDuration: number | null;
    mediaType?: MediaItem['type'];
    speed: number;
  } | null>(null);

  const clientXToTime = (clientX: number): number => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    return Math.max(0, x / pxPerSec);
  };

  const startScrub = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = clientXToTime(e.clientX);
    onSeek(roundTime(t));
    dragRef.current = {
      type: 'scrub',
      startClientX: e.clientX,
      origStart: t,
      origIn: 0,
      origOut: 0,
      origEnd: 0,
      mediaDuration: null,
      speed: 1,
    };
  };

  const startItemDrag = (
    e: React.PointerEvent,
    type: 'move' | 'trim-left' | 'trim-right',
    kind: 'clip' | 'overlay' | 'audio' | 'title',
    id: string,
    origStart: number,
    origIn: number,
    origOut: number,
    origEnd: number,
    media: MediaItem | undefined,
    speed = 1,
    origTrack = 0
  ) => {
    e.stopPropagation();

    if (tool === 'blade' && type === 'move') {
      const clickTime = roundTime(clientXToTime(e.clientX));
      onSelect({ kind, id });
      onSplitAt(clickTime, { kind, id });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect({ kind, id });
    onBeginDrag();
    dragRef.current = {
      type,
      kind,
      id,
      startClientX: e.clientX,
      origStart,
      origIn,
      origOut,
      origEnd,
      origTrack,
      mediaDuration: media?.duration ?? null,
      mediaType: media?.type,
      speed,
    };
  };

  const handleGlobalPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;

    if (d.type === 'scrub') {
      onSeek(roundTime(clientXToTime(e.clientX)));
      return;
    }

    const deltaSec = (e.clientX - d.startClientX) / pxPerSec;

    if (d.kind === 'clip' && d.id) {
      const dur = (d.origOut - d.origIn) / d.speed;
      if (d.type === 'move') {
        const rawStart = Math.max(0, d.origStart + deltaSec);
        const snapStart = applySnap(rawStart, [d.origStart, d.origStart + dur]);
        const snapEnd = applySnap(rawStart + dur, [d.origStart, d.origStart + dur]);
        let desired = rawStart;
        if (snapStart.snapped !== null) {
          desired = snapStart.time;
          setSnapLineTime(snapStart.snapped);
        } else if (snapEnd.snapped !== null) {
          desired = Math.max(0, snapEnd.time - dur);
          setSnapLineTime(snapEnd.snapped);
        } else {
          setSnapLineTime(null);
        }
        const safeStart = resolveNonOverlappingStart(project.clips, d.id, dur, desired);
        onUpdateClip(d.id, { start: safeStart }, false);
      } else if (d.type === 'trim-left') {
        if (d.mediaType === 'image') {
          // For images, in must stay 0; trim-left shifts start & reduces out
          const maxShift = d.origOut - 0.1;
          const shift = Math.max(-d.origStart, Math.min(maxShift, deltaSec));
          const newStart = roundTime(d.origStart + shift);
          const newOut = roundTime(d.origOut - shift);
          const safeStart = resolveNonOverlappingStart(project.clips, d.id, newOut, newStart);
          if (Math.abs(safeStart - newStart) < 0.01) {
            onUpdateClip(d.id, { start: newStart, out: newOut }, false);
          }
        } else {
          const minDelta = -d.origIn / d.speed;
          const maxDelta = (d.origOut - d.origIn) / d.speed - 0.1;
          const clampedDelta = Math.max(-d.origStart, Math.max(minDelta, Math.min(maxDelta, deltaSec)));
          const newStart = roundTime(d.origStart + clampedDelta);
          const newIn = roundTime(d.origIn + clampedDelta * d.speed);
          const newDur = (d.origOut - newIn) / d.speed;
          const safeStart = resolveNonOverlappingStart(project.clips, d.id, newDur, newStart);
          if (Math.abs(safeStart - newStart) < 0.02) {
            onUpdateClip(d.id, { start: newStart, in: newIn }, false);
          }
        }
      } else if (d.type === 'trim-right') {
        const rawOut = d.origOut + deltaSec * d.speed;
        const maxOut = d.mediaType === 'image' ? 300 : d.mediaDuration ?? 300;
        let newOut = Math.max(d.origIn + 0.1 * d.speed, Math.min(maxOut, rawOut));
        // Clamp against next clip on V1 so it never overlaps
        const nextClip = project.clips
          .filter((c) => c.id !== d.id && c.start >= d.origStart)
          .sort((a, b) => a.start - b.start)[0];
        if (nextClip) {
          const maxDur = nextClip.start - d.origStart;
          newOut = Math.min(newOut, d.origIn + maxDur * d.speed);
        }
        onUpdateClip(d.id, { out: roundTime(newOut) }, false);
      }
      return;
    }

    if (d.kind === 'overlay' && d.id) {
      const dur = d.origOut - d.origIn;
      if (d.type === 'move') {
        const { time, snapped } = applySnap(Math.max(0, d.origStart + deltaSec), [d.origStart, d.origStart + dur]);
        setSnapLineTime(snapped);
        onUpdateOverlay(d.id, { start: roundTime(time) }, false);
      } else if (d.type === 'trim-left') {
        const shift = Math.max(-d.origStart, Math.min(dur - 0.1, deltaSec));
        if (d.mediaType === 'image') {
          onUpdateOverlay(d.id, { start: roundTime(d.origStart + shift), out: roundTime(d.origOut - shift) }, false);
        } else {
          const clamped = Math.max(-d.origIn, shift);
          onUpdateOverlay(d.id, { start: roundTime(d.origStart + clamped), in: roundTime(d.origIn + clamped) }, false);
        }
      } else if (d.type === 'trim-right') {
        const maxOut = d.mediaType === 'image' ? 300 : d.mediaDuration ?? 300;
        const newOut = Math.max(d.origIn + 0.1, Math.min(maxOut, d.origOut + deltaSec));
        onUpdateOverlay(d.id, { out: roundTime(newOut) }, false);
      }
      return;
    }

    if (d.kind === 'audio' && d.id) {
      const dur = (d.origOut - d.origIn) / d.speed;
      if (d.type === 'move') {
        const { time, snapped } = applySnap(Math.max(0, d.origStart + deltaSec), [d.origStart, d.origStart + dur]);
        setSnapLineTime(snapped);
        onUpdateAudio(d.id, { start: roundTime(time) }, false);
      } else if (d.type === 'trim-left') {
        const minDelta = -d.origIn / d.speed;
        const maxDelta = dur - 0.1;
        const clamped = Math.max(-d.origStart, Math.max(minDelta, Math.min(maxDelta, deltaSec)));
        onUpdateAudio(
          d.id,
          { start: roundTime(d.origStart + clamped), in: roundTime(d.origIn + clamped * d.speed) },
          false
        );
      } else if (d.type === 'trim-right') {
        const maxOut = d.mediaDuration ?? 600;
        const newOut = Math.max(d.origIn + 0.1 * d.speed, Math.min(maxOut, d.origOut + deltaSec * d.speed));
        onUpdateAudio(d.id, { out: roundTime(newOut) }, false);
      }
      return;
    }

    if (d.kind === 'title' && d.id) {
      const dur = d.origEnd - d.origStart;
      if (d.type === 'move') {
        const { time, snapped } = applySnap(Math.max(0, d.origStart + deltaSec), [d.origStart, d.origEnd]);
        setSnapLineTime(snapped);
        onUpdateTitle(d.id, { start: roundTime(time), end: roundTime(time + dur) }, false);
      } else if (d.type === 'trim-left') {
        const newStart = Math.max(0, Math.min(d.origEnd - 0.15, d.origStart + deltaSec));
        onUpdateTitle(d.id, { start: roundTime(newStart) }, false);
      } else if (d.type === 'trim-right') {
        const newEnd = Math.max(d.origStart + 0.15, d.origEnd + deltaSec);
        onUpdateTitle(d.id, { end: roundTime(newEnd) }, false);
      }
    }
  };

  const handleGlobalPointerUp = () => {
    if (dragRef.current) {
      const wasItem = dragRef.current.type !== 'scrub';
      dragRef.current = null;
      setSnapLineTime(null);
      if (wasItem) onEndDrag();
    }
  };

  // Adaptive ruler ticks
  const tickStep = pxPerSec >= 120 ? 0.5 : pxPerSec >= 50 ? 1 : pxPerSec >= 22 ? 2 : 5;
  const ticks: number[] = [];
  for (let t = 0; t <= timelineSeconds; t += tickStep) {
    ticks.push(Math.round(t * 100) / 100);
  }

  const fitTimelineToView = () => {
    const el = scrollRef.current;
    if (!el) return;
    const avail = Math.max(400, el.clientWidth - 40);
    const targetDur = Math.max(10, duration + 2);
    setPxPerSec(Math.max(12, Math.min(220, Math.floor(avail / targetDur))));
  };

  const handleTrackDrop = (e: React.DragEvent, track: 'video' | 'overlay' | 'audio0' | 'audio1') => {
    e.preventDefault();
    const mediaId = e.dataTransfer.getData('application/x-cutline-media');
    if (mediaId) {
      const t = roundTime(clientXToTime(e.clientX));
      onDropMediaOnTrack(mediaId, track, t);
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  const audioTrack0 = project.audio.filter((a) => (a.track ?? 0) === 0);
  const audioTrack1 = project.audio.filter((a) => (a.track ?? 0) >= 1);

  return (
    <div
      className="h-[310px] bg-[#111318] border-t border-[#232733] flex flex-col shrink-0 select-none"
      onPointerMove={handleGlobalPointerMove}
      onPointerUp={handleGlobalPointerUp}
      onPointerCancel={handleGlobalPointerUp}
    >
      {/* Timeline Toolbar */}
      <div className="h-9 bg-[#151820] border-b border-[#232733] px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <div className="flex items-center bg-[#0e1015] border border-[#232733] rounded-md p-0.5 mr-1">
            <button
              onClick={() => onSetTool('select')}
              title="Select tool (V)"
              className={`px-2 py-1 rounded text-xs flex items-center gap-1 cursor-pointer ${
                tool === 'select' ? 'bg-blue-600 text-white' : 'text-[#9aa3b8] hover:text-white'
              }`}
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span>Select</span>
            </button>
            <button
              onClick={() => onSetTool('blade')}
              title="Blade / Split tool (B)"
              className={`px-2 py-1 rounded text-xs flex items-center gap-1 cursor-pointer ${
                tool === 'blade' ? 'bg-blue-600 text-white' : 'text-[#9aa3b8] hover:text-white'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              <span>Blade</span>
            </button>
          </div>

          <button
            onClick={() => onSplitAt(currentTime)}
            title="Split at playhead (S)"
            className="px-2 py-1 rounded hover:bg-[#232734] text-xs text-[#cbd2e1] flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>Split</span>
          </button>

          <button
            onClick={onDuplicateSelected}
            disabled={!selection}
            title="Duplicate selected (Cmd/Ctrl+D)"
            className="p-1.5 rounded hover:bg-[#232734] text-[#cbd2e1] disabled:opacity-35 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => onDeleteSelected(false)}
            disabled={!selection}
            title="Delete selected (Backspace)"
            className="p-1.5 rounded hover:bg-red-500/20 text-[#cbd2e1] hover:text-red-400 disabled:opacity-35 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-4 bg-[#262b38] mx-1" />

          <button
            onClick={onAddMarker}
            title="Add chapter marker at playhead (M)"
            className="px-2 py-1 rounded hover:bg-[#232734] text-xs text-[#cbd2e1] flex items-center gap-1 cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5 text-amber-400" />
            <span>Marker</span>
          </button>

          <button
            onClick={onToggleSnap}
            title="Toggle magnetic snapping (N)"
            className={`px-2 py-1 rounded text-xs flex items-center gap-1 cursor-pointer ${
              snapEnabled
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                : 'text-[#8b93a7] hover:bg-[#232734]'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>Snap</span>
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={fitTimelineToView}
            title="Fit timeline to view"
            className="p-1 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setPxPerSec((z) => Math.max(12, Math.round(z * 0.78)))}
            title="Zoom out (-)"
            className="p-1 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={12}
            max={240}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-24 h-1.5"
          />
          <button
            onClick={() => setPxPerSec((z) => Math.min(240, Math.round(z * 1.28)))}
            title="Zoom in (+)"
            className="p-1 rounded hover:bg-[#232734] text-[#9aa3b8] hover:text-white cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tracks + Scrollable Timeline Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sticky Track Headers */}
        <div
          className="bg-[#13151a] border-r border-[#232733] shrink-0 flex flex-col"
          style={{ width: TRACK_HEADER_W }}
        >
          <div className="h-7 border-b border-[#232733] px-2.5 flex items-center text-[11px] font-mono text-[#7c8498]">
            {formatTimecode(currentTime, project.fps)}
          </div>
          <TrackHeader label="T1 Titles" color="bg-amber-400" height={34} />
          <TrackHeader
            label="V2 Overlay"
            color="bg-purple-400"
            height={42}
            muted={mutedTracks.overlay}
            onToggleMute={() => onToggleMuteTrack('overlay')}
          />
          <TrackHeader
            label="V1 Video"
            color="bg-blue-400"
            height={68}
            muted={mutedTracks.video}
            onToggleMute={() => onToggleMuteTrack('video')}
          />
          <TrackHeader
            label="A1 Audio"
            color="bg-emerald-400"
            height={48}
            muted={mutedTracks.audio.has(0)}
            onToggleMute={() => onToggleMuteTrack({ audio: 0 })}
          />
          <TrackHeader
            label="A2 Music"
            color="bg-teal-400"
            height={48}
            muted={mutedTracks.audio.has(1)}
            onToggleMute={() => onToggleMuteTrack({ audio: 1 })}
          />
        </div>

        {/* Scrollable Tracks Canvas */}
        <div
          ref={scrollRef}
          className={`flex-1 overflow-x-auto overflow-y-hidden relative ${
            tool === 'blade' ? 'cursor-crosshair' : ''
          }`}
          onWheel={(e) => {
            if (e.metaKey || e.ctrlKey) {
              e.preventDefault();
              setPxPerSec((z) =>
                Math.max(12, Math.min(240, Math.round(z * (e.deltaY < 0 ? 1.15 : 0.87))))
              );
            }
          }}
        >
          <div style={{ width: timelineWidth }} className="relative h-full">
            {/* Time Ruler */}
            <div
              onPointerDown={startScrub}
              className="h-7 bg-[#151820] border-b border-[#232733] relative cursor-ew-resize"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-[#2a2f3d] pl-1 pt-1 text-[10px] font-mono text-[#7c8498] pointer-events-none"
                  style={{ left: t * pxPerSec }}
                >
                  {t % 1 === 0 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : ''}
                </div>
              ))}

              {/* Markers */}
              {(project.markers ?? []).map((m) => (
                <div
                  key={m.id}
                  style={{ left: m.time * pxPerSec }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeek(m.time);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onDeleteMarker(m.id);
                  }}
                  title={`${m.label} (${m.time.toFixed(2)}s) — double-click to remove`}
                  className="absolute top-0.5 -translate-x-1/2 px-1 py-0.5 rounded bg-amber-500 text-black text-[9px] font-semibold cursor-pointer shadow z-10"
                >
                  {m.label}
                </div>
              ))}
            </div>

            {/* T1: Titles Track */}
            <div
              className="h-[34px] border-b border-[#1d212c] relative bg-[#101218]"
              onClick={() => onSelect(null)}
            >
              {project.titles.map((t) => {
                const left = t.start * pxPerSec;
                const width = Math.max(16, (t.end - t.start) * pxPerSec);
                const selected = selection?.kind === 'title' && selection.id === t.id;
                return (
                  <div
                    key={t.id}
                    style={{ left, width }}
                    onPointerDown={(e) =>
                      startItemDrag(e, 'move', 'title', t.id, t.start, 0, 0, t.end, undefined, 1)
                    }
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1 bottom-1 rounded-md px-2 flex items-center gap-1.5 text-[11px] font-medium overflow-hidden cursor-grab active:cursor-grabbing ${
                      selected
                        ? 'bg-amber-500/35 border-2 border-amber-400 text-white z-10'
                        : 'bg-amber-500/20 border border-amber-500/45 text-amber-100 hover:bg-amber-500/28'
                    }`}
                  >
                    <TrimHandle
                      side="left"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-left', 'title', t.id, t.start, 0, 0, t.end, undefined, 1)
                      }
                    />
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <span className="truncate">{t.text.replace(/\n/g, ' ')}</span>
                    <TrimHandle
                      side="right"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-right', 'title', t.id, t.start, 0, 0, t.end, undefined, 1)
                      }
                    />
                  </div>
                );
              })}
            </div>

            {/* V2: Overlay / PiP Track */}
            <div
              className="h-[42px] border-b border-[#1d212c] relative bg-[#11131a]"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleTrackDrop(e, 'overlay')}
              onClick={() => onSelect(null)}
            >
              {(project.overlayClips ?? []).map((ov) => {
                const media = mediaById.get(ov.mediaId);
                const dur = ov.out - ov.in;
                const left = ov.start * pxPerSec;
                const width = Math.max(18, dur * pxPerSec);
                const selected = selection?.kind === 'overlay' && selection.id === ov.id;
                return (
                  <div
                    key={ov.id}
                    style={{ left, width }}
                    onPointerDown={(e) =>
                      startItemDrag(e, 'move', 'overlay', ov.id, ov.start, ov.in, ov.out, 0, media, 1)
                    }
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1 bottom-1 rounded-md px-2 flex items-center text-[11px] overflow-hidden cursor-grab active:cursor-grabbing ${
                      selected
                        ? 'bg-purple-500/35 border-2 border-purple-400 text-white z-10'
                        : 'bg-purple-500/20 border border-purple-500/45 text-purple-100 hover:bg-purple-500/28'
                    }`}
                  >
                    <TrimHandle
                      side="left"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-left', 'overlay', ov.id, ov.start, ov.in, ov.out, 0, media, 1)
                      }
                    />
                    <span className="truncate font-medium">{media?.name ?? 'Overlay'}</span>
                    <TrimHandle
                      side="right"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-right', 'overlay', ov.id, ov.start, ov.in, ov.out, 0, media, 1)
                      }
                    />
                  </div>
                );
              })}
            </div>

            {/* V1: Main Video Track */}
            <div
              className="h-[68px] border-b border-[#1d212c] relative bg-[#12151d]"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleTrackDrop(e, 'video')}
              onClick={() => onSelect(null)}
            >
              {project.clips.map((clip) => {
                const media = mediaById.get(clip.mediaId);
                const speed = clip.speed ?? 1;
                const dur = getClipDuration(clip);
                const left = clip.start * pxPerSec;
                const width = Math.max(20, dur * pxPerSec);
                const selected = selection?.kind === 'clip' && selection.id === clip.id;

                // Compute filmstrip tile timestamps
                const thumbTileW = 72;
                const numThumbs = Math.max(1, Math.min(18, Math.ceil(width / thumbTileW)));
                const thumbTimes = Array.from({ length: numThumbs }, (_, idx) => {
                  if (media?.type === 'image') return 0;
                  const frac = numThumbs === 1 ? 0 : idx / numThumbs;
                  return clip.in + frac * (clip.out - clip.in);
                });

                const fadeInPx = Math.min(width / 2, clip.fadeIn * pxPerSec);
                const fadeOutPx = Math.min(width / 2, clip.fadeOut * pxPerSec);

                return (
                  <div
                    key={clip.id}
                    style={{ left, width }}
                    onPointerDown={(e) =>
                      startItemDrag(e, 'move', 'clip', clip.id, clip.start, clip.in, clip.out, 0, media, speed)
                    }
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                      selected
                        ? 'ring-2 ring-blue-400 border border-blue-300 z-10'
                        : 'border border-blue-500/50 hover:border-blue-400'
                    }`}
                  >
                    {/* Filmstrip Thumbnails */}
                    <div className="absolute inset-0 flex bg-[#0b0d12]">
                      {media &&
                        thumbTimes.map((t, i) => (
                          <img
                            key={i}
                            src={getMediaThumbUrl(media.id, t, 140)}
                            alt=""
                            draggable={false}
                            loading="lazy"
                            className="h-full flex-1 object-cover min-w-0 opacity-85 pointer-events-none"
                          />
                        ))}
                    </div>

                    {/* Embedded Audio Waveform */}
                    {media?.hasAudio && !clip.muted && (
                      <div className="absolute left-0 right-0 bottom-0 h-5 bg-black/45">
                        <WaveformBar
                          media={media}
                          inTime={clip.in}
                          outTime={clip.out}
                          volume={clip.volume}
                          color="rgba(56, 189, 248, 0.85)"
                          height={20}
                        />
                      </div>
                    )}

                    {/* Fade In / Fade Out Visual Triangles */}
                    {fadeInPx > 2 && (
                      <div
                        className="absolute top-0 bottom-0 left-0 pointer-events-none bg-gradient-to-r from-black/75 to-transparent"
                        style={{ width: fadeInPx }}
                      />
                    )}
                    {fadeOutPx > 2 && (
                      <div
                        className="absolute top-0 bottom-0 right-0 pointer-events-none bg-gradient-to-l from-black/75 to-transparent"
                        style={{ width: fadeOutPx }}
                      />
                    )}

                    {/* Top Clip Label */}
                    <div className="absolute top-0.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                      <span className="px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-medium text-white truncate">
                        {media?.name ?? 'Clip'}
                        {speed !== 1 ? ` · ${speed.toFixed(2)}×` : ''}
                      </span>
                      {clip.transitionIn && (
                        <span className="px-1 py-0.5 rounded bg-cyan-500/80 text-black text-[9px] font-semibold flex items-center gap-0.5 shrink-0">
                          <Sparkles className="w-2.5 h-2.5" />
                        </span>
                      )}
                    </div>

                    <TrimHandle
                      side="left"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-left', 'clip', clip.id, clip.start, clip.in, clip.out, 0, media, speed)
                      }
                    />
                    <TrimHandle
                      side="right"
                      onPointerDown={(e) =>
                        startItemDrag(e, 'trim-right', 'clip', clip.id, clip.start, clip.in, clip.out, 0, media, speed)
                      }
                    />
                  </div>
                );
              })}
            </div>

            {/* A1 Audio Track */}
            <AudioTrackRow
              clips={audioTrack0}
              mediaById={mediaById}
              pxPerSec={pxPerSec}
              selection={selection}
              accent="emerald"
              onSelectNone={() => onSelect(null)}
              onStartDrag={startItemDrag}
              onDrop={(e) => handleTrackDrop(e, 'audio0')}
            />

            {/* A2 Music Track */}
            <AudioTrackRow
              clips={audioTrack1}
              mediaById={mediaById}
              pxPerSec={pxPerSec}
              selection={selection}
              accent="teal"
              onSelectNone={() => onSelect(null)}
              onStartDrag={startItemDrag}
              onDrop={(e) => handleTrackDrop(e, 'audio1')}
            />

            {/* Magnetic Snap Line */}
            {snapLineTime !== null && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-amber-400 z-30"
                style={{ left: snapLineTime * pxPerSec }}
              />
            )}

            {/* Playhead */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30"
              style={{ left: currentTime * pxPerSec }}
            >
              <div className="w-3 h-3 -ml-1.5 bg-red-500 rotate-45 -mt-1 rounded-[2px] shadow" />
              <div className="w-[1.5px] bg-red-500 absolute top-1 bottom-0 -left-[0.5px]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrackHeader({
  label,
  color,
  height,
  muted,
  onToggleMute,
}: {
  label: string;
  color: string;
  height: number;
  muted?: boolean;
  onToggleMute?: () => void;
}) {
  return (
    <div
      style={{ height }}
      className="border-b border-[#1d212c] px-2.5 flex items-center justify-between gap-1 text-xs text-[#b8c0d4]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className={`w-1.5 h-4 rounded-full shrink-0 ${color}`} />
        <span className="truncate font-medium text-[11px]">{label}</span>
      </div>
      {onToggleMute && (
        <button
          onClick={onToggleMute}
          title={muted ? 'Unmute track' : 'Mute track'}
          className={`p-1 rounded cursor-pointer ${
            muted ? 'bg-red-500/20 text-red-400' : 'text-[#6c7489] hover:text-white hover:bg-[#1f2430]'
          }`}
        >
          {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        </button>
      )}
    </div>
  );
}

function AudioTrackRow({
  clips,
  mediaById,
  pxPerSec,
  selection,
  accent,
  onSelectNone,
  onStartDrag,
  onDrop,
}: {
  clips: AudioClip[];
  mediaById: Map<string, MediaItem>;
  pxPerSec: number;
  selection: Selection;
  accent: 'emerald' | 'teal';
  onSelectNone: () => void;
  onStartDrag: (
    e: React.PointerEvent,
    type: 'move' | 'trim-left' | 'trim-right',
    kind: 'clip' | 'overlay' | 'audio' | 'title',
    id: string,
    origStart: number,
    origIn: number,
    origOut: number,
    origEnd: number,
    media: MediaItem | undefined,
    speed?: number,
    origTrack?: number
  ) => void;
  onDrop: (e: React.DragEvent) => void;
}) {
  return (
    <div
      className="h-[48px] border-b border-[#1d212c] relative bg-[#101319]"
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      onClick={onSelectNone}
    >
      {clips.map((aud) => {
        const media = mediaById.get(aud.mediaId);
        const speed = aud.speed ?? 1;
        const dur = getAudioDuration(aud);
        const left = aud.start * pxPerSec;
        const width = Math.max(18, dur * pxPerSec);
        const selected = selection?.kind === 'audio' && selection.id === aud.id;
        const fadeInPx = Math.min(width / 2, aud.fadeIn * pxPerSec);
        const fadeOutPx = Math.min(width / 2, aud.fadeOut * pxPerSec);

        const baseBg =
          accent === 'emerald'
            ? selected
              ? 'bg-emerald-500/30 border-2 border-emerald-400'
              : 'bg-emerald-500/18 border border-emerald-500/45 hover:bg-emerald-500/25'
            : selected
            ? 'bg-teal-500/30 border-2 border-teal-400'
            : 'bg-teal-500/18 border border-teal-500/45 hover:bg-teal-500/25';

        return (
          <div
            key={aud.id}
            style={{ left, width }}
            onPointerDown={(e) =>
              onStartDrag(e, 'move', 'audio', aud.id, aud.start, aud.in, aud.out, 0, media, speed, aud.track ?? 0)
            }
            onClick={(e) => e.stopPropagation()}
            className={`absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${baseBg} ${
              selected ? 'z-10' : ''
            }`}
          >
            <div className="absolute inset-0 opacity-85">
              <WaveformBar
                media={media}
                inTime={aud.in}
                outTime={aud.out}
                volume={aud.muted ? 0 : aud.volume}
                color={accent === 'emerald' ? 'rgba(52, 211, 153, 0.85)' : 'rgba(45, 212, 191, 0.85)'}
                height={38}
              />
            </div>

            {fadeInPx > 2 && (
              <div
                className="absolute top-0 bottom-0 left-0 pointer-events-none bg-gradient-to-r from-black/70 to-transparent"
                style={{ width: fadeInPx }}
              />
            )}
            {fadeOutPx > 2 && (
              <div
                className="absolute top-0 bottom-0 right-0 pointer-events-none bg-gradient-to-l from-black/70 to-transparent"
                style={{ width: fadeOutPx }}
              />
            )}

            <div className="absolute top-0.5 left-1.5 right-1.5 flex items-center justify-between text-[10px] pointer-events-none">
              <span className="truncate font-medium text-white drop-shadow">
                {media?.name ?? 'Audio'}
              </span>
              <span className="font-mono text-white/80 shrink-0 ml-1">
                {aud.muted ? 'Muted' : `${Math.round(aud.volume * 100)}%`}
              </span>
            </div>

            <TrimHandle
              side="left"
              onPointerDown={(e) =>
                onStartDrag(e, 'trim-left', 'audio', aud.id, aud.start, aud.in, aud.out, 0, media, speed, aud.track ?? 0)
              }
            />
            <TrimHandle
              side="right"
              onPointerDown={(e) =>
                onStartDrag(e, 'trim-right', 'audio', aud.id, aud.start, aud.in, aud.out, 0, media, speed, aud.track ?? 0)
              }
            />
          </div>
        );
      })}
    </div>
  );
}

function TrimHandle({
  side,
  onPointerDown,
}: {
  side: 'left' | 'right';
  onPointerDown: (e: React.PointerEvent) => void;
}) {
  return (
    <div
      onPointerDown={onPointerDown}
      className={`absolute top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/35 z-20 ${
        side === 'left' ? 'left-0' : 'right-0'
      }`}
    />
  );
}

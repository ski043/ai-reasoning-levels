import {
  Copy,
  Film,
  Flag,
  Hand,
  Layers,
  Magnet,
  Maximize2,
  MousePointer2,
  Music,
  Scissors,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getClipDuration,
  getClipEnd,
  getClipSpeed,
  getProjectDuration,
  resolveMainTrackPosition,
  sortClipsByStart,
} from '@shared/timelineMath';
import type { AudioClip, Clip, MediaItem, OverlayClip, TitleItem, WaveformData } from '@shared/types';
import { getMediaFilmstripUrl, getMediaThumbnailUrl } from '../api';
import { useEditorStore } from '../store/editorStore';

const TRACK_HEADER_WIDTH = 136;

type DragAction =
  | {
      type: 'scrub';
    }
  | {
      type: 'pan';
      startX: number;
      origScrollLeft: number;
    }
  | {
      type: 'move-clip';
      id: string;
      startX: number;
      origStart: number;
      dur: number;
    }
  | {
      type: 'trim-clip-left' | 'trim-clip-right';
      id: string;
      startX: number;
      origStart: number;
      origIn: number;
      origOut: number;
      maxDur: number | null;
      isImage: boolean;
      speed: number;
    }
  | {
      type: 'fade-clip-in' | 'fade-clip-out';
      id: string;
      startX: number;
      origFade: number;
      dur: number;
    }
  | {
      type: 'move-audio';
      id: string;
      startX: number;
      origStart: number;
      dur: number;
    }
  | {
      type: 'trim-audio-left' | 'trim-audio-right';
      id: string;
      startX: number;
      origStart: number;
      origIn: number;
      origOut: number;
      maxDur: number;
      speed: number;
    }
  | {
      type: 'fade-audio-in' | 'fade-audio-out';
      id: string;
      startX: number;
      origFade: number;
      dur: number;
    }
  | {
      type: 'move-title' | 'trim-title-left' | 'trim-title-right';
      id: string;
      startX: number;
      origStart: number;
      origEnd: number;
    }
  | {
      type: 'move-overlay' | 'trim-overlay-left' | 'trim-overlay-right';
      id: string;
      startX: number;
      origStart: number;
      origIn: number;
      origOut: number;
      maxDur: number | null;
      isImage: boolean;
      speed: number;
    };

function WaveformBars({
  waveform,
  inTime,
  outTime,
  widthPx,
  heightPx,
  color,
}: {
  waveform: WaveformData | undefined;
  inTime: number;
  outTime: number;
  widthPx: number;
  heightPx: number;
  color: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !waveform || waveform.peaks.length === 0 || waveform.duration <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(4, Math.floor(widthPx));
    const h = Math.max(8, Math.floor(heightPx));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;

    const peaks = waveform.peaks;
    const totalDur = waveform.duration;
    const startFrac = Math.max(0, Math.min(1, inTime / totalDur));
    const endFrac = Math.max(startFrac, Math.min(1, outTime / totalDur));

    const barStep = 3;
    const barW = 2;
    const numBars = Math.max(1, Math.floor(w / barStep));
    for (let i = 0; i < numBars; i++) {
      const f = startFrac + (i / numBars) * (endFrac - startFrac);
      const idx = Math.min(peaks.length - 1, Math.max(0, Math.floor(f * peaks.length)));
      const peak = peaks[idx] ?? 0;
      const barH = Math.max(2, peak * (h - 4));
      ctx.fillRect(i * barStep, (h - barH) / 2, barW, barH);
    }
  }, [waveform, inTime, outTime, widthPx, heightPx, color]);

  return <canvas ref={canvasRef} className="w-full h-full block pointer-events-none" />;
}

export function Timeline() {
  const project = useEditorStore((s) => s.project);
  const media = useEditorStore((s) => s.media);
  const waveforms = useEditorStore((s) => s.waveforms);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selection = useEditorStore((s) => s.selection);
  const activeTool = useEditorStore((s) => s.activeTool);
  const snapping = useEditorStore((s) => s.snapping);
  const rippleMode = useEditorStore((s) => s.rippleMode);
  const zoom = useEditorStore((s) => s.zoom);
  const trackMutes = useEditorStore((s) => s.trackMutes);
  const trackSolos = useEditorStore((s) => s.trackSolos);

  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const setIsPlaying = useEditorStore((s) => s.setIsPlaying);
  const setSelection = useEditorStore((s) => s.setSelection);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const toggleSnapping = useEditorStore((s) => s.toggleSnapping);
  const toggleRippleMode = useEditorStore((s) => s.toggleRippleMode);
  const setZoom = useEditorStore((s) => s.setZoom);
  const toggleTrackMute = useEditorStore((s) => s.toggleTrackMute);
  const toggleTrackSolo = useEditorStore((s) => s.toggleTrackSolo);
  const beginTransaction = useEditorStore((s) => s.beginTransaction);
  const endTransaction = useEditorStore((s) => s.endTransaction);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateAudioClip = useEditorStore((s) => s.updateAudioClip);
  const updateTitle = useEditorStore((s) => s.updateTitle);
  const updateOverlay = useEditorStore((s) => s.updateOverlay);
  const splitAtTime = useEditorStore((s) => s.splitAtTime);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const addMarker = useEditorStore((s) => s.addMarker);
  const addClipFromMedia = useEditorStore((s) => s.addClipFromMedia);
  const addAudioFromMedia = useEditorStore((s) => s.addAudioFromMedia);
  const addOverlayFromMedia = useEditorStore((s) => s.addOverlayFromMedia);
  const uploadFiles = useEditorStore((s) => s.uploadFiles);

  const scrollRef = useRef<HTMLDivElement>(null);
  const headerTracksRef = useRef<HTMLDivElement>(null);
  const [dragAction, setDragAction] = useState<DragAction | null>(null);
  const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
  const [dropTrackHighlight, setDropTrackHighlight] = useState<string | null>(null);

  const mediaMap = useMemo(() => {
    const m = new Map<string, MediaItem>();
    for (const item of media) m.set(item.id, item);
    return m;
  }, [media]);

  const totalDur = project ? getProjectDuration(project) : 0;
  const timelineDuration = Math.max(30, totalDur + 12);
  const timelineWidthPx = Math.ceil(timelineDuration * zoom);

  // Compute snap points (playhead, 0, markers, all clip edges)
  const snapPoints = useMemo(() => {
    if (!project) return [0];
    const pts = new Set<number>([0, currentTime]);
    for (const c of project.clips) {
      pts.add(c.start);
      pts.add(getClipEnd(c));
    }
    for (const a of project.audio) {
      pts.add(a.start);
      pts.add(getClipEnd(a));
    }
    for (const t of project.titles) {
      pts.add(t.start);
      pts.add(t.end);
    }
    for (const o of project.overlays ?? []) {
      pts.add(o.start);
      pts.add(getClipEnd(o));
    }
    for (const m of project.markers ?? []) {
      pts.add(m.time);
    }
    return [...pts];
  }, [project, currentTime]);

  const clientXToTime = (clientX: number): number => {
    const sc = scrollRef.current;
    if (!sc) return 0;
    const rect = sc.getBoundingClientRect();
    const x = clientX - rect.left + sc.scrollLeft;
    return Math.max(0, x / zoom);
  };

  const applySnap = (rawTime: number, excludeTimes: number[] = []): number => {
    if (!snapping) {
      setSnapLineTime(null);
      return Math.max(0, rawTime);
    }
    const thresholdSec = 10 / zoom;
    let best = rawTime;
    let bestDist = thresholdSec;
    let snapped: number | null = null;
    for (const pt of snapPoints) {
      if (excludeTimes.some((ex) => Math.abs(ex - pt) < 1e-4)) continue;
      const dist = Math.abs(rawTime - pt);
      if (dist < bestDist) {
        bestDist = dist;
        best = pt;
        snapped = pt;
      }
    }
    setSnapLineTime(snapped);
    return Math.max(0, best);
  };

  // Drag mouse move / up listeners
  useEffect(() => {
    if (!dragAction || !project) return;

    const onMove = (e: MouseEvent) => {
      if (dragAction.type === 'scrub') {
        const t = clientXToTime(e.clientX);
        setCurrentTime(Math.round(t * 1000) / 1000);
        return;
      }
      if (dragAction.type === 'pan') {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = Math.max(0, dragAction.origScrollLeft - (e.clientX - dragAction.startX));
        }
        return;
      }

      const deltaSec = (e.clientX - dragAction.startX) / zoom;
      const MIN_LEN = 0.1;

      if (dragAction.type === 'move-clip') {
        const rawStart = Math.max(0, dragAction.origStart + deltaSec);
        const snappedStart = applySnap(rawStart, [dragAction.origStart, dragAction.origStart + dragAction.dur]);
        // Also try snapping the clip's right edge
        let target = snappedStart;
        if (snapping && snappedStart === rawStart) {
          const snappedEnd = applySnap(rawStart + dragAction.dur, [dragAction.origStart, dragAction.origStart + dragAction.dur]);
          if (snappedEnd !== rawStart + dragAction.dur) {
            target = Math.max(0, snappedEnd - dragAction.dur);
          }
        }
        const resolved = resolveMainTrackPosition(project.clips, dragAction.id, target, dragAction.dur);
        updateClip(dragAction.id, { start: Math.round(resolved * 1000) / 1000 }, false);
      } else if (dragAction.type === 'trim-clip-left') {
        const origEnd = dragAction.origStart + (dragAction.origOut - dragAction.origIn) / dragAction.speed;
        let newStart = Math.max(0, dragAction.origStart + deltaSec);
        newStart = applySnap(newStart, [dragAction.origStart]);

        // Prevent overlapping previous clip on main track
        const prevClip = sortClipsByStart(project.clips)
          .filter((c) => c.id !== dragAction.id && getClipEnd(c) <= dragAction.origStart + 0.01)
          .pop();
        if (prevClip) newStart = Math.max(getClipEnd(prevClip), newStart);

        const actualDelta = newStart - dragAction.origStart;
        if (dragAction.isImage) {
          const newDur = Math.max(MIN_LEN, origEnd - newStart);
          updateClip(
            dragAction.id,
            {
              start: Math.round((origEnd - newDur) * 1000) / 1000,
              in: 0,
              out: Math.round(newDur * dragAction.speed * 1000) / 1000,
            },
            false
          );
        } else {
          const desiredIn = dragAction.origIn + actualDelta * dragAction.speed;
          const clampedIn = Math.max(0, Math.min(dragAction.origOut - MIN_LEN * dragAction.speed, desiredIn));
          const usedDelta = (clampedIn - dragAction.origIn) / dragAction.speed;
          updateClip(
            dragAction.id,
            {
              start: Math.round((dragAction.origStart + usedDelta) * 1000) / 1000,
              in: Math.round(clampedIn * 1000) / 1000,
            },
            false
          );
        }
      } else if (dragAction.type === 'trim-clip-right') {
        const origDur = (dragAction.origOut - dragAction.origIn) / dragAction.speed;
        let newEnd = Math.max(dragAction.origStart + MIN_LEN, dragAction.origStart + origDur + deltaSec);
        newEnd = applySnap(newEnd, [dragAction.origStart + origDur]);

        // Prevent overlapping next clip on main track
        const nextClip = sortClipsByStart(project.clips).find(
          (c) => c.id !== dragAction.id && c.start >= dragAction.origStart + origDur - 0.01
        );
        if (nextClip) newEnd = Math.min(nextClip.start, newEnd);

        const newDur = Math.max(MIN_LEN, newEnd - dragAction.origStart);
        let newOut = dragAction.origIn + newDur * dragAction.speed;
        if (!dragAction.isImage && dragAction.maxDur !== null) {
          newOut = Math.min(dragAction.maxDur, newOut);
        }
        newOut = Math.max(dragAction.origIn + MIN_LEN * dragAction.speed, newOut);
        updateClip(dragAction.id, { out: Math.round(newOut * 1000) / 1000 }, false);
      } else if (dragAction.type === 'fade-clip-in') {
        const f = Math.max(0, Math.min(dragAction.dur, dragAction.origFade + deltaSec));
        updateClip(dragAction.id, { fadeIn: Math.round(f * 100) / 100 }, false);
      } else if (dragAction.type === 'fade-clip-out') {
        const f = Math.max(0, Math.min(dragAction.dur, dragAction.origFade - deltaSec));
        updateClip(dragAction.id, { fadeOut: Math.round(f * 100) / 100 }, false);
      } else if (dragAction.type === 'move-audio') {
        const rawStart = Math.max(0, dragAction.origStart + deltaSec);
        const snapped = applySnap(rawStart, [dragAction.origStart, dragAction.origStart + dragAction.dur]);
        updateAudioClip(dragAction.id, { start: Math.round(snapped * 1000) / 1000 }, false);
      } else if (dragAction.type === 'trim-audio-left') {
        const desiredIn = dragAction.origIn + deltaSec * dragAction.speed;
        const clampedIn = Math.max(0, Math.min(dragAction.origOut - MIN_LEN * dragAction.speed, desiredIn));
        const usedDelta = (clampedIn - dragAction.origIn) / dragAction.speed;
        const nextStart = Math.max(0, dragAction.origStart + usedDelta);
        updateAudioClip(
          dragAction.id,
          { start: Math.round(nextStart * 1000) / 1000, in: Math.round(clampedIn * 1000) / 1000 },
          false
        );
      } else if (dragAction.type === 'trim-audio-right') {
        const newOut = Math.max(
          dragAction.origIn + MIN_LEN * dragAction.speed,
          Math.min(dragAction.maxDur, dragAction.origOut + deltaSec * dragAction.speed)
        );
        updateAudioClip(dragAction.id, { out: Math.round(newOut * 1000) / 1000 }, false);
      } else if (dragAction.type === 'fade-audio-in') {
        const f = Math.max(0, Math.min(dragAction.dur, dragAction.origFade + deltaSec));
        updateAudioClip(dragAction.id, { fadeIn: Math.round(f * 100) / 100 }, false);
      } else if (dragAction.type === 'fade-audio-out') {
        const f = Math.max(0, Math.min(dragAction.dur, dragAction.origFade - deltaSec));
        updateAudioClip(dragAction.id, { fadeOut: Math.round(f * 100) / 100 }, false);
      } else if (dragAction.type === 'move-title') {
        const dur = dragAction.origEnd - dragAction.origStart;
        const rawStart = Math.max(0, dragAction.origStart + deltaSec);
        const snapped = applySnap(rawStart, [dragAction.origStart, dragAction.origEnd]);
        updateTitle(
          dragAction.id,
          {
            start: Math.round(snapped * 1000) / 1000,
            end: Math.round((snapped + dur) * 1000) / 1000,
          },
          false
        );
      } else if (dragAction.type === 'trim-title-left') {
        const raw = Math.max(0, Math.min(dragAction.origEnd - MIN_LEN, dragAction.origStart + deltaSec));
        const snapped = applySnap(raw, [dragAction.origStart]);
        updateTitle(dragAction.id, { start: Math.min(dragAction.origEnd - MIN_LEN, Math.round(snapped * 1000) / 1000) }, false);
      } else if (dragAction.type === 'trim-title-right') {
        const raw = Math.max(dragAction.origStart + MIN_LEN, dragAction.origEnd + deltaSec);
        const snapped = applySnap(raw, [dragAction.origEnd]);
        updateTitle(dragAction.id, { end: Math.max(dragAction.origStart + MIN_LEN, Math.round(snapped * 1000) / 1000) }, false);
      } else if (dragAction.type === 'move-overlay') {
        const raw = Math.max(0, dragAction.origStart + deltaSec);
        const snapped = applySnap(raw, [dragAction.origStart]);
        updateOverlay(dragAction.id, { start: Math.round(snapped * 1000) / 1000 }, false);
      } else if (dragAction.type === 'trim-overlay-left') {
        const origEnd = dragAction.origStart + (dragAction.origOut - dragAction.origIn) / dragAction.speed;
        if (dragAction.isImage) {
          const newStart = Math.max(0, Math.min(origEnd - MIN_LEN, dragAction.origStart + deltaSec));
          updateOverlay(
            dragAction.id,
            { start: Math.round(newStart * 1000) / 1000, in: 0, out: Math.round((origEnd - newStart) * 1000) / 1000 },
            false
          );
        } else {
          const clampedIn = Math.max(
            0,
            Math.min(dragAction.origOut - MIN_LEN * dragAction.speed, dragAction.origIn + deltaSec * dragAction.speed)
          );
          const usedDelta = (clampedIn - dragAction.origIn) / dragAction.speed;
          updateOverlay(
            dragAction.id,
            {
              start: Math.max(0, Math.round((dragAction.origStart + usedDelta) * 1000) / 1000),
              in: Math.round(clampedIn * 1000) / 1000,
            },
            false
          );
        }
      } else if (dragAction.type === 'trim-overlay-right') {
        let newOut = dragAction.origOut + deltaSec * dragAction.speed;
        if (!dragAction.isImage && dragAction.maxDur !== null) {
          newOut = Math.min(dragAction.maxDur, newOut);
        }
        newOut = Math.max(dragAction.origIn + MIN_LEN * dragAction.speed, newOut);
        updateOverlay(dragAction.id, { out: Math.round(newOut * 1000) / 1000 }, false);
      }
    };

    const onUp = () => {
      const noHistory = dragAction.type === 'scrub' || dragAction.type === 'pan';
      setDragAction(null);
      setSnapLineTime(null);
      if (!noHistory) endTransaction();
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [
    dragAction,
    project,
    zoom,
    snapping,
    snapPoints,
    setCurrentTime,
    updateClip,
    updateAudioClip,
    updateTitle,
    updateOverlay,
    endTransaction,
  ]);

  // Adaptive ruler major/minor tick interval
  const rulerTicks = useMemo(() => {
    const step =
      zoom >= 180 ? 0.5 : zoom >= 90 ? 1 : zoom >= 45 ? 2 : zoom >= 20 ? 5 : 10;
    const ticks: number[] = [];
    for (let t = 0; t <= timelineDuration; t += step) {
      ticks.push(Math.round(t * 100) / 100);
    }
    return { step, ticks };
  }, [zoom, timelineDuration]);

  const audioLaneCount = useMemo(() => {
    if (!project) return 2;
    let maxLane = 1;
    for (const a of project.audio) {
      if ((a.track ?? 0) > maxLane) maxLane = a.track ?? 0;
    }
    return Math.min(6, maxLane + 1);
  }, [project]);

  const handleTrackDrop = async (
    e: React.DragEvent,
    lane: 'v1' | 'ov1' | { audioLane: number }
  ) => {
    e.preventDefault();
    setDropTrackHighlight(null);
    const dropTime = clientXToTime(e.clientX);

    const mediaPayload = e.dataTransfer.getData('application/x-cutline-media');
    if (mediaPayload) {
      try {
        const item = JSON.parse(mediaPayload) as MediaItem;
        if (lane === 'v1') {
          if (item.type === 'audio') addAudioFromMedia(item.id, dropTime, 0);
          else addClipFromMedia(item.id, dropTime);
        } else if (lane === 'ov1') {
          if (item.type !== 'audio') addOverlayFromMedia(item.id, dropTime);
        } else {
          if (item.hasAudio) addAudioFromMedia(item.id, dropTime, lane.audioLane);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const uploaded = await uploadFiles(e.dataTransfer.files);
      let cursor = dropTime;
      for (const item of uploaded) {
        if (lane === 'v1') {
          if (item.type === 'audio') addAudioFromMedia(item.id, cursor, 0);
          else {
            addClipFromMedia(item.id, cursor);
            cursor += item.type === 'image' ? 4 : item.duration ?? 4;
          }
        } else if (lane === 'ov1' && item.type !== 'audio') {
          addOverlayFromMedia(item.id, cursor);
        } else if (typeof lane === 'object' && item.hasAudio) {
          addAudioFromMedia(item.id, cursor, lane.audioLane);
        }
      }
    }
  };

  const fitTimelineToView = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    const dur = Math.max(5, totalDur + 2);
    const targetZoom = Math.max(12, Math.min(350, (sc.clientWidth - 40) / dur));
    setZoom(targetZoom);
    sc.scrollLeft = 0;
  };

  if (!project) return null;

  return (
    <section className="h-[38%] min-h-[240px] max-h-[56%] shrink-0 bg-[#0e1016] border-t border-[#222633] flex flex-col overflow-hidden">
      {/* Timeline Toolbar */}
      <div className="h-9 shrink-0 bg-[#12151c] border-b border-[#222633] px-3 flex items-center justify-between gap-2">
        {/* Left: Tools & Edit Actions */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-[#0c0e14] border border-[#242a38] rounded p-0.5">
            <button
              type="button"
              onClick={() => setActiveTool('select')}
              className={`px-2 py-0.5 rounded text-xs flex items-center gap-1 cursor-pointer ${
                activeTool === 'select'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Select & trim tool (V)"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Select</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('blade')}
              className={`px-2 py-0.5 rounded text-xs flex items-center gap-1 cursor-pointer ${
                activeTool === 'blade'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Blade / Razor split tool (B)"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Blade</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('hand')}
              className={`px-1.5 py-0.5 rounded text-xs flex items-center cursor-pointer ${
                activeTool === 'hand'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Pan timeline (H)"
            >
              <Hand className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-px h-4 bg-[#252a38] mx-1" />

          <button
            type="button"
            onClick={() => splitAtTime(currentTime)}
            className="h-6 px-2 rounded bg-[#181c26] hover:bg-[#232938] text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            title="Split clip at playhead (S or Cmd+B)"
          >
            <Scissors className="w-3 h-3 text-amber-400" />
            <span>Split</span>
          </button>

          <button
            type="button"
            disabled={!selection}
            onClick={duplicateSelected}
            className="h-6 px-2 rounded bg-[#181c26] hover:bg-[#232938] disabled:opacity-35 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            title="Duplicate selected (Cmd/Ctrl+D)"
          >
            <Copy className="w-3 h-3" />
          </button>

          <button
            type="button"
            disabled={!selection}
            onClick={() => deleteSelected(false)}
            className="h-6 px-2 rounded bg-[#181c26] hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-35 text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            title="Delete selected (Del) · Shift+Del for Ripple Delete"
          >
            <Trash2 className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={() => addMarker()}
            className="h-6 px-2 rounded bg-[#181c26] hover:bg-[#232938] text-xs text-slate-200 flex items-center gap-1 cursor-pointer"
            title="Add timeline marker at playhead (M)"
          >
            <Flag className="w-3 h-3 text-amber-400" />
          </button>
        </div>

        {/* Right: Snapping, Ripple, Zoom */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSnapping}
            className={`h-6 px-2 rounded text-xs flex items-center gap-1 cursor-pointer border ${
              snapping
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-[#181c26] text-slate-400 border-transparent hover:text-slate-200'
            }`}
            title="Toggle magnetic snapping (N)"
          >
            <Magnet className="w-3 h-3" />
            <span className="hidden lg:inline">Snap</span>
          </button>

          <button
            type="button"
            onClick={toggleRippleMode}
            className={`h-6 px-2 rounded text-xs flex items-center gap-1 cursor-pointer border ${
              rippleMode
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                : 'bg-[#181c26] text-slate-400 border-transparent hover:text-slate-200'
            }`}
            title="Ripple delete mode (auto-close gaps on delete)"
          >
            <span>Ripple</span>
          </button>

          <div className="w-px h-4 bg-[#252a38]" />

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom(zoom / 1.25)}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#1c212e] cursor-pointer"
              title="Zoom out (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={12}
              max={350}
              step={2}
              value={zoom}
              onChange={(e) => setZoom(Number.parseFloat(e.target.value))}
              className="nle-slider w-20"
              title="Timeline zoom"
            />
            <button
              type="button"
              onClick={() => setZoom(zoom * 1.25)}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#1c212e] cursor-pointer"
              title="Zoom in (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitTimelineToView}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#1c212e] cursor-pointer"
              title="Fit timeline to window (Shift+Z)"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Track Headers + Scrollable Timeline Area */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Sticky Track Headers */}
        <div
          style={{ width: TRACK_HEADER_WIDTH }}
          className="shrink-0 bg-[#11141c] border-r border-[#222633] flex flex-col overflow-hidden"
        >
          {/* Ruler corner spacer */}
          <div className="h-7 shrink-0 border-b border-[#222633] px-2.5 flex items-center text-[11px] text-slate-500">
            Tracks
          </div>

          <div ref={headerTracksRef} className="flex-1 overflow-y-hidden flex flex-col">
            {/* Titles Track Header */}
            <div className="h-10 shrink-0 border-b border-[#1c202c] px-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs text-violet-300 font-medium">
                <Type className="w-3.5 h-3.5" />
                <span>Titles</span>
              </div>
              <span className="text-[10px] text-slate-500">T1</span>
            </div>

            {/* Overlay / B-Roll Track Header */}
            <div className="h-12 shrink-0 border-b border-[#1c202c] px-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs text-cyan-300 font-medium">
                <Layers className="w-3.5 h-3.5" />
                <span>Overlay</span>
              </div>
              <TrackMuteSolo
                trackKey="ov1"
                muted={Boolean(trackMutes.ov1)}
                solo={Boolean(trackSolos.ov1)}
                onMute={() => toggleTrackMute('ov1')}
                onSolo={() => toggleTrackSolo('ov1')}
              />
            </div>

            {/* Main Video Track Header */}
            <div className="h-[74px] shrink-0 border-b border-[#1c202c] px-2.5 flex items-center justify-between bg-[#131722]">
              <div className="flex items-center gap-1.5 text-xs text-sky-300 font-medium">
                <Film className="w-3.5 h-3.5" />
                <span>Video 1</span>
              </div>
              <TrackMuteSolo
                trackKey="v1"
                muted={Boolean(trackMutes.v1)}
                solo={Boolean(trackSolos.v1)}
                onMute={() => toggleTrackMute('v1')}
                onSolo={() => toggleTrackSolo('v1')}
              />
            </div>

            {/* Audio Track Headers */}
            {Array.from({ length: audioLaneCount }, (_, laneIdx) => {
              const key = `a${laneIdx + 1}`;
              return (
                <div
                  key={key}
                  className="h-14 shrink-0 border-b border-[#1c202c] px-2.5 flex items-center justify-between"
                >
                  <div className="flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
                    <Music className="w-3.5 h-3.5" />
                    <span>Audio {laneIdx + 1}</span>
                  </div>
                  <TrackMuteSolo
                    trackKey={key}
                    muted={Boolean(trackMutes[key])}
                    solo={Boolean(trackSolos[key])}
                    onMute={() => toggleTrackMute(key)}
                    onSolo={() => toggleTrackSolo(key)}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Scrollable Track Canvas */}
        <div
          ref={scrollRef}
          className={`flex-1 min-w-0 overflow-x-auto overflow-y-auto relative ${
            activeTool === 'blade' ? 'cursor-crosshair' : activeTool === 'hand' ? 'cursor-grab active:cursor-grabbing' : ''
          }`}
          onScroll={(e) => {
            if (headerTracksRef.current) {
              headerTracksRef.current.scrollTop = e.currentTarget.scrollTop;
            }
          }}
          onMouseDown={(e) => {
            if (activeTool === 'hand' && scrollRef.current) {
              setDragAction({
                type: 'pan',
                startX: e.clientX,
                origScrollLeft: scrollRef.current.scrollLeft,
              });
            }
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.15 : 0.87;
              setZoom(zoom * factor);
            }
          }}
        >
          <div style={{ width: timelineWidthPx, minWidth: '100%' }} className="relative min-h-full">
            {/* TIME RULER */}
            <div
              className="h-7 sticky top-0 z-20 bg-[#13161f] border-b border-[#252a38] relative cursor-ew-resize"
              onMouseDown={(e) => {
                setIsPlaying(false);
                setCurrentTime(Math.round(clientXToTime(e.clientX) * 1000) / 1000);
                setDragAction({ type: 'scrub' });
              }}
            >
              {rulerTicks.ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * zoom }}
                  className="absolute top-0 bottom-0 pointer-events-none"
                >
                  <div className="w-px h-2.5 bg-[#3a4257] mt-4" />
                  <span className="absolute top-0.5 left-1 text-[10px] text-slate-400 tabular-nums font-mono-code">
                    {t >= 60
                      ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
                      : `${t}s`}
                  </span>
                </div>
              ))}

              {/* Chapter Markers on Ruler */}
              {(project.markers ?? []).map((m) => (
                <div
                  key={m.id}
                  style={{ left: m.time * zoom }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentTime(m.time);
                  }}
                  title={`${m.label} (${m.time.toFixed(2)}s)`}
                  className="absolute top-0.5 -translate-x-1/2 z-30 cursor-pointer"
                >
                  <div
                    className="w-2.5 h-3.5 rounded-b-sm shadow"
                    style={{ backgroundColor: m.color }}
                  />
                </div>
              ))}
            </div>

            {/* TITLES TRACK (T1) */}
            <div
              className="h-10 border-b border-[#1c202c] relative bg-[#0e1118]"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelection(null);
              }}
            >
              {project.titles.map((t) => {
                const isSelected = selection?.kind === 'title' && selection.id === t.id;
                const left = t.start * zoom;
                const width = Math.max(16, (t.end - t.start) * zoom);
                return (
                  <div
                    key={t.id}
                    style={{ left, width }}
                    onMouseDown={(e) => {
                      if (activeTool === 'hand') return;
                      e.stopPropagation();
                      if (activeTool === 'blade') {
                        splitAtTime(clientXToTime(e.clientX), { kind: 'title', id: t.id });
                        return;
                      }
                      setSelection({ kind: 'title', id: t.id });
                      beginTransaction();
                      setDragAction({
                        type: 'move-title',
                        id: t.id,
                        startX: e.clientX,
                        origStart: t.start,
                        origEnd: t.end,
                      });
                    }}
                    className={`absolute top-1 bottom-1 rounded-md px-2 flex items-center overflow-hidden cursor-grab active:cursor-grabbing transition-shadow ${
                      isSelected
                        ? 'bg-violet-600/85 ring-2 ring-amber-400 text-white z-10'
                        : 'bg-violet-900/70 hover:bg-violet-800/80 border border-violet-500/45 text-violet-100'
                    }`}
                  >
                    <Type className="w-3 h-3 shrink-0 mr-1.5 opacity-80" />
                    <span className="text-[11px] font-medium truncate">{t.text || 'Title'}</span>

                    {/* Left/Right Trim Handles */}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'title', id: t.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-title-left',
                          id: t.id,
                          startX: e.clientX,
                          origStart: t.start,
                          origEnd: t.end,
                        });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                    />
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'title', id: t.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-title-right',
                          id: t.id,
                          startX: e.clientX,
                          origStart: t.start,
                          origEnd: t.end,
                        });
                      }}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* OVERLAY / B-ROLL TRACK (V2) */}
            <div
              className={`h-12 border-b border-[#1c202c] relative transition-colors ${
                dropTrackHighlight === 'ov1' ? 'bg-cyan-500/12' : 'bg-[#0d1017]'
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTrackHighlight('ov1');
              }}
              onDragLeave={() => setDropTrackHighlight(null)}
              onDrop={(e) => void handleTrackDrop(e, 'ov1')}
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelection(null);
              }}
            >
              {(project.overlays ?? []).map((ov) => {
                const m = mediaMap.get(ov.mediaId);
                const dur = getClipDuration(ov);
                const left = ov.start * zoom;
                const width = Math.max(18, dur * zoom);
                const isSelected = selection?.kind === 'overlay' && selection.id === ov.id;
                return (
                  <div
                    key={ov.id}
                    style={{ left, width }}
                    onMouseDown={(e) => {
                      if (activeTool === 'hand') return;
                      e.stopPropagation();
                      if (activeTool === 'blade') {
                        splitAtTime(clientXToTime(e.clientX), { kind: 'overlay', id: ov.id });
                        return;
                      }
                      setSelection({ kind: 'overlay', id: ov.id });
                      beginTransaction();
                      setDragAction({
                        type: 'move-overlay',
                        id: ov.id,
                        startX: e.clientX,
                        origStart: ov.start,
                        origIn: ov.in,
                        origOut: ov.out,
                        maxDur: m?.duration ?? null,
                        isImage: m?.type === 'image',
                        speed: getClipSpeed(ov),
                      });
                    }}
                    className={`absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                      isSelected
                        ? 'ring-2 ring-amber-400 bg-cyan-800/80 z-10'
                        : 'bg-cyan-950/85 border border-cyan-500/45 hover:border-cyan-400'
                    }`}
                  >
                    <img
                      src={getMediaThumbnailUrl(ov.mediaId)}
                      alt=""
                      className="absolute inset-0 w-full h-full object-cover opacity-40 pointer-events-none"
                    />
                    <div className="relative z-10 px-2 py-0.5 text-[11px] font-medium text-cyan-100 truncate">
                      {m?.name ?? 'Overlay'}
                    </div>
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'overlay', id: ov.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-overlay-left',
                          id: ov.id,
                          startX: e.clientX,
                          origStart: ov.start,
                          origIn: ov.in,
                          origOut: ov.out,
                          maxDur: m?.duration ?? null,
                          isImage: m?.type === 'image',
                          speed: getClipSpeed(ov),
                        });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60 z-20"
                    />
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'overlay', id: ov.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-overlay-right',
                          id: ov.id,
                          startX: e.clientX,
                          origStart: ov.start,
                          origIn: ov.in,
                          origOut: ov.out,
                          maxDur: m?.duration ?? null,
                          isImage: m?.type === 'image',
                          speed: getClipSpeed(ov),
                        });
                      }}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60 z-20"
                    />
                  </div>
                );
              })}
            </div>

            {/* MAIN VIDEO TRACK (V1) */}
            <div
              className={`h-[74px] border-b border-[#1c202c] relative transition-colors ${
                dropTrackHighlight === 'v1' ? 'bg-sky-500/12' : 'bg-[#10141e]'
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDropTrackHighlight('v1');
              }}
              onDragLeave={() => setDropTrackHighlight(null)}
              onDrop={(e) => void handleTrackDrop(e, 'v1')}
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelection(null);
              }}
            >
              {project.clips.length === 0 && (
                <div className="absolute inset-0 flex items-center pl-6 pointer-events-none text-xs text-slate-600">
                  Drag video or image clips here to build your timeline
                </div>
              )}

              {project.clips.map((clip) => {
                const m = mediaMap.get(clip.mediaId);
                const dur = getClipDuration(clip);
                const left = clip.start * zoom;
                const width = Math.max(18, dur * zoom);
                const isSelected = selection?.kind === 'clip' && selection.id === clip.id;
                const fadeInPx = Math.min(width / 2, (clip.fadeIn ?? 0) * zoom);
                const fadeOutPx = Math.min(width / 2, (clip.fadeOut ?? 0) * zoom);

                return (
                  <div
                    key={clip.id}
                    style={{ left, width }}
                    onMouseDown={(e) => {
                      if (activeTool === 'hand') return;
                      e.stopPropagation();
                      if (activeTool === 'blade') {
                        splitAtTime(clientXToTime(e.clientX), { kind: 'clip', id: clip.id });
                        return;
                      }
                      setSelection({ kind: 'clip', id: clip.id });
                      beginTransaction();
                      setDragAction({
                        type: 'move-clip',
                        id: clip.id,
                        startX: e.clientX,
                        origStart: clip.start,
                        dur,
                      });
                    }}
                    className={`absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing select-none ${
                      isSelected
                        ? 'ring-2 ring-amber-400 bg-sky-900/80 z-10 shadow-lg'
                        : 'bg-[#192842] border border-sky-500/45 hover:border-sky-400'
                    }`}
                  >
                    {/* Filmstrip Thumbnails Background */}
                    <div
                      className="absolute inset-x-0 top-0 bottom-4 opacity-70 pointer-events-none"
                      style={{
                        backgroundImage: `url(${getMediaFilmstripUrl(clip.mediaId)})`,
                        backgroundRepeat: 'repeat-x',
                        backgroundSize: 'auto 100%',
                        backgroundPosition: 'left center',
                      }}
                    />

                    {/* Inline Audio Waveform strip at bottom of video clip */}
                    {m?.hasAudio && !clip.muted && (
                      <div className="absolute inset-x-0 bottom-0 h-5 bg-[#0a1322]/85 border-t border-sky-400/20">
                        <WaveformBars
                          waveform={waveforms[clip.mediaId]}
                          inTime={clip.in}
                          outTime={clip.out}
                          widthPx={width}
                          heightPx={20}
                          color="rgba(56, 189, 248, 0.72)"
                        />
                      </div>
                    )}

                    {/* Fade In / Out visual curve overlays */}
                    {fadeInPx > 2 && (
                      <svg
                        className="absolute left-0 top-0 bottom-0 pointer-events-none z-10"
                        width={fadeInPx}
                        height="100%"
                        preserveAspectRatio="none"
                        viewBox="0 0 100 100"
                      >
                        <polygon points="0,0 100,0 0,100" fill="rgba(0,0,0,0.52)" />
                        <line x1="0" y1="100" x2="100" y2="0" stroke="#fbbf24" strokeWidth="2.5" />
                      </svg>
                    )}
                    {fadeOutPx > 2 && (
                      <svg
                        className="absolute right-0 top-0 bottom-0 pointer-events-none z-10"
                        width={fadeOutPx}
                        height="100%"
                        preserveAspectRatio="none"
                        viewBox="0 0 100 100"
                      >
                        <polygon points="0,0 100,0 100,100" fill="rgba(0,0,0,0.52)" />
                        <line x1="0" y1="0" x2="100" y2="100" stroke="#fbbf24" strokeWidth="2.5" />
                      </svg>
                    )}

                    {/* Clip Name & Badges */}
                    <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 pointer-events-none">
                      <div className="flex items-center gap-1 min-w-0">
                        {clip.transitionIn && clip.transitionIn.type !== 'none' && (
                          <span className="px-1 rounded bg-amber-500/90 text-slate-950 text-[9px] font-semibold shrink-0">
                            {clip.transitionIn.type}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-white drop-shadow truncate">
                          {m?.name ?? 'Clip'}
                        </span>
                      </div>
                      {Math.abs(getClipSpeed(clip) - 1) > 0.01 && (
                        <span className="px-1 rounded bg-black/65 text-amber-300 text-[9px] tabular-nums shrink-0">
                          {getClipSpeed(clip)}x
                        </span>
                      )}
                    </div>

                    {/* Draggable Fade Corner Handles */}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'clip', id: clip.id });
                        beginTransaction();
                        setDragAction({
                          type: 'fade-clip-in',
                          id: clip.id,
                          startX: e.clientX,
                          origFade: clip.fadeIn ?? 0,
                          dur,
                        });
                      }}
                      style={{ left: Math.max(4, fadeInPx) }}
                      title="Drag horizontally to adjust Fade In"
                      className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-black absolute top-1 -translate-x-1/2 opacity-0 hover:opacity-100 cursor-ew-resize z-30 transition-opacity"
                    />
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'clip', id: clip.id });
                        beginTransaction();
                        setDragAction({
                          type: 'fade-clip-out',
                          id: clip.id,
                          startX: e.clientX,
                          origFade: clip.fadeOut ?? 0,
                          dur,
                        });
                      }}
                      style={{ right: Math.max(4, fadeOutPx) }}
                      title="Drag horizontally to adjust Fade Out"
                      className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-black absolute top-1 translate-x-1/2 opacity-0 hover:opacity-100 cursor-ew-resize z-30 transition-opacity"
                    />

                    {/* Left & Right Trim Handles */}
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'clip', id: clip.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-clip-left',
                          id: clip.id,
                          startX: e.clientX,
                          origStart: clip.start,
                          origIn: clip.in,
                          origOut: clip.out,
                          maxDur: m?.duration ?? null,
                          isImage: m?.type === 'image',
                          speed: getClipSpeed(clip),
                        });
                      }}
                      className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/70 z-20"
                    />
                    <div
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setSelection({ kind: 'clip', id: clip.id });
                        beginTransaction();
                        setDragAction({
                          type: 'trim-clip-right',
                          id: clip.id,
                          startX: e.clientX,
                          origStart: clip.start,
                          origIn: clip.in,
                          origOut: clip.out,
                          maxDur: m?.duration ?? null,
                          isImage: m?.type === 'image',
                          speed: getClipSpeed(clip),
                        });
                      }}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/70 z-20"
                    />
                  </div>
                );
              })}
            </div>

            {/* AUDIO TRACKS (A1, A2, ...) */}
            {Array.from({ length: audioLaneCount }, (_, laneIdx) => {
              const laneKey = `audio-${laneIdx}`;
              const laneClips = project.audio.filter((a) => (a.track ?? 0) === laneIdx);
              return (
                <div
                  key={laneKey}
                  className={`h-14 border-b border-[#1c202c] relative transition-colors ${
                    dropTrackHighlight === laneKey ? 'bg-emerald-500/12' : 'bg-[#0c1015]'
                  }`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTrackHighlight(laneKey);
                  }}
                  onDragLeave={() => setDropTrackHighlight(null)}
                  onDrop={(e) => void handleTrackDrop(e, { audioLane: laneIdx })}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setSelection(null);
                  }}
                >
                  {laneClips.map((a) => {
                    const m = mediaMap.get(a.mediaId);
                    const dur = getClipDuration(a);
                    const left = a.start * zoom;
                    const width = Math.max(18, dur * zoom);
                    const isSelected = selection?.kind === 'audio' && selection.id === a.id;
                    const fadeInPx = Math.min(width / 2, (a.fadeIn ?? 0) * zoom);
                    const fadeOutPx = Math.min(width / 2, (a.fadeOut ?? 0) * zoom);
                    const volPct = Math.round(a.volume * 100);

                    return (
                      <div
                        key={a.id}
                        style={{ left, width }}
                        onMouseDown={(e) => {
                          if (activeTool === 'hand') return;
                          e.stopPropagation();
                          if (activeTool === 'blade') {
                            splitAtTime(clientXToTime(e.clientX), { kind: 'audio', id: a.id });
                            return;
                          }
                          setSelection({ kind: 'audio', id: a.id });
                          beginTransaction();
                          setDragAction({
                            type: 'move-audio',
                            id: a.id,
                            startX: e.clientX,
                            origStart: a.start,
                            dur,
                          });
                        }}
                        className={`absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                          isSelected
                            ? 'ring-2 ring-amber-400 bg-emerald-900/80 z-10'
                            : 'bg-emerald-950/85 border border-emerald-500/45 hover:border-emerald-400'
                        }`}
                      >
                        {/* Audio Waveform */}
                        <div className="absolute inset-0 pt-3 opacity-90">
                          <WaveformBars
                            waveform={waveforms[a.mediaId]}
                            inTime={a.in}
                            outTime={a.out}
                            widthPx={width}
                            heightPx={36}
                            color={a.muted ? 'rgba(148,163,184,0.35)' : 'rgba(52, 211, 153, 0.78)'}
                          />
                        </div>

                        {/* Fade In/Out Curves */}
                        {fadeInPx > 2 && (
                          <svg
                            className="absolute left-0 top-0 bottom-0 pointer-events-none z-10"
                            width={fadeInPx}
                            height="100%"
                            preserveAspectRatio="none"
                            viewBox="0 0 100 100"
                          >
                            <polygon points="0,0 100,0 0,100" fill="rgba(0,0,0,0.45)" />
                            <line x1="0" y1="100" x2="100" y2="0" stroke="#34d399" strokeWidth="2.5" />
                          </svg>
                        )}
                        {fadeOutPx > 2 && (
                          <svg
                            className="absolute right-0 top-0 bottom-0 pointer-events-none z-10"
                            width={fadeOutPx}
                            height="100%"
                            preserveAspectRatio="none"
                            viewBox="0 0 100 100"
                          >
                            <polygon points="0,0 100,0 100,100" fill="rgba(0,0,0,0.45)" />
                            <line x1="0" y1="0" x2="100" y2="100" stroke="#34d399" strokeWidth="2.5" />
                          </svg>
                        )}

                        <div className="relative z-10 px-2 pt-0.5 flex items-center justify-between gap-1 pointer-events-none">
                          <span className="text-[11px] font-medium text-emerald-100 truncate">
                            {m?.name ?? 'Audio'}
                          </span>
                          <span className="text-[10px] text-emerald-300/90 tabular-nums shrink-0">
                            {a.muted ? 'Muted' : `${volPct}%`}
                          </span>
                        </div>

                        {/* Fade handles */}
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ kind: 'audio', id: a.id });
                            beginTransaction();
                            setDragAction({
                              type: 'fade-audio-in',
                              id: a.id,
                              startX: e.clientX,
                              origFade: a.fadeIn ?? 0,
                              dur,
                            });
                          }}
                          style={{ left: Math.max(4, fadeInPx) }}
                          className="w-2.5 h-2.5 rounded-full bg-emerald-400 border border-black absolute top-1 -translate-x-1/2 opacity-0 hover:opacity-100 cursor-ew-resize z-30"
                        />
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ kind: 'audio', id: a.id });
                            beginTransaction();
                            setDragAction({
                              type: 'fade-audio-out',
                              id: a.id,
                              startX: e.clientX,
                              origFade: a.fadeOut ?? 0,
                              dur,
                            });
                          }}
                          style={{ right: Math.max(4, fadeOutPx) }}
                          className="w-2.5 h-2.5 rounded-full bg-emerald-400 border border-black absolute top-1 translate-x-1/2 opacity-0 hover:opacity-100 cursor-ew-resize z-30"
                        />

                        {/* Left/Right Trim Handles */}
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ kind: 'audio', id: a.id });
                            beginTransaction();
                            setDragAction({
                              type: 'trim-audio-left',
                              id: a.id,
                              startX: e.clientX,
                              origStart: a.start,
                              origIn: a.in,
                              origOut: a.out,
                              maxDur: m?.duration ?? a.out,
                              speed: getClipSpeed(a),
                            });
                          }}
                          className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/70 z-20"
                        />
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelection({ kind: 'audio', id: a.id });
                            beginTransaction();
                            setDragAction({
                              type: 'trim-audio-right',
                              id: a.id,
                              startX: e.clientX,
                              origStart: a.start,
                              origIn: a.in,
                              origOut: a.out,
                              maxDur: m?.duration ?? a.out,
                              speed: getClipSpeed(a),
                            });
                          }}
                          className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/70 z-20"
                        />
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Magnetic Snap Line */}
            {snapLineTime !== null && (
              <div
                style={{ left: snapLineTime * zoom }}
                className="absolute top-0 bottom-0 w-px bg-cyan-400/90 pointer-events-none z-30"
              />
            )}

            {/* PLAYHEAD */}
            <div
              style={{ left: currentTime * zoom }}
              className="absolute top-0 bottom-0 z-30 pointer-events-none"
            >
              <div className="w-3 h-3.5 -ml-[6px] bg-amber-400 rounded-b-sm shadow-[0_0_8px_rgba(245,158,11,0.7)]" />
              <div className="w-[1.5px] -ml-[0.75px] bg-amber-400 absolute top-3.5 bottom-0 shadow-[0_0_6px_rgba(245,158,11,0.5)]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function TrackMuteSolo({
  trackKey,
  muted,
  solo,
  onMute,
  onSolo,
}: {
  trackKey: string;
  muted: boolean;
  solo: boolean;
  onMute: () => void;
  onSolo: () => void;
}) {
  return (
    <div className="flex items-center gap-1" data-track={trackKey}>
      <button
        type="button"
        onClick={onMute}
        className={`w-5 h-5 rounded text-[10px] font-semibold cursor-pointer ${
          muted
            ? 'bg-rose-500/80 text-white'
            : 'bg-[#1a1e29] text-slate-400 hover:text-white'
        }`}
        title="Mute track in preview"
      >
        M
      </button>
      <button
        type="button"
        onClick={onSolo}
        className={`w-5 h-5 rounded text-[10px] font-semibold cursor-pointer ${
          solo
            ? 'bg-amber-500 text-slate-950'
            : 'bg-[#1a1e29] text-slate-400 hover:text-white'
        }`}
        title="Solo track in preview"
      >
        S
      </button>
    </div>
  );
}

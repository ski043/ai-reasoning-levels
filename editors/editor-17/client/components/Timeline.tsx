import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Copy,
  Eye,
  EyeOff,
  Film,
  Layers,
  Magnet,
  Maximize,
  MousePointer2,
  Music,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatShortDuration,
  getClipEnd,
  getClipSpeed,
  getClipTimelineDuration,
  getProjectDuration,
  roundTime,
} from '../../shared/time.ts';
import type {
  AudioClipItem,
  ClipItem,
  OverlayClipItem,
  TitleItem,
  TransitionType,
  WaveformData,
} from '../../shared/types.ts';
import { getMediaFilmstripUrl, getMediaThumbnailUrl } from '../api.ts';
import {
  placeOrReorderV1Clips,
  type SelectionTarget,
  useEditorStore,
} from '../store/editorStore.ts';
import { playbackClock } from '../store/playbackClock.ts';

const HEADER_WIDTH = 138;
const RULER_HEIGHT = 28;
const TITLE_TRACK_H = 34;
const V2_TRACK_H = 48;
const V1_TRACK_H = 72;
const AUDIO_TRACK_H = 54;

/** Crisp peak-waveform Canvas component sliced cleanly to clip [in, out] and scaled by volume */
const WaveformCanvas: React.FC<{
  waveform?: WaveformData;
  clipIn: number;
  clipOut: number;
  volume: number;
  widthPx: number;
  heightPx: number;
  color: string;
}> = React.memo(({ waveform, clipIn, clipOut, volume, widthPx, heightPx, color }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const w = Math.max(4, Math.min(4096, Math.ceil(widthPx)));
    const h = Math.max(8, Math.ceil(heightPx));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    if (!waveform || waveform.peaks.length === 0 || waveform.duration <= 0) return;

    const peaks = waveform.peaks;
    const totalDur = waveform.duration;
    const startFrac = Math.max(0, Math.min(1, clipIn / totalDur));
    const endFrac = Math.max(startFrac, Math.min(1, clipOut / totalDur));
    const volScale = Math.max(0, Math.min(1.5, volume));

    ctx.fillStyle = color;
    const barStep = 2;
    const midY = h / 2;

    for (let x = 0; x < w; x += barStep) {
      const f0 = startFrac + (x / w) * (endFrac - startFrac);
      const f1 = startFrac + ((x + barStep) / w) * (endFrac - startFrac);
      const i0 = Math.floor(f0 * peaks.length);
      const i1 = Math.max(i0 + 1, Math.ceil(f1 * peaks.length));
      let peak = 0;
      for (let i = i0; i < Math.min(peaks.length, i1); i++) {
        if (peaks[i] > peak) peak = peaks[i];
      }
      const shaped = peak > 0 ? Math.pow(Math.min(1, peak), 0.72) : 0;
      const barH = Math.max(1.5, Math.min(h - 2, shaped * volScale * (h - 2)));
      ctx.fillRect(x, midY - barH / 2, 1.5, barH);
    }
  }, [waveform, clipIn, clipOut, volume, widthPx, heightPx, color]);

  return <canvas ref={ref} className="w-full h-full block pointer-events-none" />;
});

/** Repeating accurate filmstrip thumbnails across clip [in, out] */
const FilmstripStrip: React.FC<{
  mediaId: string;
  mediaType: 'video' | 'image';
  clipIn: number;
  clipOut: number;
  widthPx: number;
  heightPx: number;
}> = React.memo(({ mediaId, mediaType, clipIn, clipOut, widthPx, heightPx }) => {
  const meta = useEditorStore((s) => s.filmstrips[mediaId]);
  const ensureFilmstrip = useEditorStore((s) => s.ensureFilmstrip);

  useEffect(() => {
    if (mediaType === 'video' && !meta) {
      ensureFilmstrip(mediaId);
    }
  }, [mediaId, mediaType, meta, ensureFilmstrip]);

  const tileW = Math.max(48, Math.round(heightPx * (16 / 9)));
  const tileCount = Math.max(1, Math.min(60, Math.ceil(widthPx / tileW)));

  if (mediaType === 'image') {
    return (
      <div
        className="absolute inset-0 flex overflow-hidden opacity-80 pointer-events-none"
        style={{
          backgroundImage: `url(${getMediaThumbnailUrl(mediaId)})`,
          backgroundRepeat: 'repeat-x',
          backgroundSize: `auto ${heightPx}px`,
        }}
      />
    );
  }

  if (!meta) {
    return (
      <div
        className="absolute inset-0 opacity-45 pointer-events-none bg-cover bg-center"
        style={{ backgroundImage: `url(${getMediaThumbnailUrl(mediaId)})` }}
      />
    );
  }

  const url = getMediaFilmstripUrl(mediaId);
  return (
    <div className="absolute inset-0 flex overflow-hidden opacity-80 pointer-events-none">
      {Array.from({ length: tileCount }).map((_, idx) => {
        const frac = (idx + 0.5) / tileCount;
        const t = clipIn + frac * (clipOut - clipIn);
        const frameIdx = Math.max(
          0,
          Math.min(meta.count - 1, Math.floor((t / Math.max(0.01, meta.duration)) * meta.count))
        );
        const posPct = meta.count > 1 ? (frameIdx / (meta.count - 1)) * 100 : 0;
        return (
          <div
            key={idx}
            className="h-full shrink-0 bg-no-repeat"
            style={{
              width: `${100 / tileCount}%`,
              backgroundImage: `url(${url})`,
              backgroundSize: `${meta.count * 100}% 100%`,
              backgroundPosition: `${posPct}% 0%`,
            }}
          />
        );
      })}
    </div>
  );
});

/** Translucent diagonal SVG overlay showing Fade In & Fade Out duration cleanly */
const FadeOverlay: React.FC<{ fadeInPx: number; fadeOutPx: number }> = ({ fadeInPx, fadeOutPx }) => (
  <>
    {fadeInPx > 2 && (
      <svg
        className="absolute left-0 top-0 bottom-0 pointer-events-none"
        style={{ width: fadeInPx, height: '100%' }}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <polygon points="0,0 100,0 0,100" fill="rgba(0,0,0,0.52)" />
        <line x1="0" y1="100" x2="100" y2="0" stroke="rgba(251,191,36,0.75)" strokeWidth="2.5" />
      </svg>
    )}
    {fadeOutPx > 2 && (
      <svg
        className="absolute right-0 top-0 bottom-0 pointer-events-none"
        style={{ width: fadeOutPx, height: '100%' }}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <polygon points="0,0 100,0 100,100" fill="rgba(0,0,0,0.52)" />
        <line x1="0" y1="0" x2="100" y2="100" stroke="rgba(251,191,36,0.75)" strokeWidth="2.5" />
      </svg>
    )}
  </>
);

interface DragOperation {
  kind: 'clip' | 'overlay' | 'audio' | 'title';
  mode: 'move' | 'trim-left' | 'trim-right' | 'fade-in' | 'fade-out';
  id: string;
  startClientX: number;
  startClientY: number;
  origStart: number;
  origIn: number;
  origOut: number;
  origEnd: number;
  origFadeIn: number;
  origFadeOut: number;
  origTrack: number;
  speed: number;
  mediaDuration: number | null;
  isImage: boolean;
  /** V1 clamp boundaries while trimming */
  minStartClamp: number;
  maxEndClamp: number;
}

export const Timeline: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const mediaById = useEditorStore((s) => s.mediaById);
  const waveforms = useEditorStore((s) => s.waveforms);
  const selection = useEditorStore((s) => s.selection);
  const tool = useEditorStore((s) => s.tool);
  const snapping = useEditorStore((s) => s.snapping);
  const rippleMode = useEditorStore((s) => s.rippleMode);
  const zoomPxPerSec = useEditorStore((s) => s.zoomPxPerSec);

  const setSelection = useEditorStore((s) => s.setSelection);
  const setTool = useEditorStore((s) => s.setTool);
  const setSnapping = useEditorStore((s) => s.setSnapping);
  const setRippleMode = useEditorStore((s) => s.setRippleMode);
  const setZoomPxPerSec = useEditorStore((s) => s.setZoomPxPerSec);
  const beginGesture = useEditorStore((s) => s.beginGesture);
  const mutateGesture = useEditorStore((s) => s.mutateGesture);
  const endGesture = useEditorStore((s) => s.endGesture);
  const splitAtTime = useEditorStore((s) => s.splitAtTime);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const duplicateSelected = useEditorStore((s) => s.duplicateSelected);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const addTitleFromPreset = useEditorStore((s) => s.addTitleFromPreset);
  const applyTransitionToClip = useEditorStore((s) => s.applyTransitionToClip);
  const addMarker = useEditorStore((s) => s.addMarker);
  const updateTrackState = useEditorStore((s) => s.updateTrackState);
  const uploadFiles = useEditorStore((s) => s.uploadFiles);
  const ensureWaveform = useEditorStore((s) => s.ensureWaveform);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const playheadLineRef = useRef<HTMLDivElement>(null);
  const rulerPlayheadRef = useRef<HTMLDivElement>(null);
  const dragOpRef = useRef<DragOperation | null>(null);
  const scrubbingRef = useRef(false);

  const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
  const [dragHoverTrack, setDragHoverTrack] = useState<string | null>(null);

  const totalDuration = project ? getProjectDuration(project) : 0;
  const timelineSpanSec = Math.max(30, totalDuration + 15);
  const timelineWidthPx = Math.ceil(timelineSpanSec * zoomPxPerSec);

  // Compute dynamic track counts for Titles and Audio
  const titleLaneCount = useMemo(() => {
    if (!project) return 1;
    const maxTrack = project.titles.reduce((m, t) => Math.max(m, t.track ?? 0), 0);
    return Math.max(1, maxTrack + 1);
  }, [project]);

  const audioLaneCount = useMemo(() => {
    if (!project) return 2;
    const maxTrack = project.audio.reduce((m, a) => Math.max(m, a.track ?? 0), 0);
    return Math.max(2, maxTrack + 2);
  }, [project]);

  // Direct DOM playhead update at 60fps (zero React re-renders during playback!)
  useEffect(() => {
    const positionPlayhead = (t: number) => {
      const px = t * useEditorStore.getState().zoomPxPerSec;
      if (playheadLineRef.current) {
        playheadLineRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
      }
      if (rulerPlayheadRef.current) {
        rulerPlayheadRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
      }
    };
    positionPlayhead(playbackClock.getTime());
    return playbackClock.subscribeTime(positionPlayhead);
  }, [zoomPxPerSec]);

  // Ensure waveforms are fetched for all audible clips in the timeline
  useEffect(() => {
    if (!project) return;
    for (const c of project.clips) {
      const m = mediaById.get(c.mediaId);
      if (m?.hasAudio && !waveforms[m.id]) ensureWaveform(m.id);
    }
    for (const a of project.audio) {
      const m = mediaById.get(a.mediaId);
      if (m?.hasAudio && !waveforms[m.id]) ensureWaveform(m.id);
    }
  }, [project, mediaById, waveforms, ensureWaveform]);

  // Collect magnetic snap points across entire timeline
  const collectSnapPoints = (excludeId?: string): number[] => {
    const proj = useEditorStore.getState().project;
    if (!proj) return [0];
    const pts = new Set<number>([0, playbackClock.getTime()]);
    for (const c of proj.clips) {
      if (c.id === excludeId) continue;
      pts.add(c.start);
      pts.add(getClipEnd(c));
    }
    for (const o of proj.overlays ?? []) {
      if (o.id === excludeId) continue;
      pts.add(o.start);
      pts.add(getClipEnd(o));
    }
    for (const a of proj.audio) {
      if (a.id === excludeId) continue;
      pts.add(a.start);
      pts.add(getClipEnd(a));
    }
    for (const t of proj.titles) {
      if (t.id === excludeId) continue;
      pts.add(t.start);
      pts.add(t.end);
    }
    for (const m of proj.markers ?? []) {
      pts.add(m.time);
    }
    return Array.from(pts);
  };

  const snapTime = (rawTime: number, excludeId?: string): { time: number; snappedTo: number | null } => {
    if (!useEditorStore.getState().snapping) {
      return { time: Math.max(0, roundTime(rawTime)), snappedTo: null };
    }
    const pxPerSec = useEditorStore.getState().zoomPxPerSec;
    const thresholdSec = 10 / Math.max(10, pxPerSec);
    const points = collectSnapPoints(excludeId);
    let bestTime = rawTime;
    let bestDist = thresholdSec;
    let snapped: number | null = null;
    for (const pt of points) {
      const d = Math.abs(pt - rawTime);
      if (d < bestDist) {
        bestDist = d;
        bestTime = pt;
        snapped = pt;
      }
    }
    return { time: Math.max(0, roundTime(bestTime)), snappedTo: snapped };
  };

  // Convert mouse clientX inside timeline track area to exact timeline seconds
  const clientXToTime = (clientX: number): number => {
    const sc = scrollContainerRef.current;
    if (!sc) return 0;
    const rect = sc.getBoundingClientRect();
    const xInContent = clientX - rect.left + sc.scrollLeft - HEADER_WIDTH;
    return Math.max(0, xInContent / useEditorStore.getState().zoomPxPerSec);
  };

  // Ruler scrubbing
  const startScrub = (e: React.MouseEvent) => {
    e.preventDefault();
    scrubbingRef.current = true;
    playbackClock.pause();
    playbackClock.seek(clientXToTime(e.clientX));
  };

  // Global mousemove / mouseup for ruler scrubbing & clip move/trim/fade drags
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (scrubbingRef.current) {
        playbackClock.seek(clientXToTime(e.clientX));
        return;
      }

      const op = dragOpRef.current;
      if (!op) return;
      const pxPerSec = useEditorStore.getState().zoomPxPerSec;
      const dxSec = (e.clientX - op.startClientX) / pxPerSec;
      const dyPx = e.clientY - op.startClientY;

      if (op.kind === 'clip') {
        if (op.mode === 'move') {
          const rawStart = Math.max(0, op.origStart + dxSec);
          const dur = (op.origOut - op.origIn) / op.speed;
          const snapL = snapTime(rawStart, op.id);
          const snapR = snapTime(rawStart + dur, op.id);
          let targetStart = rawStart;
          let guide: number | null = null;
          if (snapL.snappedTo !== null) {
            targetStart = snapL.time;
            guide = snapL.snappedTo;
          } else if (snapR.snappedTo !== null) {
            targetStart = Math.max(0, roundTime(snapR.time - dur));
            guide = snapR.snappedTo;
          }
          setSnapLineTime(guide);
          mutateGesture((p) => {
            const curr = p.clips.find((c) => c.id === op.id);
            if (!curr) return;
            p.clips = placeOrReorderV1Clips(p.clips, curr, targetStart);
          });
        } else if (op.mode === 'trim-left') {
          const origEnd = op.origStart + (op.origOut - op.origIn) / op.speed;
          const minDur = 0.08;
          let newStart = Math.max(op.minStartClamp, Math.min(origEnd - minDur, op.origStart + dxSec));
          const snapped = snapTime(newStart, op.id);
          if (snapped.snappedTo !== null && snapped.time >= op.minStartClamp && snapped.time <= origEnd - minDur) {
            newStart = snapped.time;
            setSnapLineTime(snapped.snappedTo);
          } else {
            setSnapLineTime(null);
          }

          if (op.isImage) {
            const newDur = roundTime(origEnd - newStart);
            mutateGesture((p) => {
              const c = p.clips.find((x) => x.id === op.id);
              if (!c) return;
              c.start = roundTime(newStart);
              c.in = 0;
              c.out = Math.max(minDur, roundTime(newDur * op.speed));
            });
          } else {
            const deltaTimeline = newStart - op.origStart;
            const proposedIn = op.origIn + deltaTimeline * op.speed;
            const clampedIn = Math.max(0, Math.min(op.origOut - minDur * op.speed, proposedIn));
            const actualStart = roundTime(op.origStart + (clampedIn - op.origIn) / op.speed);
            mutateGesture((p) => {
              const c = p.clips.find((x) => x.id === op.id);
              if (!c) return;
              c.start = Math.max(op.minStartClamp, actualStart);
              c.in = roundTime(clampedIn);
            });
          }
        } else if (op.mode === 'trim-right') {
          const minDur = 0.08;
          const origEnd = op.origStart + (op.origOut - op.origIn) / op.speed;
          let newEnd = Math.max(op.origStart + minDur, Math.min(op.maxEndClamp, origEnd + dxSec));
          const snapped = snapTime(newEnd, op.id);
          if (snapped.snappedTo !== null && snapped.time >= op.origStart + minDur && snapped.time <= op.maxEndClamp) {
            newEnd = snapped.time;
            setSnapLineTime(snapped.snappedTo);
          } else {
            setSnapLineTime(null);
          }
          const newTimelineDur = newEnd - op.origStart;
          const maxOut = op.isImage ? 3600 : op.mediaDuration ?? 3600;
          const newOut = Math.max(
            op.origIn + minDur * op.speed,
            Math.min(maxOut, op.origIn + newTimelineDur * op.speed)
          );
          mutateGesture((p) => {
            const c = p.clips.find((x) => x.id === op.id);
            if (!c) return;
            c.out = roundTime(newOut);
          });
        } else if (op.mode === 'fade-in') {
          const dur = (op.origOut - op.origIn) / op.speed;
          const next = Math.max(0, Math.min(dur, op.origFadeIn + dxSec));
          mutateGesture((p) => {
            const c = p.clips.find((x) => x.id === op.id);
            if (c) c.fadeIn = roundTime(next);
          });
        } else if (op.mode === 'fade-out') {
          const dur = (op.origOut - op.origIn) / op.speed;
          const next = Math.max(0, Math.min(dur, op.origFadeOut - dxSec));
          mutateGesture((p) => {
            const c = p.clips.find((x) => x.id === op.id);
            if (c) c.fadeOut = roundTime(next);
          });
        }
        return;
      }

      if (op.kind === 'overlay') {
        const dur = (op.origOut - op.origIn) / op.speed;
        if (op.mode === 'move') {
          const rawStart = Math.max(0, op.origStart + dxSec);
          const snapped = snapTime(rawStart, op.id);
          setSnapLineTime(snapped.snappedTo);
          mutateGesture((p) => {
            const o = (p.overlays ?? []).find((x) => x.id === op.id);
            if (o) o.start = snapped.time;
          });
        } else if (op.mode === 'trim-left') {
          const origEnd = op.origStart + dur;
          const newStart = Math.max(0, Math.min(origEnd - 0.08, op.origStart + dxSec));
          if (op.isImage) {
            mutateGesture((p) => {
              const o = (p.overlays ?? []).find((x) => x.id === op.id);
              if (!o) return;
              o.start = roundTime(newStart);
              o.in = 0;
              o.out = roundTime((origEnd - newStart) * op.speed);
            });
          } else {
            const clampedIn = Math.max(
              0,
              Math.min(op.origOut - 0.08 * op.speed, op.origIn + (newStart - op.origStart) * op.speed)
            );
            mutateGesture((p) => {
              const o = (p.overlays ?? []).find((x) => x.id === op.id);
              if (!o) return;
              o.start = roundTime(op.origStart + (clampedIn - op.origIn) / op.speed);
              o.in = roundTime(clampedIn);
            });
          }
        } else if (op.mode === 'trim-right') {
          const origEnd = op.origStart + dur;
          const newEnd = Math.max(op.origStart + 0.08, origEnd + dxSec);
          const maxOut = op.isImage ? 3600 : op.mediaDuration ?? 3600;
          const newOut = Math.max(
            op.origIn + 0.08 * op.speed,
            Math.min(maxOut, op.origIn + (newEnd - op.origStart) * op.speed)
          );
          mutateGesture((p) => {
            const o = (p.overlays ?? []).find((x) => x.id === op.id);
            if (o) o.out = roundTime(newOut);
          });
        } else if (op.mode === 'fade-in') {
          const next = Math.max(0, Math.min(dur, op.origFadeIn + dxSec));
          mutateGesture((p) => {
            const o = (p.overlays ?? []).find((x) => x.id === op.id);
            if (o) o.fadeIn = roundTime(next);
          });
        } else if (op.mode === 'fade-out') {
          const next = Math.max(0, Math.min(dur, op.origFadeOut - dxSec));
          mutateGesture((p) => {
            const o = (p.overlays ?? []).find((x) => x.id === op.id);
            if (o) o.fadeOut = roundTime(next);
          });
        }
        return;
      }

      if (op.kind === 'audio') {
        const dur = (op.origOut - op.origIn) / op.speed;
        if (op.mode === 'move') {
          const rawStart = Math.max(0, op.origStart + dxSec);
          const snapped = snapTime(rawStart, op.id);
          setSnapLineTime(snapped.snappedTo);
          const laneDelta = Math.round(dyPx / AUDIO_TRACK_H);
          const nextTrack = Math.max(0, Math.min(7, op.origTrack + laneDelta));
          mutateGesture((p) => {
            const a = p.audio.find((x) => x.id === op.id);
            if (!a) return;
            a.start = snapped.time;
            a.track = nextTrack;
          });
        } else if (op.mode === 'trim-left') {
          const origEnd = op.origStart + dur;
          const newStart = Math.max(0, Math.min(origEnd - 0.08, op.origStart + dxSec));
          const clampedIn = Math.max(
            0,
            Math.min(op.origOut - 0.08 * op.speed, op.origIn + (newStart - op.origStart) * op.speed)
          );
          mutateGesture((p) => {
            const a = p.audio.find((x) => x.id === op.id);
            if (!a) return;
            a.start = roundTime(op.origStart + (clampedIn - op.origIn) / op.speed);
            a.in = roundTime(clampedIn);
          });
        } else if (op.mode === 'trim-right') {
          const origEnd = op.origStart + dur;
          const newEnd = Math.max(op.origStart + 0.08, origEnd + dxSec);
          const maxOut = op.mediaDuration ?? 3600;
          const newOut = Math.max(
            op.origIn + 0.08 * op.speed,
            Math.min(maxOut, op.origIn + (newEnd - op.origStart) * op.speed)
          );
          mutateGesture((p) => {
            const a = p.audio.find((x) => x.id === op.id);
            if (a) a.out = roundTime(newOut);
          });
        } else if (op.mode === 'fade-in') {
          const next = Math.max(0, Math.min(dur, op.origFadeIn + dxSec));
          mutateGesture((p) => {
            const a = p.audio.find((x) => x.id === op.id);
            if (a) a.fadeIn = roundTime(next);
          });
        } else if (op.mode === 'fade-out') {
          const next = Math.max(0, Math.min(dur, op.origFadeOut - dxSec));
          mutateGesture((p) => {
            const a = p.audio.find((x) => x.id === op.id);
            if (a) a.fadeOut = roundTime(next);
          });
        }
        return;
      }

      if (op.kind === 'title') {
        const dur = op.origEnd - op.origStart;
        if (op.mode === 'move') {
          const rawStart = Math.max(0, op.origStart + dxSec);
          const snapped = snapTime(rawStart, op.id);
          setSnapLineTime(snapped.snappedTo);
          const laneDelta = Math.round(dyPx / TITLE_TRACK_H);
          const nextTrack = Math.max(0, Math.min(4, op.origTrack + laneDelta));
          mutateGesture((p) => {
            const t = p.titles.find((x) => x.id === op.id);
            if (!t) return;
            t.start = snapped.time;
            t.end = roundTime(snapped.time + dur);
            t.track = nextTrack;
          });
        } else if (op.mode === 'trim-left') {
          const rawStart = Math.max(0, Math.min(op.origEnd - 0.1, op.origStart + dxSec));
          const snapped = snapTime(rawStart, op.id);
          setSnapLineTime(snapped.snappedTo);
          mutateGesture((p) => {
            const t = p.titles.find((x) => x.id === op.id);
            if (t) t.start = Math.min(op.origEnd - 0.1, snapped.time);
          });
        } else if (op.mode === 'trim-right') {
          const rawEnd = Math.max(op.origStart + 0.1, op.origEnd + dxSec);
          const snapped = snapTime(rawEnd, op.id);
          setSnapLineTime(snapped.snappedTo);
          mutateGesture((p) => {
            const t = p.titles.find((x) => x.id === op.id);
            if (t) t.end = Math.max(op.origStart + 0.1, snapped.time);
          });
        }
      }
    };

    const onUp = () => {
      if (scrubbingRef.current) {
        scrubbingRef.current = false;
      }
      if (dragOpRef.current) {
        dragOpRef.current = null;
        setSnapLineTime(null);
        endGesture();
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [endGesture, mutateGesture]);

  const startClipDrag = (
    e: React.MouseEvent,
    clip: ClipItem,
    mode: DragOperation['mode']
  ) => {
    e.stopPropagation();
    if (tool === 'blade') {
      const t = clientXToTime(e.clientX);
      splitAtTime(t, { kind: 'clip', id: clip.id });
      return;
    }
    setSelection({ kind: 'clip', id: clip.id });
    if (!project) return;
    const media = mediaById.get(clip.mediaId);
    const sorted = [...project.clips].sort((a, b) => a.start - b.start);
    const idx = sorted.findIndex((c) => c.id === clip.id);
    const prevEnd = idx > 0 ? getClipEnd(sorted[idx - 1]) : 0;
    const nextStart = idx < sorted.length - 1 ? sorted[idx + 1].start : Infinity;

    const label =
      mode === 'move'
        ? 'Move clip'
        : mode === 'fade-in' || mode === 'fade-out'
          ? 'Adjust clip fade'
          : 'Trim clip';
    beginGesture(label);
    dragOpRef.current = {
      kind: 'clip',
      mode,
      id: clip.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: clip.start,
      origIn: clip.in,
      origOut: clip.out,
      origEnd: getClipEnd(clip),
      origFadeIn: clip.fadeIn,
      origFadeOut: clip.fadeOut,
      origTrack: 0,
      speed: getClipSpeed(clip),
      mediaDuration: media?.duration ?? null,
      isImage: media?.type === 'image',
      minStartClamp: prevEnd,
      maxEndClamp: nextStart,
    };
  };

  const startOverlayDrag = (
    e: React.MouseEvent,
    ov: OverlayClipItem,
    mode: DragOperation['mode']
  ) => {
    e.stopPropagation();
    if (tool === 'blade') {
      splitAtTime(clientXToTime(e.clientX), { kind: 'overlay', id: ov.id });
      return;
    }
    setSelection({ kind: 'overlay', id: ov.id });
    const media = mediaById.get(ov.mediaId);
    beginGesture(mode === 'move' ? 'Move overlay' : 'Trim overlay');
    dragOpRef.current = {
      kind: 'overlay',
      mode,
      id: ov.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: ov.start,
      origIn: ov.in,
      origOut: ov.out,
      origEnd: getClipEnd(ov),
      origFadeIn: ov.fadeIn,
      origFadeOut: ov.fadeOut,
      origTrack: ov.track ?? 0,
      speed: getClipSpeed(ov),
      mediaDuration: media?.duration ?? null,
      isImage: media?.type === 'image',
      minStartClamp: 0,
      maxEndClamp: Infinity,
    };
  };

  const startAudioDrag = (
    e: React.MouseEvent,
    audio: AudioClipItem,
    mode: DragOperation['mode']
  ) => {
    e.stopPropagation();
    if (tool === 'blade') {
      splitAtTime(clientXToTime(e.clientX), { kind: 'audio', id: audio.id });
      return;
    }
    setSelection({ kind: 'audio', id: audio.id });
    const media = mediaById.get(audio.mediaId);
    beginGesture(mode === 'move' ? 'Move audio' : mode.startsWith('fade') ? 'Adjust audio fade' : 'Trim audio');
    dragOpRef.current = {
      kind: 'audio',
      mode,
      id: audio.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: audio.start,
      origIn: audio.in,
      origOut: audio.out,
      origEnd: getClipEnd(audio),
      origFadeIn: audio.fadeIn,
      origFadeOut: audio.fadeOut,
      origTrack: audio.track ?? 0,
      speed: getClipSpeed(audio),
      mediaDuration: media?.duration ?? null,
      isImage: false,
      minStartClamp: 0,
      maxEndClamp: Infinity,
    };
  };

  const startTitleDrag = (
    e: React.MouseEvent,
    title: TitleItem,
    mode: DragOperation['mode']
  ) => {
    e.stopPropagation();
    if (tool === 'blade') {
      splitAtTime(clientXToTime(e.clientX), { kind: 'title', id: title.id });
      return;
    }
    setSelection({ kind: 'title', id: title.id });
    beginGesture(mode === 'move' ? 'Move title' : 'Trim title');
    dragOpRef.current = {
      kind: 'title',
      mode,
      id: title.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origStart: title.start,
      origIn: 0,
      origOut: title.end - title.start,
      origEnd: title.end,
      origFadeIn: title.fadeIn ?? 0,
      origFadeOut: title.fadeOut ?? 0,
      origTrack: title.track ?? 0,
      speed: 1,
      mediaDuration: null,
      isImage: true,
      minStartClamp: 0,
      maxEndClamp: Infinity,
    };
  };

  // Drag & Drop from Media Bin / Presets / External OS files onto tracks
  const handleTrackDrop = async (
    e: React.DragEvent,
    targetTrack: 'v1' | 'v2' | 'audio' | 'title',
    laneIndex?: number
  ) => {
    e.preventDefault();
    setDragHoverTrack(null);
    const dropTime = clientXToTime(e.clientX);

    const internal = e.dataTransfer.getData('application/x-cutline-item');
    if (internal) {
      try {
        const data = JSON.parse(internal) as {
          kind: string;
          mediaId?: string;
          presetId?: string;
          transitionType?: TransitionType;
        };
        if (data.kind === 'media' && data.mediaId) {
          const lane = targetTrack === 'title' ? 'v1' : targetTrack;
          addMediaToTimeline(data.mediaId, lane, dropTime, laneIndex);
        } else if (data.kind === 'title-preset' && data.presetId) {
          addTitleFromPreset(data.presetId, dropTime);
        } else if (data.kind === 'transition' && data.transitionType && project) {
          // Find nearest V1 cut boundary to dropTime
          const sorted = [...project.clips].sort((a, b) => a.start - b.start);
          let bestClip: ClipItem | null = null;
          let bestDist = 2.0;
          for (let i = 1; i < sorted.length; i++) {
            const prevEnd = getClipEnd(sorted[i - 1]);
            if (Math.abs(sorted[i].start - prevEnd) < 0.05) {
              const d = Math.abs(sorted[i].start - dropTime);
              if (d < bestDist) {
                bestDist = d;
                bestClip = sorted[i];
              }
            }
          }
          if (bestClip) {
            applyTransitionToClip(bestClip.id, { type: data.transitionType, duration: 0.6 });
          }
        }
      } catch {
        // ignore invalid payload
      }
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const uploaded = await uploadFiles(e.dataTransfer.files);
      let cursor = dropTime;
      for (const item of uploaded) {
        const dest =
          item.type === 'audio' ? 'audio' : targetTrack === 'v2' ? 'v2' : 'v1';
        addMediaToTimeline(item.id, dest, cursor, laneIndex);
        cursor += item.duration ?? 4;
      }
    }
  };

  // Fit entire timeline into viewport
  const fitTimelineToView = () => {
    const sc = scrollContainerRef.current;
    if (!sc) return;
    const availW = Math.max(300, sc.clientWidth - HEADER_WIDTH - 40);
    const dur = Math.max(8, totalDuration + 2);
    setZoomPxPerSec(availW / dur);
    sc.scrollLeft = 0;
  };

  // Ctrl/Cmd + Wheel horizontal zoom
  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      setZoomPxPerSec(zoomPxPerSec * factor);
    }
  };

  // Compute adaptive ruler tick interval
  const rulerTicks = useMemo(() => {
    const intervals = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    let major = 5;
    for (const iv of intervals) {
      if (iv * zoomPxPerSec >= 76) {
        major = iv;
        break;
      }
    }
    const minor = major / 5;
    const ticks: Array<{ time: number; major: boolean }> = [];
    const count = Math.ceil(timelineSpanSec / minor);
    for (let i = 0; i <= count; i++) {
      const t = Math.round(i * minor * 1000) / 1000;
      ticks.push({ time: t, major: i % 5 === 0 });
    }
    return ticks;
  }, [zoomPxPerSec, timelineSpanSec]);

  if (!project) return null;

  const sortedV1 = [...project.clips].sort((a, b) => a.start - b.start);
  const overlays = project.overlays ?? [];

  const isSelected = (kind: NonNullable<SelectionTarget>['kind'], id: string) =>
    selection?.kind === kind && selection.id === id;

  return (
    <section className="h-full bg-[#101319] border-t border-[#232936] flex flex-col select-none min-h-0">
      {/* Timeline Toolbar */}
      <div className="h-10 shrink-0 bg-[#131720] border-b border-[#232936] px-3 flex items-center justify-between gap-2">
        {/* Left: Tools & Edit Actions */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-[#0d1016] border border-[#232936] rounded-md p-0.5">
            <button
              type="button"
              onClick={() => setTool('select')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                tool === 'select'
                  ? 'bg-amber-500 text-[#0c0e12] font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Select & Trim Tool (V)"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Select</span>
            </button>
            <button
              type="button"
              onClick={() => setTool('blade')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer transition-colors ${
                tool === 'blade'
                  ? 'bg-amber-500 text-[#0c0e12] font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Blade / Cut Tool (B)"
            >
              <Scissors className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Blade</span>
            </button>
          </div>

          <div className="w-px h-5 bg-[#232936] mx-0.5" />

          <button
            type="button"
            onClick={() => splitAtTime(playbackClock.getTime())}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 hover:text-white hover:bg-[#1e2431] transition-colors cursor-pointer"
            title="Split clip at playhead (S or ⌘B)"
          >
            <Scissors className="w-3.5 h-3.5 text-amber-400" />
            <span>Split</span>
          </button>

          <button
            type="button"
            disabled={!selection}
            onClick={duplicateSelected}
            className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#1e2431] disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            title="Duplicate selected (⌘D)"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={!selection}
            onClick={() => deleteSelected(false)}
            className="p-1.5 rounded text-slate-300 hover:text-red-400 hover:bg-red-500/15 disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
            title="Delete selected (Backspace)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[#232936] mx-0.5" />

          <button
            type="button"
            onClick={() => addTitleFromPreset('clean-white')}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 hover:text-white hover:bg-[#1e2431] transition-colors cursor-pointer"
            title="Insert Title at playhead (T)"
          >
            <Type className="w-3.5 h-3.5 text-rose-400" />
            <span className="hidden md:inline">Title</span>
          </button>

          <button
            type="button"
            onClick={() => addMarker(playbackClock.getTime())}
            className="flex items-center gap-1 px-2 py-1 rounded text-xs text-slate-300 hover:text-white hover:bg-[#1e2431] transition-colors cursor-pointer"
            title="Add chapter marker at playhead (M)"
          >
            <Bookmark className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden md:inline">Marker</span>
          </button>
        </div>

        {/* Right: Snap, Ripple, Zoom */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSnapping(!snapping)}
            className={`flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors cursor-pointer ${
              snapping
                ? 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2431]'
            }`}
            title="Toggle Magnetic Snapping (N)"
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Snap</span>
          </button>

          <button
            type="button"
            onClick={() => setRippleMode(!rippleMode)}
            className={`px-2 py-1 rounded text-xs transition-colors cursor-pointer ${
              rippleMode
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white hover:bg-[#1e2431]'
            }`}
            title="Auto-ripple delete gaps on Main Video track"
          >
            Ripple
          </button>

          <div className="w-px h-5 bg-[#232936]" />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setZoomPxPerSec(zoomPxPerSec / 1.25)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              title="Zoom out (-)"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={12}
              max={300}
              step={2}
              value={Math.min(300, zoomPxPerSec)}
              onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
              className="studio-slider w-24"
              title="Timeline zoom"
            />
            <button
              type="button"
              onClick={() => setZoomPxPerSec(zoomPxPerSec * 1.25)}
              className="p-1 text-slate-400 hover:text-white cursor-pointer"
              title="Zoom in (+)"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitTimelineToView}
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-[#1e2431] cursor-pointer"
              title="Fit entire timeline (⇧Z)"
            >
              <Maximize className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Tracks Viewport */}
      <div
        ref={scrollContainerRef}
        onWheel={handleWheel}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelection(null);
        }}
        className={`flex-1 overflow-auto relative min-h-0 ${tool === 'blade' ? 'cursor-crosshair' : ''}`}
      >
        <div
          className="relative min-w-full"
          style={{ width: HEADER_WIDTH + timelineWidthPx }}
        >
          {/* STICKY RULER ROW */}
          <div
            className="sticky top-0 z-20 flex bg-[#12161f] border-b border-[#262d3b]"
            style={{ height: RULER_HEIGHT }}
          >
            {/* Corner spacer */}
            <div
              className="sticky left-0 z-30 shrink-0 bg-[#12161f] border-r border-[#262d3b] px-2.5 flex items-center text-[11px] font-mono-code text-slate-500"
              style={{ width: HEADER_WIDTH }}
            >
              Timeline
            </div>

            {/* Interactive Time Ruler */}
            <div
              className="relative flex-1 cursor-ew-resize overflow-hidden"
              style={{ width: timelineWidthPx }}
              onMouseDown={startScrub}
            >
              {rulerTicks.map((tk) => {
                const x = tk.time * zoomPxPerSec;
                return (
                  <div
                    key={tk.time}
                    className="absolute bottom-0 pointer-events-none"
                    style={{ left: x }}
                  >
                    <div
                      className={`w-px ${tk.major ? 'h-3 bg-slate-500' : 'h-1.5 bg-slate-700'}`}
                    />
                    {tk.major && (
                      <span className="absolute -top-3.5 left-1 text-[10px] font-mono-code text-slate-400 whitespace-nowrap">
                        {formatShortDuration(tk.time)}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Chapter Markers on Ruler */}
              {(project.markers ?? []).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    playbackClock.seek(m.time);
                  }}
                  style={{ left: m.time * zoomPxPerSec }}
                  className="absolute top-0.5 -translate-x-1/2 z-10 px-1 py-0.5 rounded-xs bg-amber-500 text-[#0c0e12] text-[9px] font-semibold shadow cursor-pointer hover:bg-amber-400 max-w-[90px] truncate"
                  title={`${m.label} (${formatShortDuration(m.time)})`}
                >
                  {m.label}
                </button>
              ))}

              {/* Ruler Playhead Cap */}
              <div
                ref={rulerPlayheadRef}
                className="absolute top-0 bottom-0 left-0 pointer-events-none z-20 will-change-transform"
              >
                <div className="w-3 h-3.5 -ml-1.5 bg-amber-400 rounded-b-sm shadow-[0_0_8px_rgba(245,158,11,0.7)]" />
              </div>
            </div>
          </div>

          {/* TRACKS CONTAINER */}
          <div className="relative">
            {/* Playhead vertical line across all tracks */}
            <div
              ref={playheadLineRef}
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.85)] will-change-transform"
              style={{ left: HEADER_WIDTH }}
            />

            {/* Magnetic Snap Vertical Guide */}
            {snapLineTime !== null && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-sky-400/90"
                style={{ left: HEADER_WIDTH + snapLineTime * zoomPxPerSec }}
              />
            )}

            {/* ---------------- TITLE TRACKS (T1, T2...) ---------------- */}
            {Array.from({ length: titleLaneCount }).map((_, laneIdx) => {
              const trackKey = `t${laneIdx + 1}`;
              const hidden = Boolean(project.trackStates?.[trackKey]?.hidden);
              const laneTitles = project.titles.filter((t) => (t.track ?? 0) === laneIdx);
              return (
                <div
                  key={trackKey}
                  className="flex border-b border-[#1c212c]"
                  style={{ height: TITLE_TRACK_H }}
                >
                  <div
                    className="sticky left-0 z-10 shrink-0 bg-[#131720] border-r border-[#232936] px-2.5 flex items-center justify-between"
                    style={{ width: HEADER_WIDTH }}
                  >
                    <div className="flex items-center gap-1.5 text-xs text-rose-300 font-medium">
                      <Type className="w-3.5 h-3.5" />
                      <span>Titles T{laneIdx + 1}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateTrackState(trackKey, { hidden: !hidden })}
                      className={`p-1 rounded cursor-pointer ${hidden ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                      title={hidden ? 'Show titles' : 'Hide titles'}
                    >
                      {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div
                    className={`relative flex-1 ${dragHoverTrack === trackKey ? 'bg-rose-500/10' : 'bg-[#0e1117]'}`}
                    style={{ width: timelineWidthPx }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverTrack(trackKey);
                    }}
                    onDragLeave={() => setDragHoverTrack(null)}
                    onDrop={(e) => void handleTrackDrop(e, 'title', laneIdx)}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        setSelection(null);
                        playbackClock.seek(clientXToTime(e.clientX));
                      }
                    }}
                  >
                    {laneTitles.map((t) => {
                      const leftPx = t.start * zoomPxPerSec;
                      const widthPx = Math.max(18, (t.end - t.start) * zoomPxPerSec);
                      const sel = isSelected('title', t.id);
                      return (
                        <div
                          key={t.id}
                          onMouseDown={(e) => startTitleDrag(e, t, 'move')}
                          style={{ left: leftPx, width: widthPx }}
                          className={`group absolute top-1 bottom-1 rounded-md px-2 flex items-center overflow-hidden transition-shadow cursor-grab active:cursor-grabbing ${
                            sel
                              ? 'bg-rose-600/80 ring-2 ring-amber-400 text-white z-10'
                              : 'bg-rose-900/55 hover:bg-rose-800/70 border border-rose-500/40 text-rose-100'
                          } ${hidden ? 'opacity-40' : ''}`}
                        >
                          <div
                            onMouseDown={(e) => startTitleDrag(e, t, 'trim-left')}
                            className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                          />
                          <span className="text-[11px] font-medium truncate pointer-events-none">
                            {t.text || '(Empty title)'}
                          </span>
                          <div
                            onMouseDown={(e) => startTitleDrag(e, t, 'trim-right')}
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {/* ---------------- V2 OVERLAY / PIP TRACK ---------------- */}
            {(() => {
              const trackKey = 'v2';
              const hidden = Boolean(project.trackStates?.[trackKey]?.hidden);
              const muted = Boolean(project.trackStates?.[trackKey]?.muted);
              return (
                <div
                  className="flex border-b border-[#1c212c]"
                  style={{ height: V2_TRACK_H }}
                >
                  <div
                    className="sticky left-0 z-10 shrink-0 bg-[#131720] border-r border-[#232936] px-2.5 flex items-center justify-between"
                    style={{ width: HEADER_WIDTH }}
                  >
                    <div className="flex items-center gap-1.5 text-xs text-violet-300 font-medium">
                      <Layers className="w-3.5 h-3.5" />
                      <span>Overlay V2</span>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => updateTrackState(trackKey, { muted: !muted })}
                        className={`p-1 rounded cursor-pointer ${muted ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                        title="Mute track"
                      >
                        {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTrackState(trackKey, { hidden: !hidden })}
                        className={`p-1 rounded cursor-pointer ${hidden ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                        title="Hide track"
                      >
                        {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>
                  <div
                    className={`relative flex-1 ${dragHoverTrack === 'v2' ? 'bg-violet-500/15' : 'bg-[#0e1117]'}`}
                    style={{ width: timelineWidthPx }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverTrack('v2');
                    }}
                    onDragLeave={() => setDragHoverTrack(null)}
                    onDrop={(e) => void handleTrackDrop(e, 'v2', 0)}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        setSelection(null);
                        playbackClock.seek(clientXToTime(e.clientX));
                      }
                    }}
                  >
                    {overlays.length === 0 && (
                      <div className="absolute inset-0 flex items-center pl-4 text-[11px] text-slate-600 pointer-events-none">
                        Drop B-roll, logos, or green-screen overlays here
                      </div>
                    )}
                    {overlays.map((ov) => {
                      const media = mediaById.get(ov.mediaId);
                      const dur = getClipTimelineDuration(ov);
                      const leftPx = ov.start * zoomPxPerSec;
                      const widthPx = Math.max(20, dur * zoomPxPerSec);
                      const sel = isSelected('overlay', ov.id);
                      return (
                        <div
                          key={ov.id}
                          onMouseDown={(e) => startOverlayDrag(e, ov, 'move')}
                          style={{ left: leftPx, width: widthPx }}
                          className={`group absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                            sel
                              ? 'ring-2 ring-amber-400 z-10'
                              : 'border border-violet-500/50 hover:border-violet-400'
                          } bg-violet-950/70 ${hidden ? 'opacity-40' : ''}`}
                        >
                          {media && (media.type === 'video' || media.type === 'image') && (
                            <FilmstripStrip
                              mediaId={media.id}
                              mediaType={media.type}
                              clipIn={ov.in}
                              clipOut={ov.out}
                              widthPx={widthPx}
                              heightPx={V2_TRACK_H - 8}
                            />
                          )}
                          <FadeOverlay
                            fadeInPx={Math.min(widthPx, ov.fadeIn * zoomPxPerSec)}
                            fadeOutPx={Math.min(widthPx, ov.fadeOut * zoomPxPerSec)}
                          />
                          <div className="relative z-10 px-2 py-0.5 bg-gradient-to-b from-black/75 to-transparent text-[10px] font-medium text-white truncate pointer-events-none">
                            {ov.label || media?.name || 'Overlay'}
                          </div>
                          {/* Trim handles */}
                          <div
                            onMouseDown={(e) => startOverlayDrag(e, ov, 'trim-left')}
                            className="absolute left-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70"
                          />
                          <div
                            onMouseDown={(e) => startOverlayDrag(e, ov, 'trim-right')}
                            className="absolute right-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* ---------------- MAIN VIDEO TRACK (V1) ---------------- */}
            {(() => {
              const trackKey = 'v1';
              const hidden = Boolean(project.trackStates?.[trackKey]?.hidden);
              const muted = Boolean(project.trackStates?.[trackKey]?.muted);
              return (
                <div
                  className="flex border-b border-[#252c38]"
                  style={{ height: V1_TRACK_H }}
                >
                  <div
                    className="sticky left-0 z-10 shrink-0 bg-[#151a24] border-r border-[#232936] px-2.5 flex items-center justify-between"
                    style={{ width: HEADER_WIDTH }}
                  >
                    <div className="flex items-center gap-1.5 text-xs text-blue-300 font-semibold">
                      <Film className="w-3.5 h-3.5" />
                      <span>Video V1</span>
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => updateTrackState(trackKey, { muted: !muted })}
                        className={`p-1 rounded cursor-pointer ${muted ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                        title="Mute V1 track audio"
                      >
                        {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTrackState(trackKey, { hidden: !hidden })}
                        className={`p-1 rounded cursor-pointer ${hidden ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                        title="Hide V1 track"
                      >
                        {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div
                    className={`relative flex-1 ${dragHoverTrack === 'v1' ? 'bg-blue-500/15' : 'bg-[#0b0e14]'}`}
                    style={{ width: timelineWidthPx }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverTrack('v1');
                    }}
                    onDragLeave={() => setDragHoverTrack(null)}
                    onDrop={(e) => void handleTrackDrop(e, 'v1')}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        setSelection(null);
                        playbackClock.seek(clientXToTime(e.clientX));
                      }
                    }}
                  >
                    {sortedV1.length === 0 && (
                      <div className="absolute inset-0 flex items-center pl-4 text-xs text-slate-600 pointer-events-none">
                        Drag video clips or images here to build your main edit
                      </div>
                    )}

                    {sortedV1.map((clip, i) => {
                      const media = mediaById.get(clip.mediaId);
                      const dur = getClipTimelineDuration(clip);
                      const speed = getClipSpeed(clip);
                      const leftPx = clip.start * zoomPxPerSec;
                      const widthPx = Math.max(22, dur * zoomPxPerSec);
                      const sel = isSelected('clip', clip.id);
                      const prevClip = i > 0 ? sortedV1[i - 1] : null;
                      const isAdjacentToPrev =
                        prevClip !== null && Math.abs(clip.start - getClipEnd(prevClip)) < 0.05;

                      return (
                        <React.Fragment key={clip.id}>
                          <div
                            onMouseDown={(e) => startClipDrag(e, clip, 'move')}
                            style={{ left: leftPx, width: widthPx }}
                            className={`group absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                              sel
                                ? 'ring-2 ring-amber-400 z-10'
                                : 'border border-blue-500/45 hover:border-blue-400'
                            } bg-[#132033] ${hidden ? 'opacity-40' : ''}`}
                          >
                            {/* Filmstrip */}
                            {media && (media.type === 'video' || media.type === 'image') && (
                              <FilmstripStrip
                                mediaId={media.id}
                                mediaType={media.type}
                                clipIn={clip.in}
                                clipOut={clip.out}
                                widthPx={widthPx}
                                heightPx={V1_TRACK_H - 8}
                              />
                            )}

                            {/* Embedded Audio Waveform Strip at bottom of V1 video clip */}
                            {media?.hasAudio && !clip.muted && clip.volume > 0 && (
                              <div className="absolute left-0 right-0 bottom-0 h-5 bg-black/45 pointer-events-none">
                                <WaveformCanvas
                                  waveform={waveforms[media.id]}
                                  clipIn={clip.in}
                                  clipOut={clip.out}
                                  volume={clip.volume}
                                  widthPx={widthPx}
                                  heightPx={20}
                                  color="rgba(52, 211, 153, 0.72)"
                                />
                              </div>
                            )}

                            {/* Fade Curves */}
                            <FadeOverlay
                              fadeInPx={Math.min(widthPx, clip.fadeIn * zoomPxPerSec)}
                              fadeOutPx={Math.min(widthPx, clip.fadeOut * zoomPxPerSec)}
                            />

                            {/* Clip Header Pill */}
                            <div className="relative z-10 px-2 py-0.5 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between gap-1 pointer-events-none">
                              <span className="text-[11px] font-medium text-white truncate drop-shadow">
                                {clip.label || media?.name || 'Clip'}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {Math.abs(speed - 1) > 0.02 && (
                                  <span className="px-1 rounded bg-amber-500/80 text-[#0c0e12] text-[9px] font-mono-code font-bold">
                                    {speed}×
                                  </span>
                                )}
                                <span className="text-[10px] font-mono-code text-slate-300 drop-shadow">
                                  {dur.toFixed(1)}s
                                </span>
                              </div>
                            </div>

                            {/* Draggable Fade-In & Fade-Out corner handles */}
                            <div
                              onMouseDown={(e) => startClipDrag(e, clip, 'fade-in')}
                              style={{ left: Math.min(widthPx - 10, Math.max(4, clip.fadeIn * zoomPxPerSec)) }}
                              className="opacity-0 group-hover:opacity-100 absolute top-1 z-20 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#0c0e12] cursor-ew-resize shadow transition-opacity"
                              title={`Drag to set Fade In (${clip.fadeIn.toFixed(2)}s)`}
                            />
                            <div
                              onMouseDown={(e) => startClipDrag(e, clip, 'fade-out')}
                              style={{ right: Math.min(widthPx - 10, Math.max(4, clip.fadeOut * zoomPxPerSec)) }}
                              className="opacity-0 group-hover:opacity-100 absolute top-1 z-20 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#0c0e12] cursor-ew-resize shadow transition-opacity"
                              title={`Drag to set Fade Out (${clip.fadeOut.toFixed(2)}s)`}
                            />

                            {/* Left & Right Trim Handles */}
                            <div
                              onMouseDown={(e) => startClipDrag(e, clip, 'trim-left')}
                              className="absolute left-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70 transition-colors"
                              title="Drag to trim clip start"
                            />
                            <div
                              onMouseDown={(e) => startClipDrag(e, clip, 'trim-right')}
                              className="absolute right-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70 transition-colors"
                              title="Drag to trim clip end"
                            />
                          </div>

                          {/* Transition Badge on adjacent V1 boundary */}
                          {isAdjacentToPrev && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelection({ kind: 'clip', id: clip.id });
                                if (!clip.transitionIn) {
                                  applyTransitionToClip(clip.id, { type: 'crossfade', duration: 0.6 });
                                }
                              }}
                              style={{ left: leftPx }}
                              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 w-5 h-5 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                                clip.transitionIn
                                  ? 'bg-amber-500 text-[#0c0e12] shadow-md scale-100'
                                  : 'bg-[#1c222e]/90 text-slate-400 hover:text-amber-300 hover:bg-[#283142] opacity-40 hover:opacity-100 border border-[#364156]'
                              }`}
                              title={
                                clip.transitionIn
                                  ? `Transition: ${clip.transitionIn.type} (${clip.transitionIn.duration}s) — edit in Inspector`
                                  : 'Click to add Crossfade transition'
                              }
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* ---------------- AUDIO TRACKS (A1, A2, A3...) ---------------- */}
            {Array.from({ length: audioLaneCount }).map((_, laneIdx) => {
              const trackKey = `a${laneIdx + 1}`;
              const muted = Boolean(project.trackStates?.[trackKey]?.muted);
              const laneAudio = project.audio.filter((a) => (a.track ?? 0) === laneIdx);
              return (
                <div
                  key={trackKey}
                  className="flex border-b border-[#1c212c]"
                  style={{ height: AUDIO_TRACK_H }}
                >
                  <div
                    className="sticky left-0 z-10 shrink-0 bg-[#131720] border-r border-[#232936] px-2.5 flex items-center justify-between"
                    style={{ width: HEADER_WIDTH }}
                  >
                    <div className="flex items-center gap-1.5 text-xs text-emerald-300 font-medium">
                      <Music className="w-3.5 h-3.5" />
                      <span>Audio A{laneIdx + 1}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateTrackState(trackKey, { muted: !muted })}
                      className={`p-1 rounded cursor-pointer ${muted ? 'text-red-400' : 'text-slate-500 hover:text-slate-200'}`}
                      title={muted ? 'Unmute track' : 'Mute track'}
                    >
                      {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div
                    className={`relative flex-1 ${dragHoverTrack === trackKey ? 'bg-emerald-500/15' : 'bg-[#0c1014]'}`}
                    style={{ width: timelineWidthPx }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragHoverTrack(trackKey);
                    }}
                    onDragLeave={() => setDragHoverTrack(null)}
                    onDrop={(e) => void handleTrackDrop(e, 'audio', laneIdx)}
                    onMouseDown={(e) => {
                      if (e.target === e.currentTarget) {
                        setSelection(null);
                        playbackClock.seek(clientXToTime(e.clientX));
                      }
                    }}
                  >
                    {laneIdx === 0 && project.audio.length === 0 && (
                      <div className="absolute inset-0 flex items-center pl-4 text-[11px] text-slate-600 pointer-events-none">
                        Drop music, voiceovers, or sound effects here (tracks can overlap)
                      </div>
                    )}

                    {laneAudio.map((a) => {
                      const media = mediaById.get(a.mediaId);
                      const dur = getClipTimelineDuration(a);
                      const leftPx = a.start * zoomPxPerSec;
                      const widthPx = Math.max(20, dur * zoomPxPerSec);
                      const sel = isSelected('audio', a.id);

                      return (
                        <div
                          key={a.id}
                          onMouseDown={(e) => startAudioDrag(e, a, 'move')}
                          style={{ left: leftPx, width: widthPx }}
                          className={`group absolute top-1 bottom-1 rounded-md overflow-hidden cursor-grab active:cursor-grabbing ${
                            sel
                              ? 'ring-2 ring-amber-400 z-10'
                              : 'border border-emerald-500/45 hover:border-emerald-400'
                          } bg-[#0e2a23] ${muted || a.muted ? 'opacity-45' : ''}`}
                        >
                          {/* Full Audio Waveform */}
                          <div className="absolute inset-x-0 bottom-0 top-3.5 pointer-events-none">
                            <WaveformCanvas
                              waveform={waveforms[a.mediaId]}
                              clipIn={a.in}
                              clipOut={a.out}
                              volume={a.volume}
                              widthPx={widthPx}
                              heightPx={AUDIO_TRACK_H - 22}
                              color="#34d399"
                            />
                          </div>

                          <FadeOverlay
                            fadeInPx={Math.min(widthPx, a.fadeIn * zoomPxPerSec)}
                            fadeOutPx={Math.min(widthPx, a.fadeOut * zoomPxPerSec)}
                          />

                          {/* Label + Volume badge */}
                          <div className="relative z-10 px-2 py-0.5 flex items-center justify-between gap-1 pointer-events-none">
                            <span className="text-[10px] font-medium text-emerald-100 truncate">
                              {a.label || media?.name || 'Audio'}
                            </span>
                            <span className="text-[9px] font-mono-code text-emerald-300/80 shrink-0">
                              {Math.round(a.volume * 100)}%
                            </span>
                          </div>

                          {/* Fade handles */}
                          <div
                            onMouseDown={(e) => startAudioDrag(e, a, 'fade-in')}
                            style={{ left: Math.min(widthPx - 10, Math.max(4, a.fadeIn * zoomPxPerSec)) }}
                            className="opacity-0 group-hover:opacity-100 absolute top-1 z-20 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#0c0e12] cursor-ew-resize"
                            title={`Fade In: ${a.fadeIn.toFixed(2)}s`}
                          />
                          <div
                            onMouseDown={(e) => startAudioDrag(e, a, 'fade-out')}
                            style={{ right: Math.min(widthPx - 10, Math.max(4, a.fadeOut * zoomPxPerSec)) }}
                            className="opacity-0 group-hover:opacity-100 absolute top-1 z-20 w-2.5 h-2.5 rounded-full bg-amber-400 border border-[#0c0e12] cursor-ew-resize"
                            title={`Fade Out: ${a.fadeOut.toFixed(2)}s`}
                          />

                          {/* Trim handles */}
                          <div
                            onMouseDown={(e) => startAudioDrag(e, a, 'trim-left')}
                            className="absolute left-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70"
                          />
                          <div
                            onMouseDown={(e) => startAudioDrag(e, a, 'trim-right')}
                            className="absolute right-0 top-0 bottom-0 w-2 z-20 cursor-ew-resize hover:bg-amber-400/70"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

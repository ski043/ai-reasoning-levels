export type MediaType = 'video' | 'audio' | 'image';

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
}

export type FitMode = 'contain' | 'cover' | 'fill';

export type TransitionType =
  | 'none'
  | 'dissolve'
  | 'fadeBlack'
  | 'wipeLeft'
  | 'wipeRight'
  | 'slideLeft'
  | 'slideRight'
  | 'zoomIn';

export interface ClipTransition {
  type: TransitionType;
  duration: number;
}

export interface ClipFilters {
  brightness?: number; // -1 to 1, default 0
  contrast?: number; // -1 to 1, default 0 (mapped to 0.2..2.0)
  saturation?: number; // -1 to 1, default 0 (mapped to 0..2.0)
  temperature?: number; // -1 to 1, default 0 (cool to warm)
  blur?: number; // 0 to 20, default 0
  vignette?: number; // 0 to 1, default 0
  preset?: string;
}

export interface Clip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number; // 0 to 2
  fadeIn: number;
  fadeOut: number;
  // Extended pro fields (all optional for full SPEC compatibility)
  speed?: number; // 0.25 to 4, default 1
  muted?: boolean;
  fit?: FitMode; // default 'contain'
  scale?: number; // default 1
  offsetX?: number; // normalized -1..1, default 0
  offsetY?: number; // normalized -1..1, default 0
  rotation?: number; // degrees, default 0
  flipH?: boolean;
  flipV?: boolean;
  opacity?: number; // 0..1, default 1
  filters?: ClipFilters;
  transitionIn?: ClipTransition;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number; // 0 to 2
  fadeIn: number;
  fadeOut: number;
  // Extended fields
  speed?: number; // 0.25 to 4, default 1
  muted?: boolean;
  track?: number; // 0, 1, 2... for UI lanes
  pan?: number; // -1 (L) to 1 (R), default 0
}

export type TitleAnimation = 'none' | 'fade' | 'slideUp' | 'pop' | 'typewriter';

export interface TitleItem {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number; // 0..1 center X
  y: number; // 0..1 center Y
  size: number; // fraction of project height
  color: string;
  // Extended typography & motion fields
  fontFamily?: string;
  fontWeight?: number;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  bgColor?: string | null;
  bgPadding?: number; // fraction of fontSize, default 0.35
  bgRadius?: number; // fraction of fontSize, default 0.25
  strokeColor?: string | null;
  strokeWidth?: number; // fraction of fontSize, default 0.08
  shadow?: boolean;
  animation?: TitleAnimation;
  animationDuration?: number; // seconds, default 0.35
  opacity?: number; // 0..1, default 1
  track?: number; // UI lane
  preset?: string;
}

export interface OverlayClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  x: number; // center X fraction 0..1
  y: number; // center Y fraction 0..1
  width: number; // fraction of project width 0..1
  height: number; // fraction of project height 0..1
  opacity?: number; // 0..1
  borderRadius?: number; // px relative to 1080p height
  volume?: number; // 0..2
  muted?: boolean;
  fadeIn?: number;
  fadeOut?: number;
  speed?: number;
  rotation?: number;
  filters?: ClipFilters;
  track?: number;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioClip[];
  titles: TitleItem[];
  overlays?: OverlayClip[];
  markers?: TimelineMarker[];
  backgroundColor?: string;
}

export interface Project extends ProjectData {
  id: string;
  version: number;
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportJob {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
}

export interface WaveformData {
  peaks: number[]; // normalized 0..1
  duration: number;
  sampleRate: number;
}

export interface FilmstripInfo {
  count: number;
  frameWidth: number;
  frameHeight: number;
  interval: number;
  url: string;
}

export const AVAILABLE_FONTS = [
  'Inter',
  'Space Grotesk',
  'Oswald',
  'Playfair Display',
  'JetBrains Mono',
] as const;

export type FontFamilyName = (typeof AVAILABLE_FONTS)[number];

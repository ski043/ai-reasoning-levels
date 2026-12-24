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

export interface ClipTransform {
  fit?: FitMode;
  scale?: number; // 0.1 .. 5, default 1
  x?: number; // -2 .. 2 (fraction of project width), default 0
  y?: number; // -2 .. 2 (fraction of project height), default 0
  rotation?: number; // degrees, default 0
  flipH?: boolean;
  flipV?: boolean;
  opacity?: number; // 0 .. 1, default 1
}

export interface ColorGrade {
  preset?: string;
  brightness?: number; // -0.5 .. 0.5, default 0
  contrast?: number; // 0.5 .. 2.0, default 1
  saturation?: number; // 0 .. 2.5, default 1
  temperature?: number; // -1 .. 1, default 0
  blur?: number; // 0 .. 20, default 0
  vignette?: number; // 0 .. 1, default 0
}

export type TransitionType =
  | 'crossfade'
  | 'fadeblack'
  | 'wipeleft'
  | 'wiperight'
  | 'wipeup'
  | 'wipedown'
  | 'slideleft'
  | 'slideright';

export interface TransitionSpec {
  type: TransitionType;
  duration: number; // seconds, > 0
}

export interface KenBurnsSpec {
  enabled: boolean;
  startScale: number; // e.g. 1.0
  endScale: number; // e.g. 1.15
  startX: number; // -0.5 .. 0.5
  startY: number; // -0.5 .. 0.5
  endX: number;
  endY: number;
}

export interface ChromaKeySpec {
  enabled: boolean;
  color: string; // e.g. '#00ff00'
  similarity: number; // 0.01 .. 0.8
  blend: number; // 0 .. 0.5
}

export interface AudioEq {
  low?: number; // -12 .. 12 dB
  mid?: number; // -12 .. 12 dB
  high?: number; // -12 .. 12 dB
}

export interface ClipItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // Optional extensions
  speed?: number; // 0.25 .. 4, default 1
  muted?: boolean;
  transform?: ClipTransform;
  color?: ColorGrade;
  transitionIn?: TransitionSpec | null;
  kenBurns?: KenBurnsSpec | null;
  label?: string;
}

export interface OverlayClipItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  track?: number; // 0 = V2, 1 = V3...
  speed?: number;
  muted?: boolean;
  transform?: ClipTransform;
  color?: ColorGrade;
  chromaKey?: ChromaKeySpec | null;
  kenBurns?: KenBurnsSpec | null;
  label?: string;
}

export interface AudioClipItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // Optional extensions
  track?: number; // 0 = A1, 1 = A2, ...
  speed?: number; // 0.25 .. 4, default 1
  muted?: boolean;
  pan?: number; // -1 .. 1, default 0
  eq?: AudioEq;
  label?: string;
}

export type TitleFontFamily =
  | 'Inter'
  | 'Montserrat'
  | 'Playfair Display'
  | 'JetBrains Mono'
  | 'Oswald';

export type TitleAnimation =
  | 'none'
  | 'fade'
  | 'pop'
  | 'slideUp'
  | 'slideDown'
  | 'slideLeft'
  | 'slideRight'
  | 'typewriter';

export interface TitleItem {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  // Optional extensions
  fontFamily?: TitleFontFamily;
  fontWeight?: string;
  fontStyle?: 'normal' | 'italic';
  align?: 'left' | 'center' | 'right';
  strokeColor?: string;
  strokeWidth?: number; // fraction of fontSize, e.g. 0..0.2
  shadowColor?: string;
  shadowBlur?: number; // fraction of fontSize, e.g. 0..0.4
  shadowOffsetX?: number; // fraction of fontSize
  shadowOffsetY?: number; // fraction of fontSize
  backgroundColor?: string;
  backgroundOpacity?: number; // 0 .. 1
  backgroundPadding?: number; // fraction of fontSize
  backgroundRadius?: number; // fraction of fontSize
  opacity?: number; // 0 .. 1
  fadeIn?: number; // seconds
  fadeOut?: number; // seconds
  animation?: TitleAnimation;
  track?: number; // 0 = T1, 1 = T2...
  stylePreset?: string;
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface TrackState {
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
  name?: string;
}

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: ClipItem[];
  audio: AudioClipItem[];
  titles: TitleItem[];
  // Optional extensions
  overlays?: OverlayClipItem[];
  markers?: TimelineMarker[];
  trackStates?: Record<string, TrackState>;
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
  peaks: number[];
  duration: number;
}

export interface FilmstripMeta {
  cols: number;
  frameWidth: number;
  frameHeight: number;
  count: number;
  duration: number;
}

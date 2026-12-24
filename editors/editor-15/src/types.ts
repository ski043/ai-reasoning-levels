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

export interface ClipTransition {
  type: 'fade' | 'dissolve' | 'wipeleft' | 'wiperight' | 'slideleft' | 'slideright' | 'circleopen';
  duration: number;
}

export interface Clip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  speed?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  blur?: number;
  fit?: 'contain' | 'cover';
  muted?: boolean;
  transitionIn?: ClipTransition | null;
}

export interface OverlayClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted?: boolean;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  track?: number;
  speed?: number;
  muted?: boolean;
}

export interface TitleItem {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  fontFamily?: string;
  fontWeight?: 'normal' | 'bold' | '900';
  italic?: boolean;
  bgColor?: string | null;
  strokeColor?: string | null;
  strokeWidth?: number;
  shadow?: boolean;
  align?: 'left' | 'center' | 'right';
  fadeIn?: number;
  fadeOut?: number;
  stylePreset?: string;
}

export interface Marker {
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
  overlayClips?: OverlayClip[];
  markers?: Marker[];
}

export interface Project extends ProjectData {
  id: string;
  version: number;
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportItem {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
}

export type Selection =
  | { kind: 'clip'; id: string }
  | { kind: 'overlay'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'title'; id: string }
  | null;

export type TimelineTool = 'select' | 'blade';

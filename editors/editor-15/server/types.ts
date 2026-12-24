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

export interface MediaRow extends MediaItem {
  filePath: string;
  mimeType: string;
  size: number;
  createdAt: number;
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
  [key: string]: unknown;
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
  [key: string]: unknown;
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
  [key: string]: unknown;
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
  [key: string]: unknown;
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
  [key: string]: unknown;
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

export interface ExportSnapshot {
  project: Project;
  media: Record<string, { item: MediaItem; filePath: string }>;
}

export interface ExportRow extends ExportItem {
  snapshotJson: string;
  outputPath: string | null;
  createdAt: number;
  updatedAt: number;
}

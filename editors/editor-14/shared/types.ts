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

export interface ClipItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // Extended fields (optional, default to neutral values)
  brightness?: number; // -1 to 1, default 0
  contrast?: number;   // 0 to 2, default 1
  saturation?: number; // 0 to 3, default 1
  [key: string]: unknown;
}

export interface AudioItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // Extended fields
  lane?: number; // 0, 1, 2... for visual stacking on timeline
  [key: string]: unknown;
}

export interface TitleItem {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;     // 0..1 center X
  y: number;     // 0..1 center Y
  size: number;  // text height as fraction of project height
  color: string; // hex color e.g. "#ffffff"
  // Extended fields
  fontWeight?: number; // 400, 600, 700, 900 (default 700)
  bgColor?: string;    // e.g. "#000000"
  bgOpacity?: number;  // 0..1 (default 0)
  shadow?: boolean;    // default true
  fadeIn?: number;     // seconds (default 0)
  fadeOut?: number;    // seconds (default 0)
  [key: string]: unknown;
}

export interface ProjectBase {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: ClipItem[];
  audio: AudioItem[];
  titles: TitleItem[];
  [key: string]: unknown;
}

export interface Project extends ProjectBase {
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

export function getProjectDuration(project: Pick<ProjectBase, 'clips' | 'audio' | 'titles'>): number {
  let maxEnd = 0;
  for (const c of project.clips) {
    const end = c.start + (c.out - c.in);
    if (end > maxEnd) maxEnd = end;
  }
  for (const a of project.audio) {
    const end = a.start + (a.out - a.in);
    if (end > maxEnd) maxEnd = end;
  }
  for (const t of project.titles) {
    if (t.end > maxEnd) maxEnd = t.end;
  }
  return maxEnd;
}

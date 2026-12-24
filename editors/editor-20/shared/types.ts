/** Data model shared by the editor, the API and the renderer. All times are seconds. */

export type MediaType = 'video' | 'audio' | 'image';

export interface Media {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  // Extras beyond the base API
  size: number;
  createdAt: string;
  status: 'processing' | 'ready' | 'failed';
  progress: number;
  error: string | null;
  fps: number | null;
}

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'hold';
export interface Keyframe { t: number; v: number; ease?: Ease }
export type AnimProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export type Keyframes = Partial<Record<AnimProp, Keyframe[]>>;

export interface Crop { left: number; top: number; right: number; bottom: number }

export interface Transform {
  x?: number; // offset of the centre, part of frame width
  y?: number; // offset of the centre, part of frame height
  scale?: number; // 1 = fitted
  rotation?: number; // degrees
  opacity?: number;
  flipH?: boolean;
  flipV?: boolean;
  crop?: Crop;
}

export interface ColorSettings {
  look?: string;
  lookAmount?: number; // 0..1
  exposure?: number; // -1..1
  contrast?: number;
  saturation?: number;
  temperature?: number;
  tint?: number;
  highlights?: number;
  shadows?: number;
  fade?: number; // 0..1 lifted blacks
  vignette?: number; // 0..1
  blur?: number; // 0..1
}

export interface ChromaKey { color: string; similarity: number; smoothness: number; spill: number }
export interface Anim { type: string; duration: number }
export interface Mask { shape: 'rect' | 'rounded' | 'circle'; radius?: number }
export interface Border { width: number; color: string } // width as part of frame height

/** Fields common to everything that plays a part of a media file. */
export interface MediaItem {
  id: string;
  mediaId: string;
  start: number;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  speed?: number;
  reverse?: boolean;
  muted?: boolean;
  denoise?: boolean;
  voiceFx?: string;
  pan?: number;
  keyframes?: Keyframes;
}

export interface VisualProps {
  transform?: Transform;
  fit?: 'contain' | 'cover' | 'blur';
  color?: ColorSettings;
  chroma?: ChromaKey | null;
  animIn?: Anim | null;
  animOut?: Anim | null;
  motion?: string; // slow camera move over the whole item
  mask?: Mask | null;
  border?: Border | null;
  shadow?: number; // 0..1
  blend?: string;
}

export interface Clip extends MediaItem, VisualProps {
  /** Transition into this clip from the one before it. */
  transition?: { type: string; duration: number } | null;
}

export interface Overlay extends MediaItem, VisualProps {
  track?: number;
}

export interface AudioItem extends MediaItem {
  track?: number;
  duck?: boolean; // lower this while speech is playing
}

export interface Title {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  font?: string;
  weight?: number;
  italic?: boolean;
  uppercase?: boolean;
  align?: 'left' | 'center' | 'right';
  letterSpacing?: number; // em
  lineHeight?: number;
  maxWidth?: number; // wrap width, part of frame width
  stroke?: { color: string; width: number } | null; // width in em
  shadow?: { color: string; blur: number; x: number; y: number } | null; // em
  box?: { color: string; opacity: number; padding: number; radius: number } | null; // em
  gradient?: string | null; // second colour
  rotation?: number;
  opacity?: number;
  animIn?: Anim | null;
  animOut?: Anim | null;
  track?: number;
}

export interface Shape {
  id: string;
  type: 'rect' | 'ellipse' | 'arrow' | 'line';
  start: number;
  end: number;
  x: number; // centre, part of width
  y: number;
  w: number; // part of width
  h: number; // part of height
  color: string;
  fill: boolean;
  strokeWidth: number; // part of height
  radius?: number; // part of height
  rotation?: number;
  opacity?: number;
  animIn?: Anim | null;
  animOut?: Anim | null;
  track?: number;
}

export interface Word { start: number; end: number; text: string }
export interface Caption { id: string; start: number; end: number; text: string; words?: Word[] }
export interface CaptionStyle {
  preset: string;
  size: number;
  y: number;
  color: string;
  highlight: string;
  font: string;
  uppercase: boolean;
}
export interface Marker { id: string; t: number; label: string; color: string }

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioItem[];
  titles: Title[];
  overlays?: Overlay[];
  shapes?: Shape[];
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  markers?: Marker[];
  background?: string;
  masterVolume?: number;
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
  name?: string;
  createdAt?: string;
  duration?: number;
  size?: number | null;
  quality?: string;
}

/** What the renderer needs to know about a media file. */
export interface MediaInfo {
  id: string;
  type: MediaType;
  width: number | null;
  height: number | null;
  duration: number | null;
  hasAudio: boolean;
}

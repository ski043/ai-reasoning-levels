// The project document. The first block of each type is the shared base from
// SPEC.md; everything marked optional is an extension of this editor.

export interface MediaItem {
  id: string; name: string; type: 'video' | 'audio' | 'image';
  duration: number | null; width: number | null; height: number | null; hasAudio: boolean;
}
export interface Keyframe { t: number; v: number }
export type Keyframes = Record<string, Keyframe[]>;
export interface Anim { type: string; duration: number }

export interface ColorSettings {
  exposure?: number; contrast?: number; saturation?: number; temperature?: number; tint?: number;
  highlights?: number; shadows?: number; fade?: number; hue?: number;
  look?: string; lookAmount?: number;
  blur?: number; sharpen?: number; vignette?: number; grain?: number;
}
export interface Chroma { color: string; similarity: number; smooth: number; spill: number }

export interface AudioProps {
  volume: number; fadeIn: number; fadeOut: number;
  speed?: number; keepPitch?: boolean; pan?: number; muted?: boolean;
  enhance?: boolean; denoise?: boolean; duck?: number; bass?: number; treble?: number;
  keyframes?: Keyframes;
}
export interface Clip extends AudioProps {
  id: string; mediaId: string; start: number; in: number; out: number;
  track?: number; name?: string; linkId?: string;
  fit?: 'fit' | 'fill'; background?: 'none' | 'blur' | 'color'; backgroundColor?: string;
  x?: number; y?: number; scale?: number; rotation?: number; opacity?: number;
  flipH?: boolean; flipV?: boolean; crop?: { l: number; t: number; r: number; b: number };
  radius?: number; borderWidth?: number; borderColor?: string; shadow?: number; shape?: 'none' | 'circle';
  blend?: string; motion?: string; motionAmount?: number;
  color?: ColorSettings; chroma?: Chroma | null;
  transition?: { type: string; duration: number } | null;
  animIn?: Anim | null; animOut?: Anim | null;
}
export interface AudioClip extends AudioProps {
  id: string; mediaId: string; start: number; in: number; out: number;
  track?: number; name?: string; pinned?: boolean; linkId?: string;
}
export interface Title {
  id: string; text: string; start: number; end: number; x: number; y: number; size: number; color: string;
  track?: number; font?: string; weight?: number; italic?: boolean; align?: 'left' | 'center' | 'right';
  uppercase?: boolean; letterSpacing?: number; lineHeight?: number; width?: number; rotation?: number; opacity?: number;
  strokeWidth?: number; strokeColor?: string; shadow?: number; shadowColor?: string;
  background?: string | null; backgroundOpacity?: number; backgroundPadding?: number; backgroundRadius?: number;
  gradient?: string | null;
  fadeIn?: number; fadeOut?: number; animIn?: Anim | null; animOut?: Anim | null; loop?: string;
  keyframes?: Keyframes;
}
export interface Graphic {
  id: string; kind: string; start: number; end: number; x: number; y: number; w: number; h: number;
  track?: number; rotation?: number; opacity?: number; color?: string; fill?: boolean; strokeWidth?: number; radius?: number;
  amount?: number; fadeIn?: number; fadeOut?: number; animIn?: Anim | null; animOut?: Anim | null; keyframes?: Keyframes;
}
export interface Caption { id: string; start: number; end: number; text: string }
export interface CaptionStyle {
  mode?: string; font?: string; weight?: number; size?: number; y?: number; color?: string; highlight?: string;
  strokeWidth?: number; strokeColor?: string; background?: string | null; backgroundOpacity?: number; uppercase?: boolean; shadow?: number;
}
export interface Marker { id: string; t: number; label?: string; color?: string }
export interface TrackState { muted?: boolean; hidden?: boolean; locked?: boolean; volume?: number }

export interface ProjectBody {
  name: string; width: number; height: number; fps: number;
  clips: Clip[]; audio: AudioClip[]; titles: Title[];
  overlays?: Clip[]; graphics?: Graphic[]; captions?: Caption[]; captionStyle?: CaptionStyle;
  markers?: Marker[]; tracks?: Record<string, TrackState>; masterVolume?: number;
}
export interface Project extends ProjectBody { id: string; version: number }

export interface ExportJob {
  id: string; projectId: string; status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  progress: number; error: string | null;
}

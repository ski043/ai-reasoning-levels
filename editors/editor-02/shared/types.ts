// The project format. The first fields of every object are the ones SPEC.md
// defines; everything optional is Offcut's own extension.

export type Key = { t: number; v: number; e?: 'linear' | 'ease' | 'hold' };
export type KeyProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity';
export type Keys = Partial<Record<KeyProp, Key[]>>;
export type Anim = { type: string; duration: number };

export interface Color {
  exposure?: number; contrast?: number; highlights?: number; shadows?: number;
  whites?: number; blacks?: number; saturation?: number; vibrance?: number;
  temperature?: number; tint?: number; hue?: number; fade?: number;
}
export interface Chroma { color: string; similarity: number; smooth: number; spill: number }
export interface Fx {
  blur?: number; pixelate?: number; vignette?: number; grain?: number;
  rgbSplit?: number; glow?: number; scanlines?: number; mirror?: number;
}
export interface AudioFx {
  denoise?: number; voice?: boolean; bass?: number; treble?: number;
  level?: boolean; effect?: string;
}

export interface Placed {
  id: string;
  track?: number;
  x?: number; y?: number; scale?: number; rotation?: number; opacity?: number;
  keys?: Keys;
  animIn?: Anim; animOut?: Anim;
}

export interface Clip extends Placed {
  mediaId: string; start: number; in: number; out: number;
  volume: number; fadeIn: number; fadeOut: number;
  speed?: number; keepPitch?: boolean; muted?: boolean; hidden?: boolean; pan?: number;
  volumeKeys?: Key[]; afx?: AudioFx;
  fit?: 'contain' | 'cover' | 'fill';
  crop?: { l: number; t: number; r: number; b: number };
  flipH?: boolean; flipV?: boolean;
  color?: Color; look?: string; lookAmount?: number;
  chroma?: Chroma; fx?: Fx;
  radius?: number; borderWidth?: number; borderColor?: string; shadow?: number;
  mask?: 'none' | 'circle' | 'heart' | 'star' | 'diamond';
  blend?: string; motion?: string; motionAmount?: number;
  background?: 'black' | 'blur' | 'color'; backgroundColor?: string;
  transition?: { type: string; duration: number };
  label?: string;
}
export type AudioItem = Clip;

export interface TextStyle {
  font?: string; weight?: number; italic?: boolean; uppercase?: boolean;
  align?: 'left' | 'center' | 'right'; letterSpacing?: number; lineHeight?: number; width?: number;
  color2?: string;
  bg?: string; bgOpacity?: number; bgPad?: number; bgRadius?: number; bgPerLine?: boolean;
  strokeColor?: string; strokeWidth?: number;
  shadowColor?: string; shadowBlur?: number; shadowX?: number; shadowY?: number; shadowOpacity?: number;
}
export interface Title extends Placed, TextStyle {
  text: string; start: number; end: number; x: number; y: number; size: number; color: string;
  fadeIn?: number; fadeOut?: number; hidden?: boolean; motion?: string;
}
export interface Shape extends Placed {
  type: 'rect' | 'ellipse' | 'line' | 'arrow' | 'triangle' | 'star' | 'blur' | 'mosaic' | 'progress' | 'spotlight';
  start: number; end: number; x: number; y: number; w: number; h: number;
  fill?: string; fillOpacity?: number; stroke?: string; strokeWidth?: number; radius?: number;
  amount?: number; fadeIn?: number; fadeOut?: number; hidden?: boolean; motion?: string;
}
export interface Caption { id: string; start: number; end: number; text: string }
export interface CaptionStyle extends TextStyle {
  size?: number; x?: number; y?: number; color?: string;
  mode?: 'line' | 'highlight' | 'word' | 'build'; highlight?: string; hidden?: boolean;
}
export interface Marker { id: string; time: number; text: string; color?: string }
export interface Lane { muted?: boolean; hidden?: boolean; locked?: boolean; name?: string }

export interface Project {
  id: string; version: number;
  name: string; width: number; height: number; fps: number;
  clips: Clip[]; audio: AudioItem[]; titles: Title[];
  overlays?: Clip[]; shapes?: Shape[]; captions?: Caption[]; captionStyle?: CaptionStyle;
  markers?: Marker[]; lanes?: Record<string, Lane>;
  luts?: { id: string; name: string; size: number; data: string }[];
  masterVolume?: number; background?: string; modifiedAt?: number;
}

export interface Media {
  id: string; name: string; type: 'video' | 'audio' | 'image';
  duration: number | null; width: number | null; height: number | null; hasAudio: boolean;
}
export type MediaMap = Map<string, Media>;
export type Kind = 'clip' | 'overlay' | 'audio' | 'title' | 'shape' | 'caption';

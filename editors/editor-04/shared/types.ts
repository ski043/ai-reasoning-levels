// The project model. The fields in `Clip`, `AudioClip` and `Title` that are not
// optional are the base format from SPEC.md. Everything optional is Kerf's own.

export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'hold'

/** `t` is in seconds from the start of the item on the timeline. */
export interface Keyframe { t: number; v: number; e?: Ease }
export type Keys = Record<string, Keyframe[]>

export interface CurvePoint { x: number; y: number }

export interface Grade {
  exposure?: number      // -100..100 for all of these
  contrast?: number
  highlights?: number
  shadows?: number
  whites?: number
  blacks?: number
  temperature?: number
  tint?: number
  saturation?: number
  vibrance?: number
  hue?: number           // -180..180
  fade?: number          // 0..100
  curve?: CurvePoint[]   // master tone curve, 0..1
  curveR?: CurvePoint[]
  curveG?: CurvePoint[]
  curveB?: CurvePoint[]
}

export interface Look { id: string; amount: number }           // built-in look or "lut:<id>"
export interface Chroma { color: string; similarity: number; smoothness: number; spill: number }
export interface Fx { type: string; amount: number }           // amount 0..1
export interface Anim { type: string; duration: number }
export interface Transition { type: string; duration: number }
export interface Mask {
  shape: 'rect' | 'ellipse' | 'linear' | 'heart' | 'star'
  x: number; y: number; w: number; h: number                   // part of the picture of the clip
  feather: number                                              // 0..1
  rotation?: number
  invert?: boolean
}
export interface SpeedPoint { x: number; s: number }           // x: 0..1 of the used source range

export interface Visual {
  x?: number; y?: number            // centre, part of the picture (0.5, 0.5)
  scale?: number                    // 1 = fitted
  rotation?: number                 // degrees
  opacity?: number
  flipX?: boolean; flipY?: boolean
  fit?: 'fit' | 'fill' | 'stretch'
  backdrop?: 'none' | 'blur' | 'color'
  backdropColor?: string
  crop?: { l: number; t: number; r: number; b: number }
  blend?: string
  radius?: number                   // 0..1 of half the short side
  borderWidth?: number              // part of picture height
  borderColor?: string
  shadow?: number                   // 0..1
  mask?: Mask
  grade?: Grade
  look?: Look
  chroma?: Chroma
  fx?: Fx[]
  animIn?: Anim
  animOut?: Anim
  animLoop?: Anim
  keys?: Keys
}

export interface Sound {
  volume: number
  fadeIn: number
  fadeOut: number
  muted?: boolean
  gain?: number                     // dB, set by loudness matching
  pan?: number                      // -1..1
  eqLow?: number; eqMid?: number; eqHigh?: number   // dB
  enhance?: number                  // 0..1 voice clean-up
  denoise?: number                  // 0..1
  reverb?: number                   // 0..1
  duck?: number                     // 0..1, how far to dip under speech
  pitch?: 'keep' | 'shift'          // what a speed change does to pitch
}

export interface Timed {
  speed?: number
  reverse?: boolean
  speedCurve?: SpeedPoint[]
}

export interface Clip extends Visual, Sound, Timed {
  id: string
  mediaId: string
  start: number
  in: number
  out: number
  name?: string
  transition?: Transition           // from the clip before (or black) into this one
  color?: string                    // label colour in the timeline
  off?: boolean                     // disabled
  group?: string
}

/** A video or image on a lane above the main track. */
export interface Overlay extends Clip { track: number }

export interface AudioClip extends Sound, Timed {
  id: string
  mediaId: string
  start: number
  in: number
  out: number
  track?: number
  name?: string
  color?: string
  off?: boolean
  group?: string
  role?: 'voice' | 'music' | 'sfx'
  keys?: Keys
}

export interface TextStyle {
  font?: string
  weight?: number
  italic?: boolean
  align?: 'left' | 'center' | 'right'
  upper?: boolean
  letterSpacing?: number            // em
  lineHeight?: number               // em
  strokeWidth?: number              // em
  strokeColor?: string
  shadowColor?: string
  shadowOpacity?: number
  shadowBlur?: number               // em
  shadowX?: number                  // em
  shadowY?: number                  // em
  glow?: number                     // 0..1
  color2?: string                   // vertical gradient to this colour
  bgColor?: string
  bgOpacity?: number
  bgPad?: number                    // em
  bgRadius?: number                 // em
  bgMode?: 'block' | 'line'
  width?: number                    // wrap width, part of the picture's width
}

export interface Title extends TextStyle {
  id: string
  text: string
  start: number
  end: number
  x: number
  y: number
  size: number
  color: string
  track?: number
  rotation?: number
  opacity?: number
  scale?: number
  animIn?: Anim
  animOut?: Anim
  animLoop?: Anim
  counter?: { from: number; to: number; decimals: number }     // replaces {n} in the text
  keys?: Keys
  name?: string
  off?: boolean
  group?: string
}

export interface Shape {
  id: string
  kind: string
  start: number
  end: number
  track: number
  x: number; y: number              // centre
  w: number; h: number              // part of the picture's width and height
  fill?: string
  fillOpacity?: number
  stroke?: string
  strokeWidth?: number              // part of the picture's height
  radius?: number                   // 0..1
  rotation?: number
  opacity?: number
  scale?: number
  shadow?: number
  blend?: string
  animIn?: Anim
  animOut?: Anim
  animLoop?: Anim
  keys?: Keys
  name?: string
  off?: boolean
  group?: string
}

/** An adjustment layer: changes everything below it. */
export interface Effect {
  id: string
  start: number
  end: number
  track: number
  grade?: Grade
  look?: Look
  fx?: Fx[]
  opacity?: number
  fadeIn?: number
  fadeOut?: number
  name?: string
  off?: boolean
  group?: string
}

export interface CaptionWord { t: number; d: number; w: string }   // t from the start of the caption
export interface Caption { id: string; start: number; end: number; text: string; words?: CaptionWord[] }
export interface CaptionStyle extends TextStyle {
  preset?: string
  x?: number; y?: number; size?: number; color?: string
  active?: string                   // colour of the spoken word
  mode?: 'plain' | 'highlight' | 'box' | 'reveal' | 'word'
}
export interface Captions { items: Caption[]; style: CaptionStyle; hidden?: boolean }

export interface Marker { id: string; time: number; label: string; color?: string; chapter?: boolean }
export interface TrackMeta { muted?: boolean; hidden?: boolean; locked?: boolean; solo?: boolean; name?: string }

export interface Project {
  id: string
  version: number
  name: string
  width: number
  height: number
  fps: number
  clips: Clip[]
  audio: AudioClip[]
  titles: Title[]
  overlays?: Overlay[]
  shapes?: Shape[]
  effects?: Effect[]
  captions?: Captions
  markers?: Marker[]
  /** Keys: "main", "v1", "v2" …, "a0", "a1" …, "captions". */
  tracks?: Record<string, TrackMeta>
  background?: string
  masterVolume?: number
  bin?: string[]                    // media shown in this project's library
  folders?: Record<string, string>
  editorRev?: string
  createdAt?: string
  updatedAt?: string
}

export interface MediaInfo {
  id: string
  name: string
  type: 'video' | 'audio' | 'image'
  duration: number | null
  width: number | null
  height: number | null
  hasAudio: boolean
}

/** What the server adds to the media item for the editor. */
export interface MediaItem extends MediaInfo {
  fps?: number | null               // frame rate of the preview segments
  segFrames?: number                // frames in one preview segment
  previewWidth?: number; previewHeight?: number
  frames?: number                   // frames in the whole preview
  thumbStep?: number                // seconds between timeline thumbnails
  size?: number
  createdAt?: string
  codec?: string
  hdr?: boolean
  alpha?: boolean
  prep?: { audio: boolean; preview: number }   // preview: 0..1
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export interface ExportInfo {
  id: string
  projectId: string
  status: ExportStatus
  progress: number
  error: string | null
  name?: string
  createdAt?: string
  finishedAt?: string | null
  size?: number | null
  options?: ExportOptions
  eta?: number | null
  width?: number; height?: number; duration?: number
}
export interface ExportOptions { quality?: 'draft' | 'good' | 'best'; from?: number; to?: number; height?: number }

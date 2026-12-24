/**
 * The project document.
 *
 * The required fields are the shared base from SPEC.md. Everything marked
 * optional extends that base; a project without any of it behaves exactly as
 * the specification describes.
 *
 * Units: times are seconds, positions are parts of the picture (0..1), sizes
 * are parts of the picture's height, angles are degrees clockwise.
 */

export type MediaType = 'video' | 'audio' | 'image';

/** Details the editor uses. The API returns them next to the specified fields. */
export interface MediaDetails {
  size: number;
  createdAt: number;
  container?: string;
  videoCodec?: string;
  audioCodec?: string;
  channels?: number;
  sampleRate?: number;
  /** Constant frame grid every reader uses, also for files with a variable rate. */
  fpsNum?: number;
  fpsDen?: number;
  frames?: number;
  alpha?: boolean;
  hdr?: 'hlg' | 'pq' | null;
  rotation?: number;
  animated?: boolean;
  /** Set for built-in sounds. */
  library?: string;
  proxy?: ProxyInfo;
  strip?: StripInfo;
}

/** Small, quickly seekable copy of a video used by the preview. */
export interface ProxyInfo {
  width: number;
  height: number;
  /** Only every n-th frame of the grid is kept when the source is very fast. */
  step: number;
  frames: number;
  segmentFrames: number;
  gop: number;
  /** Colour in the upper half, alpha in the lower half of each frame. */
  stackedAlpha: boolean;
}

/** Sheets of small pictures for the timeline and the library. */
export interface StripInfo {
  interval: number;
  count: number;
  columns: number;
  rows: number;
  width: number;
  height: number;
}

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  details?: MediaDetails;
}

export type EaseId = 'linear' | 'hold' | 'in' | 'out' | 'inOut' | 'back' | 'bounce' | 'expo';

export interface Keyframe {
  /** Seconds from the start of the item on the timeline. */
  t: number;
  v: number;
  /** How the value moves from this keyframe to the next one. */
  e?: EaseId;
}

export type Keyframes = Record<string, Keyframe[]>;

export type AnimationUnit = 'block' | 'line' | 'word' | 'char';

export interface AnimationRef {
  type: string;
  duration: number;
  /** Strength for looping animations. */
  amount?: number;
  /** Text only: what moves on its own. */
  by?: AnimationUnit;
}

export interface Animations {
  in?: AnimationRef;
  out?: AnimationRef;
  loop?: AnimationRef;
}

export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'softlight' | 'hardlight'
  | 'darken' | 'lighten' | 'add' | 'difference' | 'exclusion' | 'colordodge' | 'colorburn' | 'luminosity' | 'color';

/** Something in the picture of a file that was marked once and followed from there. All clips of the file have it. */
export interface Thing {
  id: string;
  mediaId: string;
  name?: string;
  /**
   * Its way through the file in rows of five numbers: picture, middle (parts of the file's picture),
   * size (root of its area, part of that picture's height), and turn. Between two rows it moves evenly.
   */
  path: number[];
  /** Pictures in which it was marked by hand. */
  marks?: number[];
  /** Width of what was marked compared to its height. */
  ratio?: number;
}

/** Ties something to a thing in the picture, so that it goes along with it. */
export interface Follow {
  /** Id of the thing, see `Project.things`. */
  thing: string;
  /** Middle, size and turn of the thing at the moment for which the item's own place was chosen. */
  at: [x: number, y: number, size: number, turn: number];
  /** It also grows and turns with the thing. */
  grow?: boolean;
  turn?: boolean;
}

/** The part of a clip that `crop` leaves over moves so that a thing stays in its place there. */
export interface Hold {
  thing: string;
  /** The place, in parts of what is shown. The middle, if they are missing. */
  x?: number;
  y?: number;
  /** 0 takes part in every movement, 1 only in slow ones. */
  calm?: number;
}

export interface VisualProps {
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
  opacity?: number;
  blend?: BlendMode;
  anim?: Animations;
  keys?: Keyframes;
  follow?: Follow;
}

export interface ItemBase {
  id: string;
  start: number;
  lane?: number;
  name?: string;
  disabled?: boolean;
  /** Items with the same group are selected and moved together. */
  group?: string;
}

export type Rgb = [number, number, number];
export type CurvePoint = [number, number];

/** Colour correction. Every amount runs from -1 to 1 and rests at 0. */
export interface Grade {
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  whites?: number;
  blacks?: number;
  temperature?: number;
  tint?: number;
  saturation?: number;
  vibrance?: number;
  hue?: number;
  fade?: number;
  sharpen?: number;
  lift?: Rgb;
  gamma?: Rgb;
  gain?: Rgb;
  curves?: { m?: CurvePoint[]; r?: CurvePoint[]; g?: CurvePoint[]; b?: CurvePoint[] };
}

export interface Look {
  id: string;
  amount: number;
}


export interface ChromaKey {
  color: string;
  similarity: number;
  smoothness: number;
  spill: number;
}

export interface Mask {
  shape: 'rect' | 'ellipse' | 'linear' | 'mirror' | 'heart' | 'star';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  feather?: number;
  radius?: number;
  invert?: boolean;
}

export interface EffectInstance {
  id: string;
  type: string;
  off?: boolean;
  p: Record<string, number | string | boolean>;
  /** Only this part of the picture changes. It may follow a thing. */
  area?: Mask;
  follow?: Follow;
  /** The saved look it came with, and with which it leaves again. */
  by?: string;
}

export interface Transition {
  type: string;
  duration: number;
}

export interface Backdrop {
  kind: 'blur' | 'color';
  amount?: number;
  color?: string;
}

export interface SpeedPoint {
  /** Position in the used part of the file, 0..1. */
  p: number;
  /** Speed at that position, 1 = normal. */
  v: number;
}

export interface AudioProps {
  /** -1 left, 0 centre, 1 right. */
  pan?: number;
  /** Semitones. */
  pitch?: number;
  low?: number;
  mid?: number;
  high?: number;
  /** Steady background noise is removed (prepared by the server). */
  denoise?: boolean;
  /** Evens out loud and quiet speech. */
  enhance?: boolean;
  /** Sound character, see shared/audio/effects. */
  effect?: string;
  effectAmount?: number;
  /** Gets quieter while someone speaks. */
  duck?: boolean;
  role?: 'voice' | 'music' | 'effect';
}

export interface MediaUse {
  mediaId: string;
  in: number;
  out: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  speed?: number;
  ramp?: SpeedPoint[];
  reverse?: boolean;
  keepPitch?: boolean;
  muted?: boolean;
  audio?: AudioProps;
}

/** Another recording of the same moment. */
export interface Take {
  mediaId: string;
  /** Seconds to add to a time in the clip's own file to find the same moment in this recording. */
  shift: number;
}

/** A video or image. Used for the main track and for overlays. */
export interface Clip extends ItemBase, VisualProps, MediaUse {
  /** The sound comes from this recording, and not from the clip's own file. */
  sound?: Take;
  /** All recordings of this moment, the one that is shown included. The order of the cameras gives them their numbers. */
  takes?: Take[];
  fit?: 'fit' | 'fill' | 'stretch';
  crop?: { l: number; t: number; r: number; b: number };
  flipX?: boolean;
  flipY?: boolean;
  radius?: number;
  border?: { width: number; color: string };
  shadow?: { size: number; opacity: number };
  backdrop?: Backdrop;
  color?: Grade;
  look?: Look;
  effects?: EffectInstance[];
  chroma?: ChromaKey;
  mask?: Mask;
  /** Takes the shake out of the shot, 0..1. */
  steady?: number;
  hold?: Hold;
  /** How this clip takes over from the one that ends where it starts. */
  transition?: Transition;
}

export interface AudioItem extends ItemBase, MediaUse {
  keys?: Keyframes;
  beats?: number[];
}

export interface TextStyle {
  font?: string;
  weight?: number;
  italic?: boolean;
  underline?: boolean;
  upper?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Extra space between letters, in parts of the text size. */
  tracking?: number;
  leading?: number;
  gradient?: { from: string; to: string; angle: number };
  stroke?: { color: string; width: number };
  shadow?: { color: string; x: number; y: number; blur: number; opacity: number };
  glow?: { color: string; size: number };
  box?: { color: string; opacity: number; padX: number; padY: number; radius: number; perLine?: boolean };
}

export interface Title extends ItemBase, VisualProps, TextStyle {
  text: string;
  end: number;
  x: number;
  y: number;
  size: number;
  color: string;
  /** Lines wrap at this part of the picture's width. */
  boxWidth?: number;
  /** The edge of the text that lies on `x`. Without it, `x` is the centre. */
  anchor?: 'left' | 'right';
  fadeIn?: number;
  fadeOut?: number;
}

export type ShapeKind =
  | 'rect' | 'ellipse' | 'triangle' | 'star' | 'heart' | 'polygon' | 'line' | 'arrow' | 'curvedArrow'
  | 'bubble' | 'check' | 'cross' | 'burst' | 'frame' | 'underline' | 'circleHand' | 'progress';

export interface Shape extends ItemBase, VisualProps {
  kind: ShapeKind;
  end: number;
  x: number;
  y: number;
  /** Width and height as parts of the picture's height. */
  w: number;
  h: number;
  fill?: string | null;
  fillOpacity?: number;
  stroke?: { color: string; width: number } | null;
  radius?: number;
  points?: number;
  shadow?: { size: number; opacity: number };
  fadeIn?: number;
  fadeOut?: number;
}

/** The camera moves closer to a part of the picture. `fadeIn` and `fadeOut` tell how long it takes to get there and back. */
export interface Zoom {
  /** Middle of the part that fills the picture then. */
  x: number;
  y: number;
  /** How many times as large it is shown. */
  by: number;
  /** The camera starts and stops softly, starts quickly, or moves evenly. */
  move?: 'soft' | 'quick' | 'even';
  /** While it follows a thing: 0 takes part in every movement, 1 only in slow ones. */
  calm?: number;
}

/** Changes everything below it, for the whole picture or only a region. */
export interface Adjustment extends ItemBase {
  end: number;
  color?: Grade;
  look?: Look;
  effects?: EffectInstance[];
  opacity?: number;
  region?: Mask;
  fadeIn?: number;
  fadeOut?: number;
  keys?: Keyframes;
  zoom?: Zoom;
  /** The region or the camera goes along with a thing. */
  follow?: Follow;
}

export interface CueWord {
  s: number;
  e: number;
  w: string;
}

export interface Cue {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: CueWord[];
}

export interface CaptionStyle extends TextStyle {
  x: number;
  y: number;
  size: number;
  color: string;
  boxWidth?: number;
  highlight?: { mode: 'none' | 'color' | 'box' | 'pop' | 'reveal'; color: string };
}

export interface Captions {
  cues: Cue[];
  style: CaptionStyle;
  hidden?: boolean;
}

export interface Marker {
  id: string;
  t: number;
  name: string;
  color?: string;
  chapter?: boolean;
  /** The sound it belongs to and moves with, or 'time' if it never moves. Without it, that is the picture. */
  on?: string;
}

export interface TrackState {
  muted?: boolean;
  solo?: boolean;
  hidden?: boolean;
  locked?: boolean;
  volume?: number;
}

export interface CubeLut {
  id: string;
  name: string;
  size: number;
  /** Base64 of size³ RGB bytes, red changes fastest. */
  data: string;
}

export interface Master {
  volume?: number;
  /** How far ducked sounds go down, 0..1. */
  duckAmount?: number;
}

export interface ProjectBody {
  name: string;
  width: number;
  height: number;
  fps: number;
  clips: Clip[];
  audio: AudioItem[];
  titles: Title[];

  overlays?: Clip[];
  shapes?: Shape[];
  adjustments?: Adjustment[];
  captions?: Captions;
  markers?: Marker[];
  tracks?: Record<string, TrackState>;
  background?: string;
  master?: Master;
  luts?: CubeLut[];
  /** What was followed in the pictures of files. Titles, effects and clips can be tied to it. */
  things?: Thing[];
}

export interface Project extends ProjectBody {
  id: string;
  version: number;
}

export type SavedKind = 'design' | 'caption' | 'look';

/**
 * Something people keep for all of their projects: titles and clips that belong
 * together, a style for captions, or colours. It is stored as a small project
 * with nothing else in it, so whatever works for projects works for it, too.
 */
export interface Saved {
  id: string;
  kind: SavedKind;
  name: string;
  createdAt: number;
  project: ProjectBody;
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportJob {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
}

export type ExportFormat = 'mp4' | 'hevc' | 'prores' | 'gif' | 'mp3' | 'wav';
export type ExportQuality = 'draft' | 'standard' | 'high';

/** Optional wishes for an export. Without them it is an MP4 like the project. */
export interface ExportSettings {
  format?: ExportFormat;
  quality?: ExportQuality;
  /** Height of the finished picture, if it should differ from the project. */
  height?: number;
  /** Only this part of the timeline, in seconds. */
  range?: { from: number; to: number };
}

export interface ExportDetails extends ExportJob {
  name: string;
  format: ExportFormat;
  width: number;
  height: number;
  duration: number;
  size: number | null;
  createdAt: number;
  finishedAt: number | null;
}

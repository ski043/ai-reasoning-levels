// The project model, shared by the server and the browser.
// The base fields are fixed by SPEC.md. Everything marked optional is an extension;
// a project without any extension field must behave exactly as SPEC.md describes.

export type MediaType = 'video' | 'audio' | 'image';

export interface MediaItem {
  id: string;
  name: string;
  type: MediaType;
  /** seconds; null for images */
  duration: number | null;
  /** display size after rotation; null for audio */
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  // ---- extensions ----
  status: 'processing' | 'ready' | 'failed';
  /** 0..1 while processing */
  progress: number;
  error?: string | null;
  createdAt: string;
  /** bytes of the original file */
  size: number;
  /** conform frame rate of video (frames per second of the frame grid) */
  fps: number | null;
  /** how the item was made */
  origin?: 'upload' | 'generated';
  /** has an alpha channel: pictures, and videos that have a transparent preview copy */
  hasAlpha?: boolean;
  /** the sound is mostly somebody talking: on an audio track it is a voice, not music */
  speech?: boolean;
  /**
   * How many sound tracks the file has (OBS and cameras can record several). Only the first
   * is the item's sound; POST /api/media/{id}/audio-track {track} makes an item of another.
   */
  audioTracks?: number;
  /** true once the browser preview files exist */
  proxy?: boolean;
  filmstrip?: Filmstrip | null;
}

export interface Filmstrip {
  /** seconds between tiles; tile i shows time i*interval */
  interval: number;
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
  count: number;
  sheets: number;
}

export type Ease = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold';
/** t is seconds from the item's start on the timeline */
export interface Keyframe {
  t: number;
  v: number;
  ease?: Ease;
}

export type ClipKeyProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export type Keyframes = Partial<Record<ClipKeyProp, Keyframe[]>>;

export const ANIM_TYPES = [
  'fade', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'zoomIn', 'zoomOut',
  'pop', 'spin', 'blur', 'wipe', 'rise', 'typewriter',
] as const;
export type AnimType = (typeof ANIM_TYPES)[number];
export interface Anim {
  type: AnimType;
  duration: number;
}

export const TRANSITION_TYPES = [
  'dissolve', 'fadeBlack', 'fadeWhite', 'wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown',
  'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'zoom', 'circle', 'blur', 'spin',
  'whip', 'glitch',
] as const;
export type TransitionType = (typeof TRANSITION_TYPES)[number];
/** transition INTO this clip from the clip that ends where it starts (same track) */
export interface Transition {
  type: TransitionType;
  duration: number;
}

export interface ColorAdjust {
  exposure?: number; // -1..1, all default 0
  contrast?: number;
  saturation?: number;
  vibrance?: number;
  temperature?: number;
  tint?: number;
  highlights?: number;
  shadows?: number;
  fade?: number; // 0..1
  hue?: number; // degrees -180..180
}

export interface Look {
  id: string;
  strength: number; // 0..1
}

export interface Effects {
  blur?: number; // 0..1
  sharpen?: number; // 0..1
  vignette?: number; // 0..1
  grain?: number; // 0..1
  pixelate?: number; // 0..1
  chromatic?: number; // 0..1
  glitch?: number; // 0..1
  mirror?: boolean;
}

export interface ChromaKey {
  color: string; // hex
  similarity: number; // 0..1
  smoothness: number; // 0..1
  spill: number; // 0..1
}

export const BLEND_MODES = [
  'normal', 'multiply', 'screen', 'overlay', 'add', 'darken', 'lighten', 'difference', 'softlight',
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

export interface Mask {
  type: 'rounded' | 'ellipse';
  /** corner radius as a fraction of the shorter side (rounded only) */
  radius?: number;
  /** soft edge as a fraction of the shorter side */
  feather?: number;
}

export interface Border {
  /** fraction of picture height */
  width: number;
  color: string;
}

export interface Shadow {
  /** fraction of picture height */
  blur: number;
  dx: number;
  dy: number;
  color: string;
  opacity: number;
}

/** what is shown behind a clip that does not fill the picture */
export interface Backdrop {
  type: 'blur' | 'color';
  amount?: number; // blur 0..1
  color?: string;
}

export interface Transform {
  /** centre of the clip as a part of the picture width/height; default 0.5 */
  x?: number;
  y?: number;
  /** 1 = the size given by `fit` */
  scale?: number;
  /** degrees, clockwise */
  rotation?: number;
  opacity?: number;
  flipH?: boolean;
  flipV?: boolean;
  fit?: 'contain' | 'cover' | 'stretch';
  /** fractions of the source cut away from each side */
  crop?: { left: number; top: number; right: number; bottom: number };
}

export interface AudioFx {
  /** 0..1 noise reduction */
  denoise?: number;
  /** speech clarity: high-pass, presence boost, compression */
  voice?: boolean;
  /** gains in dB, -18..18 */
  eq?: { low?: number; mid?: number; high?: number };
}

export interface TimedSound {
  id: string;
  mediaId: string;
  /** position on the timeline, seconds */
  start: number;
  /** used part of the file, seconds */
  in: number;
  out: number;
  /** 0..2 */
  volume: number;
  fadeIn: number;
  fadeOut: number;
  // ---- extensions ----
  /** playback speed 0.1..8, default 1. Timeline duration = (out - in) / speed */
  speed?: number;
  muted?: boolean;
  audioFx?: AudioFx;
  keyframes?: Keyframes;
  label?: string;
  /**
   * The item's sound is taken from this other file (a separately recorded microphone):
   * source time s of the item sounds like time s + offset of that file, silent outside it.
   * Cuts, trims, moves and speed changes therefore keep the two in step by themselves.
   */
  soundFrom?: { mediaId: string; offset: number } | null;
}

/** A video or image on the main track (`clips`) or on an overlay track (`overlays`). */
export interface Clip extends TimedSound {
  transform?: Transform;
  color?: ColorAdjust;
  look?: Look;
  effects?: Effects;
  chroma?: ChromaKey | null;
  blend?: BlendMode;
  mask?: Mask | null;
  border?: Border | null;
  shadow?: Shadow | null;
  backdrop?: Backdrop | null;
  animIn?: Anim | null;
  animOut?: Anim | null;
  transition?: Transition | null;
  /**
   * Punch-in for jump cuts: only a 1/zoom part of the (cropped) picture is shown, centred as
   * near as possible to (x, y) (fractions of that picture), in the same place and size.
   */
  punch?: { zoom: number; x: number; y: number } | null;
  /**
   * Further sound tracks of the clip's own file, heard along with its sound. Being part of the
   * clip, they are cut, trimmed, moved and sped up with it.
   */
  extraSound?: ExtraSound[];
}

/** one further sound track of a clip, extracted into a file that runs on the same clock */
export interface ExtraSound {
  mediaId: string;
  volume: number;
  /** somebody speaks on it: it counts for captions, Tidy up and ducking */
  voice?: boolean;
}

/** Overlay tracks sit above the main track; a higher `track` is drawn on top. */
export interface OverlayClip extends Clip {
  track: number; // 1..n
}

export interface AudioClip extends TimedSound {
  /** music is lowered under speech when ducking is on */
  role?: 'music' | 'voice' | 'sfx';
  /** display lane in the editor */
  track?: number;
  /** the sound of a picture, detached from it: cuts through the video go through it too */
  follows?: boolean;
  /** set on every piece of "Fill the video with this music": the pieces follow the video's length */
  fill?: {
    id: string;
    /** where the looped part ends in the file; it starts at the pieces' `in` */
    out: number;
    /** the fade at the very end */
    fade: number;
    /** the piece that was last, and the fade it was given */
    tail?: string;
    given?: number;
  };
  /** `out` before the editor shortened the sound to the picture */
  trimmedFrom?: number;
}

export interface TextStyle {
  /** key from shared/fonts.ts */
  font?: string;
  align?: 'left' | 'center' | 'right';
  /** outline; width as a fraction of the text size */
  stroke?: { color: string; width: number } | null;
  /** offsets and blur as fractions of the text size */
  shadow?: { color: string; blur: number; x: number; y: number; opacity?: number } | null;
  /** background plate; padding and radius as fractions of the text size */
  box?: { color: string; opacity: number; padding: number; radius: number } | null;
  letterSpacing?: number; // fraction of size
  lineHeight?: number; // multiple of size, default 1.2
  uppercase?: boolean;
}

export interface Title extends TextStyle {
  id: string;
  text: string;
  start: number;
  end: number;
  /** centre of the text, part of picture width / height */
  x: number;
  y: number;
  /** text height as a part of picture height */
  size: number;
  color: string;
  // ---- extensions ----
  rotation?: number;
  opacity?: number;
  /** wrap width as a fraction of picture width, default 0.94 */
  maxWidth?: number;
  animIn?: Anim | null;
  animOut?: Anim | null;
  keyframes?: Keyframes;
  /** a lower third: it moves up when captions appear underneath it */
  lower?: boolean;
}

export interface CaptionWord {
  text: string;
  start: number; // timeline seconds
  end: number;
}

export interface Caption {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: CaptionWord[];
}

export interface CaptionStyle extends TextStyle {
  size?: number; // fraction of picture height, default 0.055
  color?: string;
  /** colour of the word being spoken */
  highlight?: string;
  y?: number; // default 0.82
  /** block: whole line; highlight: current word coloured; word: one word at a time; build: words appear */
  mode?: 'block' | 'highlight' | 'word' | 'build';
}

export const SHAPE_TYPES = ['rect', 'ellipse', 'triangle', 'star', 'arrow', 'line', 'progress'] as const;
export type ShapeType = (typeof SHAPE_TYPES)[number];

/** A graphic element drawn above the video tracks. */
export interface Shape {
  id: string;
  type: ShapeType;
  start: number;
  end: number;
  /** centre and size as parts of the picture width/height */
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string | null;
  stroke?: string | null;
  /** fraction of picture height */
  strokeWidth?: number;
  radius?: number; // fraction of shorter side
  rotation?: number;
  opacity?: number;
  animIn?: Anim | null;
  animOut?: Anim | null;
  keyframes?: Keyframes;
}

export interface TrackFlags {
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
}

export interface Marker {
  id: string;
  t: number;
  label?: string;
  color?: string;
}

export interface ProjectData {
  name: string;
  width: number;
  height: number;
  fps: number;
  /** main track: videos and images, never overlapping */
  clips: Clip[];
  /** sounds (or the sound of videos); may overlap */
  audio: AudioClip[];
  titles: Title[];
  // ---- extensions ----
  overlays?: OverlayClip[];
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  /**
   * Stretches of each sound file (by media id, in file time) whose caption lines were deleted
   * by hand, so that captioning new footage does not bring them back.
   */
  captionsDismissed?: Record<string, [number, number][]>;
  shapes?: Shape[];
  /** keys: 'main', 'overlay-1', 'audio-0', 'titles', 'captions', 'shapes' */
  tracks?: Record<string, TrackFlags>;
  markers?: Marker[];
  /** canvas colour behind everything, default black */
  background?: string;
  ducking?: { enabled: boolean; amount: number } | null; // amount 0..1
  masterVolume?: number; // 0..2
  /** ids of media imported into this video; a filter for the library, not a use of the file */
  library?: string[];
  /**
   * Video files lined up with a separate recording, by video media id, so that footage added
   * later sounds like the rest (see `TimedSound.soundFrom`). The recording is deliberately not
   * called `mediaId`: this is a note, not a use that keeps the file from being deleted.
   */
  syncedSound?: Record<string, { sound: string; offset: number }>;
  /**
   * A logo over the whole video, on top of everything. (x, y) is its centre as a fraction of
   * the picture, scale its width as a fraction of the picture width. Never lengthens the video.
   */
  watermark?: { mediaId: string; x: number; y: number; scale: number; opacity: number } | null;
  /** loudness match: the whole mix is multiplied by `gain` (linear) to reach `target` LUFS */
  loudness?: { target: number; gain: number } | null;
}

export interface Project extends ProjectData {
  id: string;
  version: number;
}

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportOptions {
  /** output height override (keeps aspect); default: project size */
  height?: number;
  quality?: 'high' | 'standard' | 'small';
  /** render only this part of the timeline, seconds */
  range?: { start: number; end: number };
  /** file name of the download, without extension */
  name?: string;
}

export interface ExportInfo {
  id: string;
  projectId: string;
  status: ExportStatus;
  progress: number;
  error: string | null;
  // ---- extensions ----
  createdAt?: string;
  finishedAt?: string | null;
  name?: string;
  width?: number;
  height?: number;
  duration?: number;
  size?: number | null;
  /** seconds left, once the running export can tell */
  eta?: number | null;
}

/** What the render plan and the mixer need to know about a media item. */
export interface MediaInfo {
  id: string;
  type: MediaType;
  duration: number | null;
  width: number | null;
  height: number | null;
  fps: number | null;
  hasAudio: boolean;
}

export interface AudioAnalysis {
  /** RMS level per 20 ms window, 0..1 */
  rms: number[];
  /** magnitude spectrum of the noise floor, 513 bins of a 1024-point FFT at 48 kHz */
  noise: number[];
  /** peak sample value of the whole file, 0..1 */
  peak: number;
}

export const SAMPLE_RATE = 48000;
export const PEAKS_PER_SECOND = 100;
export const RMS_WINDOW = 0.02;

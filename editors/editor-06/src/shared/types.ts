// The project format. The fields marked "base" are fixed by SPEC.md; everything else is an optional
// extension, and every extension has a default that makes a base-only project behave exactly as SPEC.md says.
//
// Units: seconds for time, fractions of the picture for positions and sizes, degrees clockwise for angles.

export type MediaType = 'video' | 'audio' | 'image';

/** `none`: this file has no such stream. */
export type DerivedState = 'none' | 'pending' | 'ready' | 'failed';

export interface MediaItem {
  // base
  id: string;
  name: string;
  type: MediaType;
  duration: number | null;
  /** Size as people see it, after rotation. */
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  // extension
  /** Normalised constant frame rate of the picture (see docs/ARCHITECTURE.md, "Frame identity"). null unless video. */
  fps: number | null;
  /** Frame rate of the preview segments, `min(fps, 60)` (a whole division of fps when fps > 60). */
  previewFps: number | null;
  /** Bytes. */
  size: number;
  createdAt: string;
  /** Integrated loudness in LUFS, once analysed. */
  loudness: number | null;
  /** Highest sample peak 0..1, once analysed. */
  peak: number | null;
  codec: string | null;
  hdr: boolean;
  /** The picture has transparency. Its preview segments are twice as high: colour on top, alpha as grey below. */
  alpha: boolean;
  derived: {
    /** PCM, waveform peaks, loudness. */
    audio: DerivedState;
    /** Preview segments and filmstrips. Segments are also made on demand, so `pending` media can already be previewed. */
    video: DerivedState;
    /** 0..1 over all background work for this item. */
    progress: number;
  };
  /** The project that was open when it was imported (POST /api/media?...&project={id}). It can be used in all of them. */
  projectId?: string | null;
}

export type Ease =
  | 'linear' | 'hold'
  | 'easeIn' | 'easeOut' | 'easeInOut'
  | 'backOut' | 'elasticOut' | 'bounceOut';

/** `t` is seconds from the item's start on the timeline. `ease` shapes the way from this keyframe to the next. */
export interface Keyframe { t: number; v: number; ease?: Ease }

export type AnimProp =
  | 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume' | 'pan'
  | 'w' | 'h' | 'blur' | 'size';

export type Keyframes = Partial<Record<AnimProp, Keyframe[]>>;

export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn'
  | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity' | 'add';

export type Fit = 'contain' | 'cover' | 'stretch';

/** All values -100..100 with 0 = unchanged, except hue (-180..180) and fade (0..100). */
export interface ColorAdjust {
  exposure?: number; contrast?: number; highlights?: number; shadows?: number; whites?: number; blacks?: number;
  temperature?: number; tint?: number; saturation?: number; vibrance?: number; hue?: number; fade?: number;
  /** Lift / gamma / gain wheels: r,g,b offsets -1..1. */
  lift?: [number, number, number]; gamma?: [number, number, number]; gain?: [number, number, number];
  /** Tone curves for all colours together and for each: points from dark to bright, x and y 0..1, x rising. Fewer than 2 points: unchanged. */
  curves?: { rgb?: [number, number][]; r?: [number, number][]; g?: [number, number][]; b?: [number, number][] };
}

export interface Look { id: string; /** 0..1 */ amount: number }

export interface ChromaKey {
  /** #rrggbb */
  color: string;
  /** 0..1 */ similarity: number; smoothness: number; spill: number;
  /** 0..1; moves the edge of what is left inwards and softens it. */ edge?: number;
}

/** One entry of the effect stack. `type` and `params` are described by the catalogue in effects.ts. */
export interface Effect { id: string; type: string; enabled?: boolean; params?: Record<string, number | string> }

export interface Mask {
  type: 'ellipse' | 'rect' | 'linear' | 'heart' | 'star';
  /** Centre and size as fractions of the item's own box; rotation in degrees. */
  x: number; y: number; w: number; h: number; rotation: number;
  /** 0..1 */ feather: number;
  /** 0..1, rect only */ radius?: number;
  invert?: boolean;
}

export interface Anim { type: string; /** seconds */ duration: number }

/** Placement and look of anything visible. Also used on main-track clips. */
export interface VisualProps {
  /** Centre of the item as a part of the picture. Default 0.5, 0.5. */
  x?: number; y?: number;
  /** Multiplies the fitted size. Default 1. */
  scale?: number;
  rotation?: number;
  flipX?: boolean; flipY?: boolean;
  /** 0..1, default 1 */
  opacity?: number;
  /** Default 'contain'. */
  fit?: Fit;
  /** Cut away this part of the source on each side, 0..0.95. The fitted box is computed after the crop. */
  crop?: { l: number; t: number; r: number; b: number };
  /** Part of the item's shorter side, 0..0.5. */
  radius?: number;
  border?: { /** part of picture height */ width: number; color: string };
  shadow?: { /** parts of picture height */ blur: number; x: number; y: number; color: string; /** 0..1 */ opacity: number };
  blend?: BlendMode;
  mask?: Mask;
  color?: ColorAdjust;
  look?: Look;
  /** A table from `project.luts`. */
  lut?: { id: string; amount: number };
  effects?: Effect[];
  chroma?: ChromaKey;
  animIn?: Anim; animOut?: Anim; animLoop?: { type: string; /** seconds per cycle */ duration: number };
  keyframes?: Keyframes;
}

export interface AudioFx {
  /** Voice clean-up: rumble filter, presence, levelling. 0..1 */
  voice?: number;
  /** Background noise reduction. 0..1 */
  denoise?: number;
  /** dB, -12..12 */
  bass?: number; mid?: number; treble?: number;
  /** 0..1 */
  compressor?: number; reverb?: number; echo?: number;
  /** Semitones, -12..12 */
  pitch?: number;
  /** 'none' | 'telephone' | 'radio' | 'megaphone' | 'underwater' | 'robot' */
  preset?: string;
}

/** Everything about how an item sounds and how fast it runs. */
export interface SoundProps {
  /** base, 0..2 */ volume: number;
  /** base, seconds */ fadeIn: number;
  /** base, seconds */ fadeOut: number;
  muted?: boolean;
  /** -1 left .. 1 right */
  pan?: number;
  audioFx?: AudioFx;
  /** 0.1..16, default 1. Length on the timeline = (out - in) / speed; with a speed curve it is itemLength() in speed.ts. */
  speed?: number;
  /**
   * Speed that changes within the item. A point says: at the place `at` of the used part of the file it runs at `v * speed`.
   * `at` is 0..1 of out - in, in the direction it plays; rising, the first is 0 and the last is 1, so at least two points.
   *
   * Between two points the speed changes evenly in time, like steady acceleration: a leg from speed p to speed q that covers
   * d seconds of the file takes T = 2d / (p + q), and t seconds into it p t + (q - p) t² / 2T of them have been played, at the
   * speed p + (q - p) t / T. So v² is a straight line over `at`: halfway through the file part of a leg the speed is
   * √((p² + q²) / 2). Before the first and after the last point the speed stays what it is there, which transitions need.
   * speed.ts has all of this, the inverse, and partOf(), which cuts a curve so that the rest moves as before.
   */
  speedCurve?: { at: number; /** 0.05..100, as is v * speed */ v: number }[];
  /**
   * What the last changes of speed could not keep, because an item lasts whole frames and fades fit into it: how it was
   * before them. The next change starts from here, so trying speeds and going back leaves an item as it was. It counts
   * as long as `in` and `out` are still what they were made then: `now`.
   */
  beforeSpeed?: Pick<SoundProps, 'speed' | 'speedCurve'> & Partial<Pick<Clip, 'fadeIn' | 'fadeOut' | 'animIn' | 'animOut' | 'keyframes'>> & { in: number; out: number; now: [number, number]; over?: Record<string, PlaceBeforeSpeed> };
  /**
   * Where a video runs forwards and so slowly that its pictures would be repeated, mixes the two that lie around each
   * moment. Default: the nearest picture is repeated.
   */
  slowMotion?: 'blend';
  reverse?: boolean;
  /** Keep the pitch when speed != 1. Default true. */
  keepPitch?: boolean;
  /**
   * Beats of the music in seconds of the file, in order, so they stay right after every cut and speed change.
   * Set by beat detection; the timeline shows them and snaps to them.
   */
  beats?: number[];
  /** This music gets quieter while people speak: its volume keyframes were made with these settings and can be made again. */
  duck?: { /** dB */ amount: number; /** seconds */ attack: number; /** seconds */ release: number };
  /**
   * Recorded at the same time as another file and lined up with it by its sound: the moment t of that file is the moment
   * t + by of this one. Linked items that fit together like this are cut and trimmed as one, like a clip and its detached sound.
   */
  synced?: { /** media id */ to: string; /** seconds */ by: number };
}

/**
 * The same for what lies over a clip and keeps its place in it, by id: items and markers. Written down only for those that
 * could not keep it to the frame. In seconds after the start of the clip; it counts as long as they are still at `now`.
 */
export interface PlaceBeforeSpeed extends Partial<Pick<Title, 'fadeIn' | 'fadeOut' | 'animIn' | 'animOut'>> {
  start: number;
  /** Captions, which get longer and shorter with the clip. */
  end?: number;
  /** It had to give way to something on its track. */
  track?: [before: number, now: number];
  /** Start, and for captions end. */
  now: number[];
}

export interface Transition { type: string; /** seconds */ duration: number; params?: Record<string, number | string> }

/** Main track. Clips never overlap. */
export interface Clip extends SoundProps, VisualProps {
  id: string; mediaId: string; start: number; in: number; out: number;
  // extension
  /** From the clip that ends where this one starts, or from black when there is none. Centred on the cut. */
  transition?: Transition;
  /** What fills the picture around a clip that does not fill it. Default black. */
  backdrop?: { type: 'blur'; amount: number } | { type: 'color'; color: string };
  name?: string;
  /** Items with the same group id are selected and moved together. */
  group?: string;
  /** Turned off with V: neither seen nor heard, but keeps its place. */
  disabled?: boolean;
}

export type ShapeType =
  | 'rect' | 'ellipse' | 'triangle' | 'star' | 'heart' | 'line' | 'arrow' | 'curvedArrow' | 'bubble' | 'ring' | 'check' | 'cross' | 'burst' | 'underline' | 'progress';

export interface Shape {
  type: ShapeType;
  /** Box size as parts of the picture *height* (so 0.2 x 0.2 is square). */
  w: number; h: number;
  fill?: string; stroke?: string;
  /** part of picture height */
  strokeWidth?: number;
  /** 0..0.5 of the shorter side, rect and bubble */
  radius?: number;
}

/** Upper tracks: pictures on top of the main track, shapes, adjustment layers and hidden (blurred) areas. */
export interface Overlay extends SoundProps, VisualProps {
  id: string;
  kind: 'media' | 'shape' | 'adjust' | 'blur';
  /** 1 is the first track above the main track. Overlays and titles share these tracks; higher is in front. */
  track: number;
  start: number;
  /** For kinds other than 'media', and for images, `in` is 0 and `out` the length. */
  in: number; out: number;
  /** kind 'media' only */
  mediaId?: string;
  shape?: Shape;
  /** kind 'blur': hides whatever is below. w and h are parts of the picture's width and height. */
  blur?: { style: 'blur' | 'pixelate'; /** 0..1 */ amount: number; shape: 'rect' | 'ellipse'; w: number; h: number };
  name?: string; group?: string; disabled?: boolean;
  /** Stays at its time when clips of the main track before it come, go or change their length, such as background music. */
  pinned?: boolean;
}

/** Sounds. They may overlap. */
export interface AudioItem extends SoundProps {
  id: string; mediaId: string; start: number; in: number; out: number;
  // extension
  /** 1 is the first audio track. Missing: the first track with room. */
  track?: number;
  /** Only `volume` and `pan` are used. */
  keyframes?: Keyframes;
  name?: string; group?: string; disabled?: boolean;
  /** Stays at its time when clips of the main track before it come, go or change their length, such as background music. */
  pinned?: boolean;
}

export interface TitleStyle {
  /** Font id from fonts.ts, default 'inter' */
  font?: string;
  /** default 700 */
  weight?: number;
  italic?: boolean; underline?: boolean; uppercase?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Multiple of the text height, default 1.15 */
  lineHeight?: number;
  /** In ems, default 0 */
  letterSpacing?: number;
  /** Wrap width as a part of the picture width, default 0.92 */
  width?: number;
  gradient?: { from: string; to: string; angle: number };
  /** Widths and offsets in ems */
  stroke?: { color: string; width: number };
  shadow?: { color: string; opacity: number; blur: number; x: number; y: number };
  glow?: { color: string; amount: number };
  box?: { color: string; opacity: number; padX: number; padY: number; radius: number; mode: 'block' | 'line' };
  /** Emphasise the word being spoken; `wordTimes` of the title says when. */
  highlight?: { mode: 'none' | 'color' | 'box' | 'pop' | 'reveal'; color: string };
}

export interface Title extends TitleStyle {
  // base
  id: string; text: string; start: number; end: number;
  x: number; y: number; size: number; color: string;
  // extension
  /** Shares numbering with Overlay.track. Missing: above everything. */
  track?: number;
  rotation?: number; opacity?: number; scale?: number; blend?: BlendMode;
  fadeIn?: number; fadeOut?: number;
  animIn?: Anim; animOut?: Anim; animLoop?: { type: string; duration: number };
  keyframes?: Keyframes;
  /** Part of the subtitles: styled together, exported to .srt */
  caption?: boolean;
  /** Captions: the longest line and the number of lines people wanted. In a look with large letters the lines may be shorter; another look can go back to the wish. `doubled`: the look got two lines by itself, because single ones were too short to read. */
  broken?: { maxChars: number; maxLines: number; doubled?: boolean };
  /** When each word of the text is said, in seconds from `start`: one number per word, rising. Without it, or when the number of words is another one, the times are spread by length. */
  wordTimes?: number[];
  name?: string; group?: string; disabled?: boolean;
  /** Stays at its time when clips of the main track before it come, go or change their length, such as background music. */
  pinned?: boolean;
}

export interface Marker { id: string; t: number; name: string; color?: string; /** Listed as a YouTube chapter */ chapter?: boolean }

/** Keys: 'main', 'v1'.. (upper tracks), 'a1'.. (audio tracks). */
export interface TrackMeta { name?: string; muted?: boolean; solo?: boolean; hidden?: boolean; locked?: boolean; /** 0..2 */ volume?: number; height?: number }

export interface Project {
  // base
  id: string; version: number;
  name: string; width: number; height: number; fps: number;
  clips: Clip[]; audio: AudioItem[]; titles: Title[];
  // extension
  overlays?: Overlay[];
  markers?: Marker[];
  tracks?: Record<string, TrackMeta>;
  /** Default #000000 */
  background?: string;
  master?: { /** 0..2 */ volume?: number };
  /** Imported .cube tables: size^3 rgb triples as base64 of bytes. */
  luts?: Record<string, { name: string; size: number; data: string }>;
  /**
   * The editor made this project by itself, and nobody has touched it yet: whoever changes anything takes the mark away.
   * Only true is stored. As long as it is at version 1, the server deletes such a project for good and without a way back:
   * when somebody deletes it, and by itself a day after it was made. A project without the mark never goes away by itself.
   */
  blank?: true;
}

export type ProjectInput = Omit<Project, 'id' | 'version'>;

export type ExportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface ExportOptions {
  quality?: 'draft' | 'standard' | 'high';
  /** Only this part of the timeline. */
  range?: { start: number; end: number };
  /** Output height; width follows. Default: the project's own size. */
  height?: number;
  /** Name of the finished file, without ".mp4". Default: the project's name. */
  name?: string;
  /** What comes out. Default 'mp4'. 'mp3' and 'wav' are the sound alone, 'gif' has no sound and is at most 60 s long. */
  format?: ExportFormat;
  /** Loudness the finished sound is brought to, in LUFS (YouTube: -14). Default: as it was mixed. */
  loudness?: number;
}
export type ExportFormat = 'mp4' | 'mp3' | 'wav' | 'gif';

export interface ExportJob {
  // base
  id: string; projectId: string; status: ExportStatus; progress: number; error: string | null;
  // extension
  name: string; createdAt: string; finishedAt: string | null;
  width: number; height: number; fps: number; duration: number; size: number | null;
  options: ExportOptions;
  /** As they were when the export began, in seconds of the finished file. */
  chapters: { t: number; name: string }[];
  /** Captions as they were when the export began: GET /api/exports/{id}/captions?format=srt|vtt */
  captionCount: number;
  /** The project's name, also when the project is gone. */
  projectName: string;
}

/** GET /api/storage. Bytes on the disk that holds the data folder. */
export interface StorageInfo {
  free: number; total: number;
  media: { bytes: number; count: number };
  previews: { bytes: number };
  exports: { bytes: number; count: number };
  /** Deleted files that can still be brought back. */
  trash: { bytes: number; count: number };
}

/**
 * The answer of POST /api/projects/{id}/restore. `leftOut` is no part of the project, and only there when something could
 * not come back: how many clips, upper items and sounds, and the names of their files, as far as they are still known.
 */
export type RestoredProject = Project & { leftOut?: { items: number; files: string[] } };

/** GET /api/deleted. What was deleted in the last 24 hours and can come back, the last one first. */
export interface DeletedThings {
  projects: { id: string; name: string; /** ISO date */ deletedAt: string }[];
  media: { id: string; name: string; type: MediaItem['type']; size: number; /** ISO date */ deletedAt: string }[];
}

export type AnyItem = Clip | Overlay | AudioItem | Title;
